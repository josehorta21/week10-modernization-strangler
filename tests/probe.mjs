import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';

const rows = [{ eventId: 'EV-204', available: 42 }, { eventId: 'EV-305', available: 18 }];
const headers = { 'content-type': 'application/json', 'x-turnstile-action': 'switch' };

export async function call(base, path, init) {
  const started = performance.now();
  const r = await fetch(base + path, { ...init, signal: AbortSignal.timeout(4000) });
  const body = await r.json();
  return {
    code: r.status, target: r.headers.get('x-route-target'), by: r.headers.get('x-served-by'),
    schema: r.headers.get('x-schema-version'), body,
    elapsed: Math.round(performance.now() - started)
  };
}
export const change = (base, target, extra = {}) => call(base, '/control/inventory', {
  method: 'POST', headers: { ...headers, ...extra }, body: JSON.stringify({ target })
});

export async function check(base, down = false) {
  for (const domain of ['users', 'orders']) {
    const r = await call(base, '/api/' + domain);
    assert.equal(r.target, 'legacy');
    assert.equal(r.code, down ? 502 : 200);
    if (down) {
      assert.equal(r.by, 'gateway');
      assert.equal(r.body.error, 'Bad Gateway');
      assert.ok(r.elapsed < 3000);
    } else {
      assert.equal(r.by, 'legacy');
      assert.equal(r.schema, 'v1');
      assert.equal(r.body.servedBy, 'Legacy Monolith');
      assert.equal(r.body[domain].length, 2);
    }
    console.log(domain + ' • ' + r.code + ' via ' + r.by + ' in ' + r.elapsed + ' ms');
  }
  if (down) {
    // Exercise service discovery while multiple calls to the absent name are pending.
    const concurrent = await Promise.all(Array.from({ length: 8 }, async (_, i) => {
      const pair = await Promise.all([call(base, i % 2 ? '/api/users' : '/api/orders'),
        call(base, '/api/inventory')]);
      assert.equal(pair[0].code, 502);
      assert.equal(pair[1].code, 200);
      assert.equal(pair[1].by, 'inventory');
      assert.deepEqual(pair[1].body.inventory, rows);
      return pair[1].elapsed;
    }));
    console.log('Parallel outage • 8/8 legacy 502, 8/8 inventory 200 • max inventory ' +
      Math.max(...concurrent) + ' ms');
  }
  const count = down ? 30 : 1;
  const timings = [];
  for (let i = 0; i < count; i++) {
    const r = await call(base, '/api/inventory');
    assert.equal(r.code, 200);
    assert.equal(r.by, 'inventory');
    assert.equal(r.schema, 'v2');
    assert.equal(r.body.servedBy, 'Modernized Microservice');
    assert.deepEqual(r.body.inventory, rows);
    timings.push(r.elapsed);
  }
  console.log('inventory • ' + count + '/' + count + ' HTTP 200, same stock, max ' + Math.max(...timings) + ' ms');
}

export async function cutover(base) {
  const received = [];
  // Continuous reads run during a rollback and a promotion on one public URL.
  const stream = async () => {
    for (let i = 0; i < 80; i++) {
      const r = await call(base, '/api/inventory');
      assert.equal(r.code, 200);
      assert.deepEqual(r.body.inventory, rows);
      received.push(r.by);
      await delay(5);
    }
  };
  const move = async () => {
    for (const [previous, target] of [['inventory', 'legacy'], ['legacy', 'inventory']]) {
      const deadline = Date.now() + 4000;
      while (received.filter(x => x === previous).length < 5) {
        if (Date.now() > deadline) throw Error('Did not observe ' + previous);
        await delay(5);
      }
      const r = await change(base, target);
      assert.equal(r.code, 200);
      assert.equal(r.body.matched, 2);
      assert.equal(r.body.active, target);
      assert.equal((await call(base, '/api/users')).by, 'legacy');
      assert.equal((await call(base, '/api/orders')).by, 'legacy');
    }
  };
  await Promise.all([stream(), move()]);
  assert.equal(received.length, 80);
  assert.deepEqual(received.filter((v, i) => v !== received[i - 1]), ['inventory', 'legacy', 'inventory']);
  console.log('80/80 inventory reads returned HTTP 200 • modern → legacy → modern • zero stock differences');
}
if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const base = process.env.BASE_URL || 'http://127.0.0.1:8080';
  const mode = process.argv[2] || 'up';
  assert.ok(['up', 'down', 'cutover'].includes(mode), 'Choose up, down or cutover');
  if (mode === 'cutover') await cutover(base);
  else await check(base, mode === 'down');
}
