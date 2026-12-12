FROM node:24-alpine AS base
WORKDIR /app
COPY --chown=node:node src/http.mjs src/
USER node

FROM base AS legacy
COPY --chown=node:node src/legacy/ src/legacy/
CMD ["node", "src/legacy/server.mjs"]

FROM base AS inventory
COPY --chown=node:node src/inventory/ src/inventory/
CMD ["node", "src/inventory/server.mjs"]

FROM base AS gateway
COPY --chown=node:node src/gateway/ src/gateway/
COPY --chown=node:node web/ web/
CMD ["node", "src/gateway/server.mjs"]
