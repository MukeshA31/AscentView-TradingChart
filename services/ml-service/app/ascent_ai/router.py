"""FastAPI endpoints for AscentAI proprietary ML training, prediction, Parquet datasets, and drift monitoring."""
import os
from typing import Any, Dict, List, Optional
from fastapi import APIRouter, Depends, Header, HTTPException
from pydantic import BaseModel, Field

from .feature_schema import CORE_FEATURE_COLS, SCHEMA_VERSION, extract_point_in_time_features
from .models_engine import predict_ascentai_model, train_ascentai_model


def require_ml_token(x_ml_token: Optional[str] = Header(default=None)) -> None:
    expected = os.environ.get("ML_SERVICE_TOKEN", "")
    if expected and x_ml_token != expected:
        raise HTTPException(status_code=401, detail="Invalid inter-service token")


router = APIRouter(dependencies=[Depends(require_ml_token)])


class AscentCandle(BaseModel):
    timestamp: int
    open: float
    high: float
    low: float
    close: float
    volume: float = 0.0
    buy_pct: Optional[float] = Field(None, ge=0, le=1)
    cvd_norm: Optional[float] = None
    book_imbalance: Optional[float] = Field(None, ge=-1, le=1)


class AscentTrainRequest(BaseModel):
    model_family: str = "AscentAI-Breakout"
    instrument: str = "NSE:RELIANCE"
    candles: List[AscentCandle] = Field(..., min_length=60)
    fee_bps: float = Field(5, ge=0, le=100)
    slippage_bps: float = Field(1, ge=0, le=100)
    horizon_bars: int = Field(12, ge=1, le=50)
    stop_atr_mult: float = Field(1.0, ge=0.2, le=5)
    target_r_mult: float = Field(1.8, ge=0.5, le=10)
    has_orderflow_history: bool = False


class AscentPredictRequest(BaseModel):
    artifact_path: str
    candles: List[AscentCandle] = Field(..., min_length=25)


@router.get("/health")
def ascent_ai_health():
    return {
        "ok": True,
        "module": "ascent_ai",
        "schema_version": SCHEMA_VERSION,
        "supported_families": [
            "AscentAI-Breakout",
            "AscentAI-Regime",
            "AscentAI-Strategy",
            "AscentAI-Volatility",
            "AscentAI-Risk",
            "AscentAI-Flow",
        ],
    }


@router.post("/features")
def compute_features(payload: Dict[str, Any]):
    candles = payload.get("candles") or []
    if len(candles) < 25:
        raise HTTPException(status_code=400, detail="Minimum 25 candles required")
    df = extract_point_in_time_features(candles)
    cols = ["timestamp"] + [c for c in CORE_FEATURE_COLS if c in df.columns]
    return {"ok": True, "schema_version": SCHEMA_VERSION, "rows": df[cols].tail(30).to_dict(orient="records")}


@router.post("/train")
def train_candidate(req: AscentTrainRequest):
    try:
        res = train_ascentai_model(
            {
                "model_family": req.model_family,
                "instrument": req.instrument,
                "candles": [c.model_dump(exclude_none=True) for c in req.candles],
                "fee_bps": req.fee_bps,
                "slippage_bps": req.slippage_bps,
                "horizon_bars": req.horizon_bars,
                "stop_atr_mult": req.stop_atr_mult,
                "target_r_mult": req.target_r_mult,
                "has_orderflow_history": req.has_orderflow_history,
            }
        )
        return res
    except ValueError as err:
        raise HTTPException(status_code=400, detail=str(err))


@router.post("/predict")
def predict_candidate(req: AscentPredictRequest):
    try:
        res = predict_ascentai_model(req.artifact_path, [c.model_dump(exclude_none=True) for c in req.candles])
        return {"ok": True, "prediction": res}
    except FileNotFoundError as err:
        raise HTTPException(status_code=404, detail=str(err))
    except ValueError as err:
        raise HTTPException(status_code=400, detail=str(err))
