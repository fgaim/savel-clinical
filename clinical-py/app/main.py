"""Savel Clinical Python sidecar.

Provides:
1. Public PubMed NCBI E-utilities abstract fetcher (Section 4.3).
2. Experimental flare-after-taper risk model trained strictly on synthetic data (Section 4.5).
   Always labelled: "Experimental — trained on synthetic data — not clinically valid."
"""
from __future__ import annotations

import math
from typing import Any

import httpx
import numpy as np
from fastapi import FastAPI
from pydantic import BaseModel, Field
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import brier_score_loss, roc_auc_score
from sklearn.preprocessing import StandardScaler

app = FastAPI(title="Savel Clinical Python Sidecar", version="0.1.0")

DISCLAIMER = "Experimental — trained on synthetic data — not clinically valid."


class FeatureRow(BaseModel):
    patient_id: str
    age: float
    disease_duration_years: float
    seropositive: float
    remission_months: float
    das28_last: float
    das28_mean_12m: float
    crp_last: float
    prior_flares: float
    on_biologic: float
    on_jak: float
    on_glucocorticoid: float
    comorbidity_count: float
    label_flare_12m: int | None = None


class TrainRequest(BaseModel):
    rows: list[FeatureRow] = Field(min_length=20)
    holdout_fraction: float = Field(default=0.25, ge=0.1, le=0.5)
    seed: int = 42


class PredictRequest(BaseModel):
    rows: list[FeatureRow]


FEATURE_NAMES = [
    "age",
    "disease_duration_years",
    "seropositive",
    "remission_months",
    "das28_last",
    "das28_mean_12m",
    "crp_last",
    "prior_flares",
    "on_biologic",
    "on_jak",
    "on_glucocorticoid",
    "comorbidity_count",
]

_MODEL_STATE: dict[str, Any] = {
    "scaler": None,
    "model": None,
    "version": "synth-logreg-v1.0.0",
    "metrics": None,
}


def _to_matrix(rows: list[FeatureRow]) -> np.ndarray:
    return np.array(
        [[getattr(r, name) for name in FEATURE_NAMES] for r in rows],
        dtype=float,
    )


@app.get("/health")
async def health() -> dict[str, Any]:
    return {
        "status": "ok",
        "service": "clinical-py",
        "model_trained": _MODEL_STATE["model"] is not None,
        "disclaimer": DISCLAIMER,
    }


@app.post("/risk/train")
async def train_risk_model(req: TrainRequest) -> dict[str, Any]:
    labeled = [r for r in req.rows if r.label_flare_12m is not None]
    if len(labeled) < 20:
        return {"ok": False, "error": "Need at least 20 labeled synthetic rows", "disclaimer": DISCLAIMER}

    rng = np.random.default_rng(req.seed)
    idx = np.arange(len(labeled))
    rng.shuffle(idx)
    split = max(5, int(len(labeled) * (1 - req.holdout_fraction)))
    train_rows = [labeled[i] for i in idx[:split]]
    test_rows = [labeled[i] for i in idx[split:]]

    X_train = _to_matrix(train_rows)
    y_train = np.array([r.label_flare_12m for r in train_rows], dtype=int)
    X_test = _to_matrix(test_rows)
    y_test = np.array([r.label_flare_12m for r in test_rows], dtype=int)

    if len(set(y_train.tolist())) < 2 or len(set(y_test.tolist())) < 2:
        return {"ok": False, "error": "Both positive and negative synthetic outcomes required", "disclaimer": DISCLAIMER}

    scaler = StandardScaler()
    X_train_s = scaler.fit_transform(X_train)
    X_test_s = scaler.transform(X_test)

    clf = LogisticRegression(C=0.5, max_iter=500, random_state=req.seed)
    clf.fit(X_train_s, y_train)
    probs = clf.predict_proba(X_test_s)[:, 1]

    auroc = float(roc_auc_score(y_test, probs))
    brier = float(brier_score_loss(y_test, probs))

    # 5-bin calibration curve
    bins = np.linspace(0.0, 1.0, 6)
    calibration = []
    for i in range(5):
        mask = (probs >= bins[i]) & (probs < bins[i + 1] if i < 4 else probs <= bins[i + 1])
        if int(mask.sum()) > 0:
            calibration.append({
                "bin": f"{bins[i]:.1f}-{bins[i+1]:.1f}",
                "count": int(mask.sum()),
                "mean_predicted": round(float(probs[mask].mean()), 3),
                "observed_rate": round(float(y_test[mask].mean()), 3),
            })

    coefs = {
        name: round(float(w), 4)
        for name, w in zip(FEATURE_NAMES, clf.coef_[0])
    }
    metrics = {
        "model_version": _MODEL_STATE["version"],
        "train_n": len(train_rows),
        "test_n": len(test_rows),
        "positive_rate": round(float(y_test.mean()), 3),
        "auroc": round(auroc, 4),
        "brier_score": round(brier, 4),
        "calibration": calibration,
        "feature_weights": coefs,
        "disclaimer": DISCLAIMER,
    }
    _MODEL_STATE["scaler"] = scaler
    _MODEL_STATE["model"] = clf
    _MODEL_STATE["metrics"] = metrics
    return {"ok": True, **metrics}


@app.post("/risk/predict")
async def predict_risk(req: PredictRequest) -> dict[str, Any]:
    if _MODEL_STATE["model"] is None or _MODEL_STATE["scaler"] is None:
        return {"ok": False, "error": "Model not trained yet", "disclaimer": DISCLAIMER}

    scaler: StandardScaler = _MODEL_STATE["scaler"]
    clf: LogisticRegression = _MODEL_STATE["model"]
    X = _to_matrix(req.rows)
    X_s = scaler.transform(X)
    probs = clf.predict_proba(X_s)[:, 1]
    weights = clf.coef_[0]

    predictions = []
    for row, x_std, p in zip(req.rows, X_s, probs):
        contribs = [
            {
                "feature": name,
                "value": round(float(getattr(row, name)), 3),
                "contribution": round(float(x_std[i] * weights[i]), 4),
            }
            for i, name in enumerate(FEATURE_NAMES)
        ]
        contribs.sort(key=lambda c: abs(c["contribution"]), reverse=True)
        prob_val = round(float(p), 4)
        band = "high" if prob_val >= 0.45 else "moderate" if prob_val >= 0.2 else "low"
        predictions.append({
            "patient_id": row.patient_id,
            "flare_risk_12m": prob_val,
            "risk_band": band,
            "top_contributors": contribs[:5],
            "model_version": _MODEL_STATE["version"],
            "disclaimer": DISCLAIMER,
        })

    return {
        "ok": True,
        "model_version": _MODEL_STATE["version"],
        "disclaimer": DISCLAIMER,
        "predictions": predictions,
    }


@app.get("/pubmed/search")
async def pubmed_search(query: str, max_results: int = 5) -> dict[str, Any]:
    """Fetch public PubMed metadata via NCBI E-utilities (no API key required for low volume)."""
    max_results = max(1, min(max_results, 20))
    async with httpx.AsyncClient(timeout=20.0) as client:
        esearch = await client.get(
            "https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esearch.fcgi",
            params={"db": "pubmed", "term": query, "retmode": "json", "retmax": max_results, "sort": "relevance"},
        )
        esearch.raise_for_status()
        ids = esearch.json().get("esearchresult", {}).get("idlist", [])
        if not ids:
            return {"query": query, "articles": []}

        esummary = await client.get(
            "https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esummary.fcgi",
            params={"db": "pubmed", "id": ",".join(ids), "retmode": "json"},
        )
        esummary.raise_for_status()
        result = esummary.json().get("result", {})
        articles = []
        for pmid in ids:
            item = result.get(pmid, {})
            if not isinstance(item, dict):
                continue
            articles.append({
                "pmid": pmid,
                "title": item.get("title", ""),
                "journal": item.get("fulljournalname", item.get("source", "")),
                "pubdate": item.get("pubdate", ""),
                "url": f"https://pubmed.ncbi.nlm.nih.gov/{pmid}/",
                "license": "PubMed metadata / NCBI public domain",
            })
        return {"query": query, "articles": articles}
