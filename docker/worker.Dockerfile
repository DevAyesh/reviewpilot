FROM node:20-bookworm-slim AS base
WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends openssl && rm -rf /var/lib/apt/lists/* && corepack enable
FROM base AS builder
COPY . .
RUN HUSKY=0 pnpm install --frozen-lockfile && pnpm exec prisma generate --schema packages/shared/prisma/schema.prisma && pnpm exec tsc -p tsconfig.build.json
FROM base AS proddeps
COPY pnpm-lock.yaml pnpm-workspace.yaml .npmrc package.json ./
COPY apps/api/package.json apps/api/package.json
COPY apps/worker/package.json apps/worker/package.json
COPY apps/web/package.json apps/web/package.json
COPY packages/shared/package.json packages/shared/package.json
RUN pnpm --filter reviewpilot install --prod --ignore-scripts --frozen-lockfile
FROM base AS runner
ENV NODE_ENV=production
COPY --from=proddeps --chown=node:node /app/node_modules ./node_modules
COPY --from=builder --chown=node:node /app/node_modules/.prisma ./node_modules/.prisma
COPY --from=builder --chown=node:node /app/package.json ./package.json
COPY --from=builder --chown=node:node /app/dist ./dist
COPY --from=builder --chown=node:node /app/fixtures ./fixtures
USER node
CMD ["node","dist/apps/worker/src/index.js"]
