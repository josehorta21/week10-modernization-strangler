import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fail, json, listen } from '../http.mjs';
import { parity, paths, read, stockPath, validQuery } from './routing.mjs';

const files = new Map([
  ['/', 'text/html'], ['/app.js', 'text/javascript'], ['/style.css', 'text/css'],
  ['/mark.svg', 'image/svg+xml']
].map(([path, type]) => [path, {
  type, bytes: readFileSync(new URL('../../web' + (path === '/' ? '/index.html' : path), import.meta.url))
}]));

let active = 'inventory';
let checking = false;
async function changeTarget(req, res) {
  const { origin, host } = req.headers;
  if (!/^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(host) ||
      (origin && origin !== 'http://' + host) ||
      req.headers['x-turnstile-action'] !== 'switch' ||
      req.headers['content-type'] !== 'application/json') {
    return fail(res, 403, 'Local control only');
  }
  let input = '';
  for await (const chunk of req) {
    input += chunk;
    if (input.length > 512) return fail(res, 413, 'Request too large');
  }
  let target;
  try { target = JSON.parse(input)?.target; } catch { return fail(res, 400, 'Invalid JSON'); }
  if (!['legacy', 'inventory'].includes(target)) return fail(res, 400, 'Unknown target');
  if (checking) return fail(res, 409, 'Another switch is in progress');
  if (target === active) return json(res, 200, { active, changed: false });
  checking = true;
  try {
    const matched = await parity();
    if (!matched) return fail(res, 409, 'Inventory mismatch. Route unchanged.');
    active = target;
    json(res, 200, { active, changed: true, matched });
  } catch {
    fail(res, 502, 'Parity check unavailable. Route unchanged.');
  } finally {
    checking = false;
  }
}

listen('gateway', 8080, async (req, res) => {
  res.setHeader('X-Request-Id', randomUUID());
  if (req.url === '/control/inventory' && req.method === 'POST') return changeTarget(req, res);
  if (req.method !== 'GET') return fail(res, 405, 'Method not allowed', { Allow: 'GET' });
  const [path] = req.url.split('?');
  if (files.has(path)) {
    const { type, bytes } = files.get(path);
    res.writeHead(200, {
      'Content-Type': type + '; charset=utf-8', 'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "default-src 'self'; frame-ancestors 'none'; object-src 'none'; base-uri 'none'"
    });
    return res.end(bytes);
  }
  if (!paths.has(path)) return fail(res, 404, 'Unknown route');
  const url = new URL(req.url, 'http://gateway');
  if (!validQuery(path, url.searchParams)) return fail(res, 400, 'Expected one event ID like EV-204');

  // Capture the target once. An in-flight GET finishes on its original upstream.
  const target = path === stockPath ? active : 'legacy';
  const started = performance.now();
  const meta = () => ({
    'X-Route-Target': target,
    'Server-Timing': 'upstream;dur=' + (performance.now() - started).toFixed(1)
  });
  try {
    const { schema, data } = await read(target, path, url.search);
    json(res, 200, data, {
      ...meta(), 'X-Served-By': target, 'X-Schema-Version': schema
    });
  } catch {
    json(res, 502, {
      error: 'Bad Gateway', servedBy: 'API Gateway', target,
      message: (target === 'legacy' ? 'Legacy monolith' : 'Inventory service') + ' unavailable.'
    }, { ...meta(), 'X-Served-By': 'gateway' });
  }
});
