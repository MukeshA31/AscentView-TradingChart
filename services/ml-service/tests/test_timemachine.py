from app.timemachine import TimeMachineRequest, run_time_machine_simulation


def test_timemachine_reproducibility():
    candles = [{"c": 100.0 + (i % 5) * 0.4} for i in range(30)]
    req = TimeMachineRequest(
        symbol="NSE:RELIANCE",
        direction="BULLISH",
        entry_price=101.0,
        stop_loss=99.5,
        target_price=103.5,
        candles=candles,
        simulations=500,
        seed=42,
        cost_pct=0.05,
    )
    res1 = run_time_machine_simulation(req)
    res2 = run_time_machine_simulation(req)

    assert res1["ok"] is True
    assert res1["simulations"] == 500
    assert res1["targetFirstPct"] == res2["targetFirstPct"]
    assert res1["stopFirstPct"] == res2["stopFirstPct"]
    assert res1["netExpectancyR"] == res2["netExpectancyR"]
    assert abs((res1["targetFirstPct"] + res1["stopFirstPct"] + res1["neitherHitPct"]) - 100.0) < 0.2
