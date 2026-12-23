# syntax=docker/dockerfile:1
# Build from the repository root. Three final targets:
#   app      applies pending migrations, then starts the server: for a host that runs one container (default)
#   web      the Next.js server
#   migrate  applies pending migrations and exits
FROM node:22-slim AS base
ENV COREPACK_ENABLE_DOWNLOAD_PROMPT=0 NEXT_TELEMETRY_DISABLED=1
RUN corepack enable
WORKDIR /repo

FROM base AS manifests
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/web/package.json apps/web/
COPY packages/database/package.json packages/database/
COPY packages/exam-engine/package.json packages/exam-engine/
COPY packages/question-schema/package.json packages/question-schema/
COPY packages/scoring-engine/package.json packages/scoring-engine/
COPY packages/validation/package.json packages/validation/

FROM manifests AS build
RUN pnpm install --frozen-lockfile --filter "@studyflow/web..."
COPY . .
# Compiled into the browser bundle, so they are public by design. Never pass a secret here.
ARG NEXT_PUBLIC_SUPABASE_URL
ARG NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY
RUN BUILD_STANDALONE=true pnpm --filter @studyflow/web build

FROM manifests AS migrate-build
RUN pnpm install --frozen-lockfile --prod --filter "@studyflow/database..."
COPY packages packages

FROM node:22-slim AS migrate
COPY --from=migrate-build /repo /repo
USER node
WORKDIR /repo/packages/database
CMD ["node", "src/cli/migrate.ts"]

FROM node:22-slim AS web
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 HOSTNAME=0.0.0.0 PORT=3000
WORKDIR /app
COPY --from=build /repo/apps/web/.next/standalone ./
COPY --from=build /repo/apps/web/.next/static ./apps/web/.next/static
USER node
EXPOSE 3000
HEALTHCHECK --interval=15s --timeout=5s --start-period=20s --retries=3 \
  CMD ["node", "-e", "fetch(`http://127.0.0.1:${process.env.PORT}/api/v1/health`).then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))"]
CMD ["node", "apps/web/server.js"]

FROM web AS app
COPY --from=migrate-build /repo /migrate
# `exec` hands the stop signal to the server. A failed migration stops the container before it serves.
CMD ["sh", "-c", "node /migrate/packages/database/src/cli/migrate.ts && exec node apps/web/server.js"]
