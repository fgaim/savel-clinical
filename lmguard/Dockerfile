# =============================================================================
# LMGuard - LLM Proxy via LiteLLM
# Routes requests to multiple providers, tracks usage, enforces quotas
# =============================================================================

# Debian 13 "trixie" (T1020), pinned by digest so a rebuild cannot silently
# change the base; bump deliberately and re-run scripts/verify-sidecars-e2e.ts.
FROM astral/uv:0.9.30-python3.12-trixie-slim@sha256:41eb228142f776ed8df9e51fba89ee31f018c04a0452645c014783546b164c03

ENV UV_COMPILE_BYTECODE=1 \
    UV_LINK_MODE=copy \
    PYTHONUNBUFFERED=1

WORKDIR /app

# Node.js for the Prisma CLI, from the official image pinned to a patched
# release. Debian's own nodejs package lags behind (bookworm shipped Node 18,
# end of life), so it would miss security fixes like the October 2026 release.
COPY --from=node:22.23.4-trixie-slim@sha256:8eb619e402eaede1748a3c8173bffab391592812e85136452f781741c7242ddf /usr/local/bin/node /usr/local/bin/node
COPY --from=node:22.23.4-trixie-slim@sha256:8eb619e402eaede1748a3c8173bffab391592812e85136452f781741c7242ddf /usr/local/lib/node_modules /usr/local/lib/node_modules
RUN ln -s ../lib/node_modules/npm/bin/npm-cli.js /usr/local/bin/npm \
    && ln -s ../lib/node_modules/npm/bin/npx-cli.js /usr/local/bin/npx

# libatomic1 (Prisma engine), curl (healthcheck), postgresql-client
# (post-migration fix in entrypoint)
RUN apt-get update && apt-get install -y --no-install-recommends \
    libatomic1 curl postgresql-client \
    && rm -rf /var/lib/apt/lists/*

# Create non-root user
RUN useradd --create-home --shell /bin/bash --uid 1000 clinical \
    && mkdir -p /home/clinical/.cache/uv \
    && chown -R clinical:clinical /app /home/clinical/.cache

USER clinical

ENV UV_CACHE_DIR=/home/clinical/.cache/uv

# Install dependencies
COPY --chown=clinical:clinical pyproject.toml uv.lock ./
RUN --mount=type=cache,target=/home/clinical/.cache/uv,uid=1000,gid=1000 \
    uv sync --no-dev --no-install-project

# Generate LiteLLM's internal Prisma client
RUN SCHEMA=$(find /app/.venv -path "*/litellm/proxy/schema.prisma" -print -quit) && \
    uv run prisma generate --schema "$SCHEMA"

# Copy configuration and entrypoint
COPY --chown=clinical:clinical config.yaml entrypoint.sh ./
RUN chmod +x entrypoint.sh

EXPOSE 4000

HEALTHCHECK --interval=5s --timeout=5s --start-period=30s --retries=6 \
    CMD curl -f http://localhost:4000/health/liveliness || exit 1

CMD ["./entrypoint.sh"]
