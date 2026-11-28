"""Savel Clinical Python sidecar.

GET  /health
POST /extract        fetch one public URL and extract its text (HTML via trafilatura, PDF with page breaks)
POST /extract-pdf    raw PDF bytes in the body (Portal upload) -> text with page breaks
GET  /pubmed/search  PubMed abstracts via NCBI E-utilities (public, no key needed at low volume)
POST /risk/train     train the experimental flare-after-taper model on synthetic rows
POST /risk/predict   predict with the trained model, with per-feature attributions

Extraction is ported from erena.fyi collector/app/main.py @462c769 (SSRF guard, PDF page breaks).
The risk model is trained on synthetic data only and is always labelled:
"Experimental — trained on synthetic data — not clinically valid."
"""
from __future__ import annotations

import io
import ipaddress
import json
import logging
import re
import socket
import xml.etree.ElementTree as ET
from typing import Any
from urllib.parse import urlsplit

import httpx
import numpy as np
import trafilatura
from fastapi import FastAPI, Request
from pydantic import BaseModel, Field
from pypdf import PdfReader
from sklearn.calibration import CalibratedClassifierCV
from sklearn.ensemble import HistGradientBoostingClassifier
from sklearn.inspection import permutation_importance
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import brier_score_loss, roc_auc_score
from sklearn.model_selection import StratifiedKFold, cross_val_predict
from sklearn.pipeline import make_pipeline
from sklearn.preprocessing import StandardScaler

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s %(message)s")
log = logging.getLogger("clinical-py")
app = FastAPI(title="Savel Clinical sidecar", version="0.2.0")

DISCLAIMER = "Experimental — trained on synthetic data — not clinically valid."
USER_AGENT = "SavelClinical/0.2 (research prototype; public sources only)"

# ------------------------------------------------------------------ extraction (from erena collector)
MAX_PDF_BYTES = 40 * 1024 * 1024
BLOCKED_HOSTS = {"localhost", "postgres", "clinical-postgres", "redis", "clinical-redis", "lmguard", "clinical-lmguard", "weasyprint", "clinical-weasyprint", "portal", "clinical-portal", "worker", "clinical-worker", "clinical-py", "pgweb"}


class ExtractRequest(BaseModel):
    url: str
    max_chars: int = 2_000_000


def _assert_public_url(url: str) -> None:
    """Reject non-HTTP(S) schemes and private, loopback, link-local or internal Docker hosts (SSRF guard)."""
    parsed = urlsplit(url.strip())
    if parsed.scheme not in ("http", "https") or not parsed.hostname:
        raise ValueError("URL must be a public http(s) address")
    host = parsed.hostname.lower().rstrip(".")
    if host in BLOCKED_HOSTS or host.endswith((".local", ".internal", ".localhost")):
        raise ValueError(f"blocked internal host: {host}")
    infos = socket.getaddrinfo(host, None, proto=socket.IPPROTO_TCP)
    for info in infos:
        ip = ipaddress.ip_address(info[4][0])
        if ip.is_private or ip.is_loopback or ip.is_link_local or ip.is_multicast or ip.is_reserved or ip.is_unspecified:
            raise ValueError(f"private or reserved address blocked: {host}")


def _check_request(request: httpx.Request) -> None:
    _assert_public_url(str(request.url))


def _pdf_text(data: bytes) -> tuple[str, str]:
    """Text and title of a PDF. Pages are separated by form feeds so callers can cite pages."""
    reader = PdfReader(io.BytesIO(data))
    pages = [(p.extract_text() or "").strip() for p in reader.pages]
    text = "\f".join(re.sub(r"[ \t]+", " ", t) for t in pages)
    title = (reader.metadata.title if reader.metadata and reader.metadata.title else "") or ""
    return text, title.strip()


@app.get("/health")
def health() -> dict[str, Any]:
    return {"status": "ok", "service": "clinical-py", "model_trained": _MODEL["model"] is not None, "disclaimer": DISCLAIMER}


@app.post("/extract-pdf")
async def extract_pdf(request: Request) -> dict[str, Any]:
    data = await request.body()
    if not data.startswith(b"%PDF"):
        return {"error": "not a PDF"}
    if len(data) > MAX_PDF_BYTES:
        return {"error": "PDF too large (max 40 MB)"}
    try:
        text, title = _pdf_text(data)
        return {"item": {"title": title, "text": text}}
    except Exception as e:  # noqa: BLE001
        return {"error": f"{type(e).__name__}: {e}"[:500]}


@app.post("/extract")
def extract(req: ExtractRequest) -> dict[str, Any]:
    try:
        _assert_public_url(req.url)
        with httpx.Client(headers={"User-Agent": USER_AGENT, "Accept-Language": "en"}, timeout=120, follow_redirects=True, event_hooks={"request": [_check_request]}) as c:
            r = c.get(req.url)
            r.raise_for_status()
        if r.content.startswith(b"%PDF"):
            text, title = _pdf_text(r.content[:MAX_PDF_BYTES])
            return {"item": {"title": title, "text": text[: req.max_chars]}}
        md = trafilatura.extract(r.text, output_format="markdown", include_formatting=True, include_tables=True, include_links=False, include_images=False, include_comments=False, url=req.url)
        meta = json.loads(trafilatura.extract(r.text, output_format="json", with_metadata=True, url=req.url) or "{}")
        if not md:
            return {"error": "no readable text found"}
        return {"item": {"title": meta.get("title") or "", "text": md[: req.max_chars]}}
    except Exception as e:  # noqa: BLE001
        return {"error": f"{type(e).__name__}: {e}"[:500]}


# ------------------------------------------------------------------ PubMed (public NCBI E-utilities)
@app.get("/pubmed/search")
async def pubmed_search(query: str, max_results: int = 10) -> dict[str, Any]:
    """Abstracts for a query: esearch for ids, efetch for title, journal, year and abstract text."""
    max_results = max(1, min(max_results, 50))
    base = "https://eutils.ncbi.nlm.nih.gov/entrez/eutils"
    async with httpx.AsyncClient(timeout=30.0, headers={"User-Agent": USER_AGENT}) as client:
        es = await client.get(f"{base}/esearch.fcgi", params={"db": "pubmed", "term": query, "retmode": "json", "retmax": max_results, "sort": "relevance"})
        es.raise_for_status()
        ids = es.json().get("esearchresult", {}).get("idlist", [])
        if not ids:
            return {"query": query, "articles": []}
        ef = await client.get(f"{base}/efetch.fcgi", params={"db": "pubmed", "id": ",".join(ids), "retmode": "xml"})
        ef.raise_for_status()
    root = ET.fromstring(ef.text)
    out = []
    for art in root.findall(".//PubmedArticle"):
        pmid = (art.findtext(".//PMID") or "").strip()
        title = "".join(art.find(".//ArticleTitle").itertext()).strip() if art.find(".//ArticleTitle") is not None else ""
        parts = []
        for ab in art.findall(".//Abstract/AbstractText"):
            label = ab.get("Label")
            txt = "".join(ab.itertext()).strip()
            parts.append(f"{label}: {txt}" if label else txt)
        abstract = "\n".join(p for p in parts if p)
        journal = (art.findtext(".//Journal/Title") or "").strip()
        year = (art.findtext(".//JournalIssue/PubDate/Year") or art.findtext(".//JournalIssue/PubDate/MedlineDate") or "")[:4]
        authors = [f"{a.findtext('LastName') or ''} {a.findtext('Initials') or ''}".strip() for a in art.findall(".//AuthorList/Author")][:6]
        if pmid and abstract:
            out.append({"pmid": pmid, "title": title, "journal": journal, "year": year, "authors": authors, "abstract": abstract, "url": f"https://pubmed.ncbi.nlm.nih.gov/{pmid}/", "license": "PubMed abstract (NCBI); copyright of the publisher, quoted for research with attribution"})
    return {"query": query, "articles": out}


# ------------------------------------------------------------------ experimental risk model
class Row(BaseModel):
    patient_id: str
    features: dict[str, float]
    label: int | None = None


class TrainRequest(BaseModel):
    rows: list[Row] = Field(min_length=30)
    feature_names: list[str]
    seed: int = 42
    folds: int = 5


class PredictRequest(BaseModel):
    rows: list[Row]


_MODEL: dict[str, Any] = {"model": None, "baseline": None, "features": [], "version": None, "metrics": None, "importance": None}


def _matrix(rows: list[Row], names: list[str]) -> np.ndarray:
    return np.array([[float(r.features.get(n, 0.0)) for n in names] for r in rows], dtype=float)


def _calibration(y: np.ndarray, p: np.ndarray, bins: int = 5) -> list[dict[str, Any]]:
    edges = np.linspace(0, 1, bins + 1)
    out = []
    for i in range(bins):
        m = (p >= edges[i]) & (p < edges[i + 1] if i < bins - 1 else p <= edges[i + 1])
        if m.sum():
            out.append({"bin": f"{edges[i]:.1f}-{edges[i + 1]:.1f}", "count": int(m.sum()), "mean_predicted": round(float(p[m].mean()), 3), "observed_rate": round(float(y[m].mean()), 3)})
    return out


@app.post("/risk/train")
def train(req: TrainRequest) -> dict[str, Any]:
    rows = [r for r in req.rows if r.label is not None]
    X = _matrix(rows, req.feature_names)
    y = np.array([r.label for r in rows], dtype=int)
    if len(set(y.tolist())) < 2 or min(np.bincount(y)) < req.folds:
        return {"ok": False, "error": "need both outcomes, at least one per fold", "disclaimer": DISCLAIMER}
    cv = StratifiedKFold(n_splits=req.folds, shuffle=True, random_state=req.seed)
    baseline = make_pipeline(StandardScaler(), LogisticRegression(C=0.5, max_iter=1000, random_state=req.seed))
    gbm = CalibratedClassifierCV(HistGradientBoostingClassifier(max_depth=3, learning_rate=0.06, max_iter=200, l2_regularization=1.0, random_state=req.seed), method="isotonic", cv=3)
    # Out-of-fold predictions: every patient is scored by a model that never saw them.
    p_base = cross_val_predict(baseline, X, y, cv=cv, method="predict_proba")[:, 1]
    p_gbm = cross_val_predict(gbm, X, y, cv=cv, method="predict_proba")[:, 1]
    fold_auc = []
    p_best = p_gbm if roc_auc_score(y, p_gbm) >= roc_auc_score(y, p_base) else p_base
    for _, te in cv.split(X, y):
        if len(set(y[te].tolist())) == 2:
            fold_auc.append(roc_auc_score(y[te], p_best[te]))
    baseline.fit(X, y)
    gbm.fit(X, y)
    imp = permutation_importance(gbm, X, y, scoring="roc_auc", n_repeats=10, random_state=req.seed)
    importance = sorted(({"feature": n, "importance": round(float(m), 4), "sd": round(float(s), 4)} for n, m, s in zip(req.feature_names, imp.importances_mean, imp.importances_std)), key=lambda d: -d["importance"])
    # Model selection on out-of-fold AUROC: with few events the regularised logistic model often wins.
    auc_gbm, auc_base = float(roc_auc_score(y, p_gbm)), float(roc_auc_score(y, p_base))
    use_gbm = auc_gbm >= auc_base
    chosen, p_chosen = (gbm, p_gbm) if use_gbm else (baseline, p_base)
    if not use_gbm:
        imp = permutation_importance(baseline, X, y, scoring="roc_auc", n_repeats=10, random_state=req.seed)
        importance = sorted(({"feature": n, "importance": round(float(m), 4), "sd": round(float(s), 4)} for n, m, s in zip(req.feature_names, imp.importances_mean, imp.importances_std)), key=lambda d: -d["importance"])
    version = f"synth-{'hgb-cal' if use_gbm else 'logreg'}-v2.{len(rows)}"
    metrics = {
        "n": int(len(rows)), "positives": int(y.sum()), "prevalence": round(float(y.mean()), 3), "folds": req.folds, "model": "calibrated gradient boosting" if use_gbm else "regularised logistic regression",
        "auroc": round(max(auc_gbm, auc_base), 3), "auroc_fold_mean": round(float(np.mean(fold_auc)), 3) if fold_auc else None, "auroc_fold_sd": round(float(np.std(fold_auc)), 3) if fold_auc else None,
        "auroc_gbm": round(auc_gbm, 3), "auroc_baseline_logreg": round(auc_base, 3),
        "brier": round(float(brier_score_loss(y, p_chosen)), 4), "brier_baseline_logreg": round(float(brier_score_loss(y, p_base)), 4),
        "calibration": _calibration(y, p_chosen),
    }
    _MODEL.update({"model": chosen, "baseline": baseline, "features": req.feature_names, "version": version, "metrics": metrics, "importance": importance})
    log.info("risk model trained: %s", metrics)
    return {"ok": True, "model_version": version, "metrics": metrics, "importance": importance, "disclaimer": DISCLAIMER}


@app.post("/risk/predict")
def predict(req: PredictRequest) -> dict[str, Any]:
    if _MODEL["model"] is None:
        return {"ok": False, "error": "model not trained", "disclaimer": DISCLAIMER}
    names: list[str] = _MODEL["features"]
    X = _matrix(req.rows, names)
    probs = _MODEL["model"].predict_proba(X)[:, 1]
    # Per-patient attributions from the logistic baseline: coefficient × standardised value. Simple,
    # additive and readable; the calibrated boosted model gives the probability.
    scaler: StandardScaler = _MODEL["baseline"].named_steps["standardscaler"]
    lr: LogisticRegression = _MODEL["baseline"].named_steps["logisticregression"]
    contrib = scaler.transform(X) * lr.coef_[0]
    out = []
    for i, r in enumerate(req.rows):
        p = float(probs[i])
        top = sorted(({"feature": n, "value": round(float(X[i, j]), 3), "contribution": round(float(contrib[i, j]), 3)} for j, n in enumerate(names)), key=lambda d: -abs(d["contribution"]))[:5]
        out.append({"patient_id": r.patient_id, "risk": round(p, 4), "band": "high" if p >= 0.6 else "moderate" if p >= 0.35 else "low", "contributors": top})
    return {"ok": True, "model_version": _MODEL["version"], "predictions": out, "disclaimer": DISCLAIMER}
