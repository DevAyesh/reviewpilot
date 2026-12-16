FROM node:20-bookworm-slim AS builder
WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends openssl && rm -rf /var/lib/apt/lists/* && corepack enable
COPY . .
RUN HUSKY=0 pnpm install --frozen-lockfile && NEXT_TELEMETRY_DISABLED=1 pnpm build
FROM node:20-bookworm-slim AS runner
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1
WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends openssl && rm -rf /var/lib/apt/lists/*
COPY --from=builder --chown=node:node /app /app
USER node
CMD ["node","node_modules/next/dist/bin/next","start","apps/web"]
