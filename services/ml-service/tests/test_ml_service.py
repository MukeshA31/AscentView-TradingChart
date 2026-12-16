import math
import os
import tempfile
from fastapi.testclient import TestClient

# Isolate artifact storage in temp dir before importing app
TEMP_DIR = tempfile.mkdtemp(prefix="ml_test_")
os.environ["MODEL_STORAGE_DIR"] = TEMP_DIR

from app.main import app  # noqa: E402

client = TestClient(app)


def make_candles(n: int = 120):
    base = 1_700_000_000_000
    candles = []
    price = 2000.0
    for i in range(n):
        open_p = price
        close_p = round(open_p + math.sin(i * 0.45) * 4.0 + 0.1, 2)
        candles.append({
            "timestamp": base + i * 900_000,
            "open": open_p,
            "high": max(open_p, close_p) + 1.5,
            "low": min(open_p, close_p) - 1.5,
            "close": close_p,
            "volume": 1000.0 + i,
        })
        price = close_p
    return candles


def test_health_endpoint():
    r = client.get("/health")
    assert r.status_code == 200
    assert r.json()["ok"] is True


def test_features_and_insufficient_input():
    bad = client.post("/features", json={"candles": make_candles(5)})
    assert bad.status_code == 422

    ok = client.post("/features", json={"candles": make_candles(40)})
    assert ok.status_code == 200
    assert len(ok.json()["rows"]) > 0


def test_train_serialize_load_predict_and_version_mismatch():
    candles = make_candles(120)
    tr = client.post("/train", json={"instrument": "XAUUSD", "timeframe": "15m", "horizon_bars": 4, "candles": candles})
    assert tr.status_code == 200
    model = tr.json()["model"]
    assert os.path.exists(model["artifact_path"])

    models = client.get("/models")
    assert models.status_code == 200
    assert any(m["model_id"] == model["model_id"] for m in models.json()["models"])

    exp = client.get(f"/experiments/{model['experiment_id']}")
    assert exp.status_code == 200

    pred = client.post("/predict", json={"model_id": model["model_id"], "model_version": model["version"], "candles": candles[:50]})
    assert pred.status_code == 200
    assert pred.json()["prediction"]["prediction_output"] in ("UP", "DOWN", "SIDEWAYS")

    mismatch = client.post("/predict", json={"model_id": model["model_id"], "model_version": "v_wrong", "candles": candles[:50]})
    assert mismatch.status_code == 400
