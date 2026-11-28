#!/bin/sh
set -e
# Migrations and seed run on every start; both must be safe to re-run (savel-core convention).
echo "Running database migrations..."
n=0
until bunx prisma migrate deploy; do
  n=$((n + 1)); [ $n -ge 10 ] && { echo "ERROR: migrations failed after $n attempts"; exit 1; }
  echo "  migration failed, retrying in 3s ($n/10)"; sleep 3
done
echo "Seeding database..."
bunx prisma db seed
echo "Starting portal..."
exec "$@"
