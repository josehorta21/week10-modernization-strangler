# First AI design, before review

This is the initial proposal preserved for the Week 10 audit. It is a design sketch, excluded from the executable code.

## Ticketing example

Keep the box office online. Put the gateway on port 8080 and route user profiles and orders to the existing application. Deploy a container for inventory reads. Connect the new service to the same inventory tables in the monolith's database to keep the seat counts synchronized. Change the inventory route when the new service is running. Continue extracting one business function per release, then remove the last legacy process.

## First routing sketch

```js
async function forward(req, res) {
  const root = req.url.startsWith('/api/inventory')
    ? 'http://inventory:3000'
    : 'http://legacy:3000';
  const upstream = await fetch(root + req.url);
  res.writeHead(upstream.status, { 'content-type': 'application/json' });
  res.end(await upstream.text());
}
```

## Initial tool selection

Package the services with Docker Compose. Use AWS Database Migration Service later to copy records into a separate database. Deploy a new gateway configuration to switch routes.
