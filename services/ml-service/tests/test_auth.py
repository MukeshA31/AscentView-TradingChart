from fastapi.testclient import TestClient
from app.main import app


def test_ml_service_auth_guards_ascent_ai_and_timemachine(monkeypatch):
    monkeypatch.setenv("ML_SERVICE_TOKEN", "secret-ml-token")
    client = TestClient(app)

    # Without token -> 401
    r1 = client.get("/ascent-ai/health")
    assert r1.status_code == 401

    r2 = client.post("/ascent-ai/features", json={"candles": []})
    assert r2.status_code == 401

    r3 = client.post(
        "/timemachine/simulate",
        json={
            "symbol": "NSE:RELIANCE",
            "direction": "BULLISH",
            "entry_price": 100.0,
            "stop_loss": 98.0,
            "target_price": 104.0,
            "candles": [{"c": 100.0 + i * 0.1} for i in range(25)],
        },
    )
    assert r3.status_code == 401

    # Wrong token -> 401
    r4 = client.get("/ascent-ai/health", headers={"x-ml-token": "wrong"})
    assert r4.status_code == 401

    # Valid token -> 200
    r5 = client.get("/ascent-ai/health", headers={"x-ml-token": "secret-ml-token"})
    assert r5.status_code == 200
    assert r5.json()["ok"] is True

    r6 = client.post(
        "/timemachine/simulate",
        headers={"x-ml-token": "secret-ml-token"},
        json={
            "symbol": "NSE:RELIANCE",
            "direction": "BULLISH",
            "entry_price": 100.0,
            "stop_loss": 98.0,
            "target_price": 104.0,
            "candles": [{"c": 100.0 + (i % 5) * 0.4} for i in range(25)],
            "simulations": 200,
        },
    )
    assert r6.status_code == 200
    assert r6.json()["ok"] is True
