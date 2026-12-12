import { Resolver } from 'node:dns/promises';
import { isIP } from 'node:net';
import { isDeepStrictEqual } from 'node:util';

const timeoutMs = 1500;
export const providers = {
  legacy: process.env.LEGACY_ORIGIN ?? 'http://127.0.0.1:3101',
  inventory: process.env.INVENTORY_ORIGIN ?? 'http://127.0.0.1:3102'
};
const labels = { legacy: 'Legacy Monolith', inventory: 'Modernized Microservice' };
export const stockPath = '/api/inventory';
export const paths = new Set(['/api/users', '/api/orders', stockPath]);

export function validQuery(path, query) {
  if (query.size === 0) return true;
  return path === stockPath && query.size === 1 && /^EV-[0-9]{3}$/.test(query.get('event'));
}

// Translate the monolith's storage vocabulary into the same read contract as v2.
export function normalizeStock(target, body) {
  const rows = target === 'legacy'
    ? body.stock.map(({ SHOW, CAPACITY, SOLD }) => ({ eventId: SHOW, available: CAPACITY - SOLD }))
    : body.inventory;
  if (!Array.isArray(rows)) throw Error('Missing inventory');
  const ids = new Set();
  const inventory = rows.map(({ eventId, available }) => {
    if (!/^EV-[0-9]{3}$/.test(eventId) || ids.has(eventId) ||
        !Number.isSafeInteger(available) || available < 0) throw Error('Invalid stock projection');
    ids.add(eventId);
    return { eventId, available };
  }).sort((a, b) => a.eventId.localeCompare(b.eventId));
  return { servedBy: body.servedBy, inventory };
}

// A stopped Docker service can leave slow getaddrinfo calls occupying the
// gateway's shared worker pool. Use independent, bounded DNS queries instead.
// Compose supplies IPv4 service records. Local tests already use IPv4 literals.
async function endpoint(target, path, query, signal) {
  const url = new URL(providers[target] + path + query);
  if (isIP(url.hostname)) return url;
  const resolver = new Resolver({ timeout: 400, tries: 1 });
  const cancel = () => resolver.cancel();
  signal.addEventListener('abort', cancel, { once: true });
  try {
    const [address] = await resolver.resolve4(url.hostname);
    if (!address) throw Error('No service address');
    url.hostname = address;
    return url;
  } finally {
    signal.removeEventListener('abort', cancel);
  }
}

export async function read(target, path, query = '') {
  const signal = AbortSignal.timeout(timeoutMs);
  const url = await endpoint(target, path, query, signal);
  const upstream = await fetch(url, {
    redirect: 'error', signal, headers: { Accept: 'application/json' }
  });
  const body = await upstream.json();
  if (upstream.status !== 200 || upstream.headers.get('x-served-by') !== target ||
      body.servedBy !== labels[target]) throw Error('Unexpected provider response');
  const schema = upstream.headers.get('x-schema-version');
  if (schema !== (target === 'legacy' ? 'v1' : 'v2')) throw Error('Schema mismatch');
  if (path !== stockPath && !Array.isArray(body[path.slice(5)])) throw Error('Invalid legacy payload');
  return { schema, data: path === stockPath ? normalizeStock(target, body) : body };
}

// A parity gate for this small, fixed dataset. It never runs on ordinary GETs.
export async function parity() {
  const [a, b] = await Promise.all(['legacy', 'inventory'].map(target => read(target, stockPath)));
  const n = a.data.inventory.length;
  return n > 0 && isDeepStrictEqual(a.data.inventory, b.data.inventory) ? n : 0;
}
