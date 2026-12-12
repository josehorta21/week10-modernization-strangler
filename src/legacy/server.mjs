import { readFileSync } from 'node:fs';
import { listen, fail, json } from '../http.mjs';

const db = JSON.parse(readFileSync(new URL('./box-office.json', import.meta.url), 'utf8'));
listen('legacy', 3000, (req, res) => {
  if (req.method !== 'GET') return fail(res, 405, 'Read only');
  const { pathname, searchParams } = new URL(req.url, 'http://internal');
  const respond = data => json(res, 200, { servedBy: 'Legacy Monolith', ...data },
    { 'X-Served-By': 'legacy', 'X-Schema-Version': 'v1' });
  if (pathname === '/api/users') return respond({ users: db.users });
  if (pathname === '/api/orders') return respond({ orders: db.orders });
  if (pathname === '/api/inventory') {
    const event = searchParams.get('event');
    return respond({ stock: db.stock.filter(row => !event || row.SHOW === event) });
  }
  fail(res, 404, 'Unknown legacy route');
});
