import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { launch } from '../local.mjs';
import { call, check, change, cutover } from './probe.mjs';

async function start(t, service, env) {
  const instance = await launch(service, env);
  t.after(() => instance.stop());
  return instance;
}
async function stack(t, fakeOrigin) {
  const legacy = await start(t, 'legacy');
  const modern = fakeOrigin ? { address: fakeOrigin } : await start(t, 'inventory');
  const { address: base } = await start(t, 'gateway', {
    LEGACY_ORIGIN: legacy.address, INVENTORY_ORIGIN: modern.address
  });
  return { base, legacy, modern };
}
async function fake(t, handler) {
  const server = createServer(handler);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => { server.closeAllConnections(); server.close(); });
  return 'http://127.0.0.1:' + server.address().port;
}

test('single ingress identifies legacy and modern payloads and headers', async t => {
  const { base } = await stack(t);
  await check(base);
  const r = await fetch(base + '/');
  assert.equal(r.status, 200);
  assert.match(await r.text(), /Gateway console/);
  assert.equal(r.headers.has('access-control-allow-origin'), false);
});
test('exact paths, method restrictions, query forwarding and switching boundary', async t => {
  const { base } = await stack(t);
  for (const suffix of ['-old', '/', '%2Fusers']) {
    assert.equal((await call(base, '/api/inventory' + suffix)).code, 404);
  }
  assert.equal((await call(base, '/api/users', { method: 'POST' })).code, 405);
  for (const path of ['/api/inventory?event=bad', '/api/inventory?event=EV-204&event=EV-305',
                      '/api/inventory?other=1', '/api/users?event=EV-204']) {
    assert.equal((await call(base, path)).code, 400);
  }
  assert.equal((await change(base, 'bogus')).code, 400);
  assert.equal((await change(base, 'legacy', { origin: 'http://example.invalid' })).code, 403);
  assert.equal((await call(base, '/control/inventory', { method: 'POST' })).code, 403);
  for (const target of ['legacy', 'inventory']) {
    const result = await change(base, target);
    assert.equal(result.code, 200);
    const r = await call(base, '/api/inventory?event=EV-305');
    assert.equal(r.by, target);
    assert.deepEqual(r.body.inventory, [{ eventId: 'EV-305', available: 18 }]);
    assert.deepEqual((await call(base, '/api/inventory?event=EV-999')).body.inventory, []);
  }
});
test('uninterrupted reads during live rollback and promotion', async t => {
  const { base } = await stack(t);
  await cutover(base);
});
test('real legacy stop, graceful 502, modern independence and recovery', async t => {
  const { base, legacy } = await stack(t);
  await check(base);
  await legacy.stop();
  await check(base, true);
  const result = await change(base, 'legacy');
  assert.equal(result.code, 502);
  assert.equal((await call(base, '/api/inventory')).by, 'inventory');
  await start(t, 'legacy', { PORT: new URL(legacy.address).port });
  await check(base);
});
test('inventory failure does not break orders or trigger a stale fallback', async t => {
  const { base, modern } = await stack(t);
  await modern.stop();
  assert.equal((await call(base, '/api/inventory')).code, 502);
  assert.equal((await call(base, '/api/orders')).code, 200);
});
test('a mismatched projection blocks the change without mutating the route', async t => {
  const origin = await fake(t, (req, res) => {
    res.writeHead(200, { 'x-served-by': 'inventory', 'x-schema-version': 'v2' });
    res.end(JSON.stringify({ servedBy: 'Modernized Microservice',
      inventory: [{ eventId: 'EV-204', available: 41 }, { eventId: 'EV-305', available: 18 }] }));
  });
  const { base } = await stack(t, origin);
  assert.equal((await change(base, 'legacy')).code, 409);
  assert.equal((await call(base, '/api/inventory')).target, 'inventory');
});
test('a stalled provider is bounded by the gateway deadline', async t => {
  const { base } = await stack(t, await fake(t, () => {}));
  const r = await call(base, '/api/inventory');
  assert.equal(r.code, 502);
  assert.ok(r.elapsed >= 1300 && r.elapsed < 3000, 'deadline observed in ' + r.elapsed + ' ms');
  assert.equal((await call(base, '/api/users')).code, 200);
});
