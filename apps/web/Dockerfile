# Next.js dashboard. Build context is the repo root (Bun workspace + bun.lock).
#   docker build -f apps/web/Dockerfile .
FROM node:22-alpine AS build
RUN npm install -g bun@1.4.2
WORKDIR /repo

ENV HUSKY=0 \
    NEXT_TELEMETRY_DISABLED=1 \
    NEXT_OUTPUT=standalone

COPY package.json bun.lock ./
COPY apps/web/package.json apps/web/
RUN bun install --frozen-lockfile

COPY apps/web apps/web
RUN bun run --filter web build

FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    HOSTNAME=0.0.0.0 \
    PORT=3000

RUN addgroup -S -g 1001 nextjs && adduser -S -u 1001 -G nextjs nextjs

# Standalone output mirrors the monorepo layout, so server.js lives under apps/web/.
COPY --from=build --chown=nextjs:nextjs /repo/apps/web/.next/standalone ./
COPY --from=build --chown=nextjs:nextjs /repo/apps/web/.next/static ./apps/web/.next/static
COPY --from=build --chown=nextjs:nextjs /repo/apps/web/public ./apps/web/public

USER nextjs
EXPOSE 3000
CMD ["node", "apps/web/server.js"]
