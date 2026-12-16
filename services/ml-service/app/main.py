"""FastAPI ML Research & Inference Microservice."""
import os
from typing import List, Optional
from fastapi import FastAPI, HTTPException, Header
from pydantic import BaseModel, Field
from .features import build_features, FEATURE_SCHEMA_VERSION
from .training import (
    train_and_persist_model,
    list_persisted_models,
    get_persisted_model,
    get_persisted_experiment,
    predict_with_model,
)

app = FastAPI(title="AscentView ML Service", version="1.2.0")
SERVICE_TOKEN = os.environ.get("ML_SERVICE_TOKEN", "")

from .ascent_ai.router import router as ascent_ai_router  # noqa: E402
app.include_router(ascent_ai_router, prefix="/ascent-ai")


def _check_auth(x_ml_token: Optional[str]) -> None:
    expected = os.environ.get("ML_SERVICE_TOKEN", "") or SERVICE_TOKEN
    if expected and x_ml_token != expected:
        raise HTTPException(status_code=401, detail="Invalid inter-service token")


class CandleInput(BaseModel):
    timestamp: int
    open: float
    high: float
    low: float
    close: float
    volume: float = 0.0


class FeaturesPayload(BaseModel):
    candles: List[CandleInput] = Field(..., min_length=25)


class TrainPayload(BaseModel):
    instrument: str
    timeframe: str
    horizon_bars: int = Field(default=4, ge=1, le=50)
    candles: List[CandleInput] = Field(..., min_length=60)


class PredictPayload(BaseModel):
    model_id: str
    model_version: Optional[str] = None
    candles: List[CandleInput] = Field(..., min_length=25)


@app.get("/health")
def health():
    return {"ok": True, "service": "ascentview-ml-service", "schema_version": FEATURE_SCHEMA_VERSION}


@app.post("/features")
def features(payload: FeaturesPayload, x_ml_token: Optional[str] = Header(default=None)):
    _check_auth(x_ml_token)
    df = build_features([c.model_dump() for c in payload.candles])
    return {"ok": True, "schema_version": FEATURE_SCHEMA_VERSION, "rows": df.tail(50).to_dict(orient="records")}


@app.post("/train")
def train(payload: TrainPayload, x_ml_token: Optional[str] = Header(default=None)):
    _check_auth(x_ml_token)
    try:
        record = train_and_persist_model(
            payload.instrument,
            payload.timeframe,
            [c.model_dump() for c in payload.candles],
            payload.horizon_bars,
        )
        return {"ok": True, "model": record}
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))


@app.get("/models")
def list_models(x_ml_token: Optional[str] = Header(default=None)):
    _check_auth(x_ml_token)
    return {"ok": True, "models": list_persisted_models()}


@app.get("/models/{model_id}")
def get_model(model_id: str, x_ml_token: Optional[str] = Header(default=None)):
    _check_auth(x_ml_token)
    model = get_persisted_model(model_id)
    if not model:
        raise HTTPException(status_code=404, detail=f"Model {model_id} not found")
    return {"ok": True, "model": model}


@app.post("/predict")
def predict(payload: PredictPayload, x_ml_token: Optional[str] = Header(default=None)):
    _check_auth(x_ml_token)
    try:
        res = predict_with_model(
            payload.model_id,
            [c.model_dump() for c in payload.candles],
            payload.model_version,
        )
        return {"ok": True, "prediction": res}
    except KeyError as e:
        raise HTTPException(status_code=404, detail=str(e))
    except (ValueError, FileNotFoundError) as e:
        raise HTTPException(status_code=400, detail=str(e))


@app.get("/experiments/{experiment_id}")
def get_experiment(experiment_id: str, x_ml_token: Optional[str] = Header(default=None)):
    _check_auth(x_ml_token)
    exp = get_persisted_experiment(experiment_id)
    if not exp:
        raise HTTPException(status_code=404, detail=f"Experiment {experiment_id} not found")
    return {"ok": True, "experiment": exp}


@app.post("/timemachine/simulate")
def timemachine_simulate(payload: dict, x_ml_token: Optional[str] = Header(default=None)):
    _check_auth(x_ml_token)
    from app.timemachine import TimeMachineRequest, run_time_machine_simulation
    req = TimeMachineRequest(**payload)
    return run_time_machine_simulation(req)
