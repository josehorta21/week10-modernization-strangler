import { createServer } from 'node:http';

export function json(res, code, data, headers = {}) {
  res.writeHead(code, {
    'Content-Type': 'application/json; charset=utf-8',
    'X-Content-Type-Options': 'nosniff',
    'Cache-Control': 'no-store',
    ...headers
  });
  res.end(JSON.stringify(data));
}

export function fail(res, status, error, headers) {
  return json(res, status, { error }, headers);
}

export function listen(name, defaultPort, handle) {
  const server = createServer(async (req, res) => {
    try {
      if (req.url === '/healthz' && req.method === 'GET') {
        return json(res, 200, { service: name, healthy: true });
      }
      await handle(req, res);
    } catch (err) {
      console.error(name, err.message);
      if (!res.headersSent) fail(res, 500, 'Internal server error');
      else res.destroy();
    }
  });
  server.requestTimeout = 5000;
  server.headersTimeout = 5000;
  server.listen(Number(process.env.PORT ?? defaultPort), process.env.BIND ?? '0.0.0.0', () => {
    const { port } = server.address();
    console.log(name + ' listening on ' + port);
    process.send?.({ port });
  });
  for (const signal of ['SIGTERM', 'SIGINT']) {
    process.once(signal, () => server.close(() => process.exit(0)));
  }
  return server;
}
