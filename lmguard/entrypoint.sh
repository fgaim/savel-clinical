#!/bin/sh
set -e

# Add venv to PATH so litellm_proxy_extras can find the prisma CLI
export PATH="/app/.venv/bin:$PATH"

# Ensure the LMGuard database exists (replaces the pginit init-container)
psql "$DATABASE_URL" -c "SELECT 1" >/dev/null 2>&1 || {
  # DATABASE_URL points to savel_lmguard which may not exist yet.
  # Extract the base connection (without db name) and create it.
  BASE_URL="$(echo "$DATABASE_URL" | sed 's|/[^/]*$|/postgres|')"
  DB_NAME="$(echo "$DATABASE_URL" | sed 's|.*/||')"
  psql "$BASE_URL" -tc "SELECT 1 FROM pg_database WHERE datname = '$DB_NAME'" \
    | grep -q 1 || psql "$BASE_URL" -c "CREATE DATABASE \"$DB_NAME\""
}

# Start LiteLLM proxy (runs Prisma migrations on startup)
# Use venv binary directly — uv run recompiles bytecode on every start.
exec litellm --config /app/config.yaml --port 4000 --host 0.0.0.0
