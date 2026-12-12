import { readFileSync } from 'node:fs';
import { listen, fail, json } from '../http.mjs';

// A private read model. No network, file or runtime dependency on the old box office.
const rows = JSON.parse(readFileSync(new URL('./projection.json', import.meta.url), 'utf8'));
const byId = new Map(rows.map(row => [row.eventId, row]));
listen('inventory', 3000, (req, res) => {
  if (req.method !== 'GET') return fail(res, 405, 'Read only');
  const { pathname, searchParams } = new URL(req.url, 'http://internal');
  if (pathname !== '/api/inventory') return fail(res, 404, 'Unknown inventory route');
  const event = searchParams.get('event');
  if (event !== null && !/^EV-[0-9]{3}$/.test(event)) return fail(res, 400, 'Invalid event ID');
  const inventory = event === null ? rows : [byId.get(event)].filter(Boolean);
  json(res, 200, { servedBy: 'Modernized Microservice', inventory },
    { 'X-Served-By': 'inventory', 'X-Schema-Version': 'v2' });
});
