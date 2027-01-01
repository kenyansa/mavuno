# Three images from one file: "api" also runs the worker and the migrations, "web" serves the app, and
# "together" is both in one, for a host that gives us a single container.
FROM node:24-alpine AS base
WORKDIR /app
# Only what decides the dependencies, so a change in the code does not install them again.
COPY package.json package-lock.json ./
COPY packages/shared/package.json packages/shared/
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/

FROM base AS web-build
RUN npm ci --workspace @mavuno/web --workspace @mavuno/shared --no-audit --no-fund
COPY tsconfig.base.json ./
COPY docs docs
COPY packages/shared packages/shared
COPY apps/web apps/web
RUN npm run build --workspace @mavuno/web

FROM caddy:2-alpine AS web
COPY infra/Caddyfile /etc/caddy/Caddyfile
COPY --from=web-build /app/apps/web/dist /srv

FROM base AS api
RUN npm ci --omit=dev --workspace @mavuno/api --workspace @mavuno/shared --no-audit --no-fund && npm cache clean --force
COPY packages/shared packages/shared
COPY apps/api apps/api
# A new volume copies the owner of this folder, so the worker can write to it without being root.
RUN mkdir /data /photos && chown node:node /data /photos
ENV NODE_ENV=production
USER node
# Not through npm, which does not always pass on the signal to stop.
CMD ["node", "apps/api/src/server.ts"]

# The image gives Caddy the right to open port 80, which some hosts forbid. A plain copy does not have it.
FROM web AS caddy-plain
RUN cp /usr/bin/caddy /caddy

# The last one, because Render always builds the last.
FROM api AS together
COPY --from=caddy-plain /caddy /usr/local/bin/caddy
COPY --from=web /etc/caddy/Caddyfile /etc/caddy/Caddyfile
COPY --from=web /srv /srv
CMD ["node", "apps/api/src/together.ts"]
