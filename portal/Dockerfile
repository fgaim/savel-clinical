# erena portal - production image (bun). Build context: repo root.
FROM oven/bun:1.4.2-alpine AS base

FROM base AS deps
RUN apk add --no-cache libc6-compat
WORKDIR /app
COPY portal/package.json portal/bun.lock* ./
RUN --mount=type=cache,id=erena-bun,target=/root/.bun/install/cache,sharing=locked bun install --frozen-lockfile --ignore-scripts

FROM base AS builder
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY portal/ .
RUN bunx prisma generate
ENV NEXT_TELEMETRY_DISABLED=1
RUN --mount=type=cache,id=erena-next,target=/app/.next/cache,sharing=locked bun run next build

FROM base AS prod-deps
WORKDIR /app
COPY portal/package.json portal/bun.lock* ./
RUN --mount=type=cache,id=erena-bun,target=/root/.bun/install/cache,sharing=locked bun install --frozen-lockfile --ignore-scripts --production

FROM base AS runner
WORKDIR /app
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 PORT=3000 HOSTNAME=0.0.0.0
RUN apk add --no-cache curl && addgroup --system --gid 1001 erena && adduser --system --uid 1001 -G erena erena
COPY --from=prod-deps --chown=erena:erena /app/node_modules ./node_modules
COPY --from=builder --chown=erena:erena /app/generated ./generated
COPY --from=builder --chown=erena:erena /app/.next ./.next
COPY --from=builder --chown=erena:erena /app/package.json /app/next.config.ts /app/tsconfig.json /app/prisma.config.ts ./
COPY --from=builder --chown=erena:erena /app/prisma ./prisma
COPY --from=builder --chown=erena:erena /app/lib ./lib
COPY --chown=erena:erena config ./config
COPY --chown=erena:erena docs ./docs
COPY --chown=erena:erena articles ./articles
COPY --chown=erena:erena portal/entrypoint.sh ./entrypoint.sh
RUN chmod +x ./entrypoint.sh
USER erena
EXPOSE 3000
HEALTHCHECK --interval=5s --timeout=5s --start-period=30s --retries=6 CMD curl -f http://localhost:3000/api/health || exit 1
ENTRYPOINT ["/app/entrypoint.sh"]
CMD ["bun", "run", "next", "start", "-p", "3000"]
