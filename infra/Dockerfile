# Two images from one file: "api" also runs the worker and the migrations, and "web" serves the app.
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
