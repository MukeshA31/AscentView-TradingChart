import math
import random
from typing import List, Optional
from pydantic import BaseModel


class TimeMachineRequest(BaseModel):
    symbol: str
    direction: str = "BULLISH"
    entry_price: float
    stop_loss: float
    target_price: float
    candles: List[dict] = []
    simulations: int = 10000
    seed: int = 42
    cost_pct: float = 0.05


def run_time_machine_simulation(req: TimeMachineRequest) -> dict:
    rng = random.Random(req.seed)
    sims = max(100, min(req.simulations, 20000))

    returns: List[float] = []
    for i in range(1, len(req.candles)):
        prev_c = float(req.candles[i - 1].get("c", req.entry_price) or req.entry_price)
        curr_c = float(req.candles[i].get("c", prev_c) or prev_c)
        if prev_c > 0:
            returns.append((curr_c - prev_c) / prev_c)

    if len(returns) < 15:
        return {
            "ok": False,
            "status": "UNAVAILABLE",
            "symbol": req.symbol,
            "reason": f"Insufficient historical returns ({len(returns)} < 15) for Monte Carlo simulation",
        }

    risk_pct = abs(req.entry_price - req.stop_loss) / max(req.entry_price, 1e-8)
    reward_pct = abs(req.target_price - req.entry_price) / max(req.entry_price, 1e-8)
    cost_r = (req.cost_pct / 100.0) / max(risk_pct, 1e-6)
    sign = 1.0 if req.direction.upper() == "BULLISH" else -1.0

    target_first = 0
    stop_first = 0
    neither = 0
    r_outcomes: List[float] = []
    sample_paths: List[List[float]] = []

    for s_idx in range(sims):
        cum = 0.0
        hit = False
        path = [0.0]
        for step in range(24):
            r = rng.choice(returns) * sign
            cum += r
            if s_idx < 12:
                path.append(round(cum / max(risk_pct, 1e-6), 3))
            if cum <= -risk_pct:
                stop_first += 1
                r_outcomes.append(-1.0 - cost_r)
                hit = True
                break
            if cum >= reward_pct:
                target_first += 1
                r_outcomes.append((reward_pct / max(risk_pct, 1e-6)) - cost_r)
                hit = True
                break
        if not hit:
            neither += 1
            r_outcomes.append((cum / max(risk_pct, 1e-6)) - cost_r)
        if s_idx < 12:
            sample_paths.append(path)

    r_outcomes.sort()
    mean_r = sum(r_outcomes) / len(r_outcomes)
    median_r = r_outcomes[len(r_outcomes) // 2]
    pos_pct = (sum(1 for x in r_outcomes if x > 0) / len(r_outcomes)) * 100.0

    return {
        "ok": True,
        "symbol": req.symbol,
        "simulations": sims,
        "seed": req.seed,
        "historicalSampleSize": len(req.candles),
        "targetFirstPct": round((target_first / sims) * 100.0, 2),
        "stopFirstPct": round((stop_first / sims) * 100.0, 2),
        "neitherHitPct": round((neither / sims) * 100.0, 2),
        "positiveNetPct": round(pos_pct, 2),
        "meanR": round(mean_r, 3),
        "medianR": round(median_r, 3),
        "netExpectancyR": round(mean_r, 3),
        "percentiles": {
            "p10": round(r_outcomes[int(0.10 * sims)], 3),
            "p25": round(r_outcomes[int(0.25 * sims)], 3),
            "p50": round(median_r, 3),
            "p75": round(r_outcomes[int(0.75 * sims)], 3),
            "p90": round(r_outcomes[int(0.90 * sims)], 3),
        },
        "samplePaths": sample_paths,
        "assumptions": {
            "costPct": req.cost_pct,
            "ambiguousIntrabar": "Conservative stop-first",
            "disclaimer": "Simulated historical bootstrap; not guaranteed future odds."
        }
    }
