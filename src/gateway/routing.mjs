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

export async function read(target, path, query = '') {
  const upstream = await fetch(providers[target] + path + query, {
    redirect: 'error', signal: AbortSignal.timeout(timeoutMs), headers: { Accept: 'application/json' }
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
