# =============================================================================
# Savel PDF Service — WeasyPrint + FastAPI
# =============================================================================

# Debian 13 "trixie" (T1020), pinned by digest so a rebuild cannot silently
# change the base; bump deliberately and re-run scripts/verify-sidecars-e2e.ts.
FROM astral/uv:0.9.30-python3.12-trixie-slim@sha256:41eb228142f776ed8df9e51fba89ee31f018c04a0452645c014783546b164c03

# Python best practices
ENV UV_COMPILE_BYTECODE=1 \
    UV_LINK_MODE=copy \
    PYTHONUNBUFFERED=1

# WeasyPrint runtime dependencies (Cairo, Pango, GDK-Pixbuf for SVG)
RUN apt-get update && apt-get install -y --no-install-recommends \
    libpango-1.0-0 \
    libpangocairo-1.0-0 \
    libgdk-pixbuf-2.0-0 \
    libcairo2 \
    shared-mime-info \
    fonts-liberation \
    fonts-inter \
    fonts-noto-core \
    curl \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app

# Create non-root user
RUN groupadd -r erena && useradd -r -g erena -d /app -s /sbin/nologin erena

COPY pyproject.toml uv.lock* ./
RUN uv sync --no-dev --no-install-project

COPY app.py .

RUN chown -R erena:erena /app

USER erena

EXPOSE 8000

HEALTHCHECK --interval=5s --timeout=5s --start-period=10s --retries=3 \
    CMD curl -f http://localhost:8000/health || exit 1

CMD ["uv", "run", "uvicorn", "app:app", "--host", "0.0.0.0", "--port", "8000"]
