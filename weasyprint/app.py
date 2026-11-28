"""erena PDF render service (from savel-core) — converts HTML/CSS to PDF via WeasyPrint."""

import asyncio
import base64
import binascii
import logging
import os
import re

import sentry_sdk
from pythonjsonlogger.jsonlogger import JsonFormatter
from sentry_sdk.integrations.fastapi import FastApiIntegration

if dsn := os.getenv("SENTRY_DSN"):
    sentry_sdk.init(
        dsn=dsn,
        integrations=[FastApiIntegration()],
        traces_sample_rate=0.1,
        environment=os.getenv("NODE_ENV", "production"),
        server_name="weasyprint",
    )

_handler = logging.StreamHandler()
_handler.setFormatter(JsonFormatter("%(levelname)s %(name)s %(message)s"))
logging.basicConfig(level=logging.INFO, handlers=[_handler], force=True)

logger = logging.getLogger(__name__)

from fastapi import FastAPI, Response
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field

import weasyprint

app = FastAPI(title="erena PDF render service")

# Article figures arrive inline as data: URIs (a 2000 px PNG is a few MB in base64).
MAX_HTML_BYTES = 40_000_000  # 40 MB
# The only resources a document may carry: PNG and JPEG images inline (data:), base64-encoded.
_INLINE_IMAGE = re.compile(r"^data:(image/(?:png|jpeg));base64,([A-Za-z0-9+/=\s]+)$")
PDF_TIMEOUT_SECONDS = 30


class _BlockingURLFetcher(weasyprint.URLFetcher):
    """Block all resource fetching (file://, http://, …) except inline PNG and JPEG images.

    Our HTML uses inline styles only. Article figures (erena E209) are embedded by the
    portal as data:image/png or data:image/jpeg URIs, decoded here without any I/O.
    This prevents SSRF and local file read attacks via CSS @import / url().

    WeasyPrint 70 only accepts URLFetcher instances. Raising a non-fatal error
    from fetch() makes WeasyPrint skip the resource and keep rendering; the
    empty protocol allowlist and disabled redirects back that up should fetch()
    ever be bypassed.
    """

    def __init__(self):
        super().__init__(allowed_protocols=(), allow_redirects=False, fail_on_errors=False)

    def fetch(self, url, headers=None):
        if (m := _INLINE_IMAGE.match(url)):
            try:
                body = base64.b64decode(m[2], validate=False)
            except (binascii.Error, ValueError) as e:
                raise PermissionError("Invalid inline image") from e
            return weasyprint.urls.URLFetcherResponse(url, body, {"Content-Type": m[1]})
        raise PermissionError(f"External resource fetching is blocked: {url[:80]}")


def _generate(html: str) -> bytes:
    """Run WeasyPrint (CPU-bound) — called via asyncio.to_thread."""
    # A fetcher per render: URLFetcher keeps per-request state and renders run
    # concurrently in worker threads.
    return weasyprint.HTML(
        string=html,
        url_fetcher=_BlockingURLFetcher(),
    ).write_pdf()


class ConvertRequest(BaseModel):
    html: str = Field(..., max_length=MAX_HTML_BYTES)


@app.get("/health")
def health():
    """Health check endpoint for load balancers and monitoring"""
    return {"status": "healthy", "service": "weasyprint-pdf-render"}


@app.post("/convert")
async def convert(req: ConvertRequest):
    """Convert HTML to PDF"""
    try:
        pdf_bytes = await asyncio.wait_for(
            asyncio.to_thread(_generate, req.html),
            timeout=PDF_TIMEOUT_SECONDS,
        )
        return Response(content=pdf_bytes, media_type="application/pdf")
    except asyncio.TimeoutError:
        return JSONResponse(status_code=504, content={"error": f"PDF generation timed out after {PDF_TIMEOUT_SECONDS}s"})
    except PermissionError as e:
        return JSONResponse(status_code=400, content={"error": str(e)})
    except Exception as e:
        logger.exception("PDF generation failed")
        return JSONResponse(status_code=500, content={"error": f"PDF generation failed: {str(e)}"})
