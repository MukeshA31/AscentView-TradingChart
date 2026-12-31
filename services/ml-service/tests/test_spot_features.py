from fastapi.testclient import TestClient
from app.main import app


def test_spot_feature_alignment():
    client = TestClient(app)
    row = dict(version="spot-flow-v1", symbol="BINANCE:BTCUSDT", venue="BINANCE",
               provider="binance", quality="EXCHANGE_TRADE_DATA", timeframe="1m",
               asOf=100, computedAt=101, cvdPartial=True,
               features=dict(candle_delta=10, trade_count=5, classified_volume_ratio=1,
                             cumulative_delta=50, spread=None))
    url = "/ascent-ai/flow-features?prediction_ms=101"
    result = client.post(url, json=[row, dict(row, timeframe="5m")])
    assert result.status_code == 200
    minute = result.json()["intervals"]["1m"]
    assert minute["missing"] == ["cumulative_delta", "spread"]
    assert minute["features"]["candle_delta"] == 10
    for bad in [dict(row, computedAt=102), dict(row, asOf=101),
                dict(row, quality="CANDLE_VOLUME_ESTIMATE"),
                dict(row, features={"classified_volume_ratio": 0.9})]:
        assert client.post(url, json=[bad]).status_code == 422
    assert client.post(url, json=[row, row]).status_code == 422
    assert client.post(url, json=[row, dict(row, symbol="BINANCE:ETHUSDT")]).status_code == 422
