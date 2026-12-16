import { ICandle } from '../market/market.service';
import { getExchangeDayKey, getExchangeTimezone } from '../analysis/quant-indicators.service';
import { InstrumentOrderFlowSnapshot } from '../orderflow/orderflow.types';
import { BreakoutStrategyId, EntryTimerState, EvaluatedCondition } from './breakout.types';

export interface StrategyEvalResult {
  matched: boolean;
  direction: 'BULLISH' | 'BEARISH';
  breakoutLevel: number;
  entryState: EntryTimerState;
  stopLoss: number;
  stopMethod: string;
  target1: number;
  target2: number;
  target3: number;
  targetMethod: string;
  structurePts: number;
  volatilityPts: number;
  retestPts: number;
  conditions: EvaluatedCondition[];
  rejectionReasons: string[];
}

export function calcAtr(candles: ICandle[], period = 14): number {
  if (candles.length < 2) return candles.length === 1 ? Math.max(candles[0].high - candles[0].low, 1e-8) : 0;
  const start = Math.max(1, candles.length - period);
  let sum = 0;
  let count = 0;
  for (let i = start; i < candles.length; i++) {
    const c = candles[i];
    const prev = candles[i - 1];
    const tr = Math.max(
      c.high - c.low,
      Math.abs(c.high - prev.close),
      Math.abs(c.low - prev.close)
    );
    sum += Math.max(tr, 1e-8);
    count++;
  }
  return count > 0 ? sum / count : 0;
}

export function getSessionOpenAnchorSlice(prior: ICandle[], symbol: string, win: number): ICandle[] {
  if (prior.length <= win) return prior;
  const tz = getExchangeTimezone(symbol);
  const lastDay = getExchangeDayKey(prior[prior.length - 1].timestamp, tz);
  const todayBars = prior.filter(c => getExchangeDayKey(c.timestamp, tz) === lastDay);
  if (todayBars.length >= win) return todayBars.slice(0, win);
  if (todayBars.length > 0) return todayBars;
  return prior.slice(0, Math.min(win, prior.length));
}

export function evaluateBreakoutStrategy(
  strategyId: BreakoutStrategyId,
  closed: ICandle[],
  inst: InstrumentOrderFlowSnapshot,
  rvol: number | null
): StrategyEvalResult {
  const last = closed[closed.length - 1];
  const prior = closed.slice(0, -1);
  const atr = calcAtr(prior, 14) || Math.max(inst.lastPrice * 0.005, 0.01);
  const ts = last.timestamp;
  const price = inst.lastPrice;

  const rvolCond: EvaluatedCondition = rvol === null
    ? { name: 'Relative Volume (RVOL)', status: 'UNAVAILABLE', actualValue: 'N/A', threshold: '>= 1.2x', timestamp: ts }
    : { name: 'Relative Volume (RVOL)', status: rvol >= 1.2 ? 'PASSED' : 'FAILED', actualValue: `${rvol}x`, threshold: '>= 1.2x', timestamp: ts };

  // 1. Opening Range Breakouts (5m / 15m / 30m / 60m)
  if (strategyId === 'ORB_5M' || strategyId === 'ORB_15M' || strategyId === 'ORB_30M' || strategyId === 'ORB_60M') {
    const win = strategyId === 'ORB_5M' ? 3 : strategyId === 'ORB_15M' ? 6 : strategyId === 'ORB_30M' ? 9 : 12;
    const orSlice = getSessionOpenAnchorSlice(prior, inst.symbol, win);
    const orHigh = Math.max(...orSlice.map(c => c.high));
    const orLow = Math.min(...orSlice.map(c => c.low));
    const orMid = (orHigh + orLow) / 2;
    const orWidth = Math.max(orHigh - orLow, atr);

    const bullBreak = last.close > orHigh;
    const bearBreak = last.close < orLow;
    const dir: 'BULLISH' | 'BEARISH' = bullBreak ? 'BULLISH' : bearBreak ? 'BEARISH' : (price >= orMid ? 'BULLISH' : 'BEARISH');
    const level = dir === 'BULLISH' ? orHigh : orLow;
    const distPct = Math.abs(price - level) / Math.max(price, 1e-8) * 100;

    const entryState: EntryTimerState = (bullBreak || bearBreak)
      ? (rvol === null || rvol >= 1.2 ? 'BREAKOUT_CONFIRMED' : 'WAITING_FOR_CONFIRMATION')
      : distPct <= 0.4 ? 'APPROACHING_LEVEL' : 'SCANNING';

    const stopLoss = Number((dir === 'BULLISH' ? Math.min(orMid, price - 1.1 * atr) : Math.max(orMid, price + 1.1 * atr)).toFixed(4));
    const target1 = Number((dir === 'BULLISH' ? level + orWidth : level - orWidth).toFixed(4));
    const target2 = Number((dir === 'BULLISH' ? level + orWidth * 1.618 : level - orWidth * 1.618).toFixed(4));
    const target3 = Number((dir === 'BULLISH' ? level + orWidth * 2.5 : level - orWidth * 2.5).toFixed(4));

    return {
      matched: bullBreak || bearBreak || distPct <= 0.4,
      direction: dir,
      breakoutLevel: Number(level.toFixed(4)),
      entryState,
      stopLoss,
      stopMethod: 'Opening Range Midpoint / 1.1x ATR',
      target1,
      target2,
      target3,
      targetMethod: 'Measured Opening Range Projection (1.0x / 1.618x)',
      structurePts: bullBreak || bearBreak ? 18 : 10,
      volatilityPts: orWidth > atr * 0.6 ? 8 : 5,
      retestPts: 4,
      conditions: [
        { name: `${strategyId} Close Beyond Range`, status: bullBreak || bearBreak ? 'PASSED' : 'PENDING', actualValue: `${last.close}`, threshold: dir === 'BULLISH' ? `> ${orHigh.toFixed(2)}` : `< ${orLow.toFixed(2)}`, timestamp: ts },
        rvolCond
      ],
      rejectionReasons: !(bullBreak || bearBreak || distPct <= 0.4) ? ['Price remains inside opening range'] : []
    };
  }

  // 2. Previous Day High/Low & N-Day Breakout
  if (strategyId === 'PREV_DAY_HL' || strategyId === 'N_DAY_BREAKOUT') {
    const lookback = strategyId === 'N_DAY_BREAKOUT' ? Math.min(20, prior.length) : Math.min(12, prior.length);
    const slice = prior.slice(-lookback);
    const highLevel = strategyId === 'N_DAY_BREAKOUT' ? Math.max(...slice.map(c => c.close)) : Math.max(...slice.map(c => c.high));
    const lowLevel = strategyId === 'N_DAY_BREAKOUT' ? Math.min(...slice.map(c => c.close)) : Math.min(...slice.map(c => c.low));
    const bull = last.close > highLevel;
    const bear = last.close < lowLevel;
    const dir: 'BULLISH' | 'BEARISH' = bull ? 'BULLISH' : bear ? 'BEARISH' : (price >= (highLevel + lowLevel) / 2 ? 'BULLISH' : 'BEARISH');
    const level = dir === 'BULLISH' ? highLevel : lowLevel;
    const distPct = Math.abs(price - level) / Math.max(price, 1e-8) * 100;
    const entryState: EntryTimerState = (bull || bear) ? 'BREAKOUT_CONFIRMED' : distPct <= 0.4 ? 'APPROACHING_LEVEL' : 'SCANNING';

    const stopLoss = Number((dir === 'BULLISH' ? level - 1.2 * atr : level + 1.2 * atr).toFixed(4));
    const span = Math.max(highLevel - lowLevel, atr * 2);
    const target1 = Number((dir === 'BULLISH' ? level + span * 0.618 : level - span * 0.618).toFixed(4));
    const target2 = Number((dir === 'BULLISH' ? level + span : level - span).toFixed(4));
    const target3 = Number((dir === 'BULLISH' ? level + span * 1.5 : level - span * 1.5).toFixed(4));

    return {
      matched: bull || bear || distPct <= 0.4,
      direction: dir,
      breakoutLevel: Number(level.toFixed(4)),
      entryState,
      stopLoss,
      stopMethod: 'Broken Level -/+ 1.2x ATR',
      target1,
      target2,
      target3,
      targetMethod: 'Lookback Range Projection (0.618x / 1.0x)',
      structurePts: bull || bear ? 18 : 9,
      volatilityPts: 7,
      retestPts: 4,
      conditions: [
        { name: `${strategyId} Level Break`, status: bull || bear ? 'PASSED' : 'FAILED', actualValue: `${last.close}`, threshold: dir === 'BULLISH' ? `> ${highLevel.toFixed(2)}` : `< ${lowLevel.toFixed(2)}`, timestamp: ts },
        rvolCond
      ],
      rejectionReasons: !(bull || bear || distPct <= 0.4) ? ['No close beyond lookback extreme'] : []
    };
  }

  // 3. Bull / Bear Flag
  if (strategyId === 'BULL_BEAR_FLAG') {
    const pole = prior.slice(-14, -5);
    const flag = prior.slice(-5);
    const poleMove = pole.length > 1 ? (pole[pole.length - 1].close - pole[0].open) / Math.max(pole[0].open, 1e-8) * 100 : 0;
    const flagHigh = Math.max(...flag.map(c => c.high));
    const flagLow = Math.min(...flag.map(c => c.low));
    const flagRange = Math.max(flagHigh - flagLow, atr * 0.5);
    const isBullPole = poleMove >= 0.4;
    const isBearPole = poleMove <= -0.4;
    const bullTrigger = isBullPole && last.close > flagHigh;
    const bearTrigger = isBearPole && last.close < flagLow;
    const dir: 'BULLISH' | 'BEARISH' = isBearPole && !isBullPole ? 'BEARISH' : 'BULLISH';
    const level = dir === 'BULLISH' ? flagHigh : flagLow;
    const poleAbs = Math.max(Math.abs(pole[pole.length - 1]?.close - pole[0]?.open) || atr * 2, atr * 1.5);

    const stopLoss = Number((dir === 'BULLISH' ? flagLow - 0.3 * atr : flagHigh + 0.3 * atr).toFixed(4));
    const target1 = Number((dir === 'BULLISH' ? level + poleAbs * 0.75 : level - poleAbs * 0.75).toFixed(4));
    const target2 = Number((dir === 'BULLISH' ? level + poleAbs : level - poleAbs).toFixed(4));
    const target3 = Number((dir === 'BULLISH' ? level + poleAbs * 1.272 : level - poleAbs * 1.272).toFixed(4));

    const entryState: EntryTimerState = (bullTrigger || bearTrigger)
      ? 'BREAKOUT_CONFIRMED'
      : (isBullPole || isBearPole) ? 'FORMING' : 'REJECTED';

    return {
      matched: bullTrigger || bearTrigger || isBullPole || isBearPole,
      direction: dir,
      breakoutLevel: Number(level.toFixed(4)),
      entryState,
      stopLoss,
      stopMethod: 'Flag Opposite Boundary +/- 0.3x ATR',
      target1,
      target2,
      target3,
      targetMethod: 'Measured Flagpole Extension (0.75x / 1.0x)',
      structurePts: (bullTrigger || bearTrigger) ? 19 : (isBullPole || isBearPole) ? 13 : 5,
      volatilityPts: flagRange < atr * 1.5 ? 9 : 4,
      retestPts: 5,
      conditions: [
        { name: 'Impulse Flagpole (>= 0.4%)', status: isBullPole || isBearPole ? 'PASSED' : 'FAILED', actualValue: `${poleMove.toFixed(2)}%`, threshold: '>= |0.40%|', timestamp: ts },
        { name: 'Flag Breakout Close', status: bullTrigger || bearTrigger ? 'PASSED' : 'PENDING', actualValue: `${last.close}`, threshold: dir === 'BULLISH' ? `> ${flagHigh.toFixed(2)}` : `< ${flagLow.toFixed(2)}`, timestamp: ts },
        rvolCond
      ],
      rejectionReasons: !(isBullPole || isBearPole) ? ['No qualifying impulse flagpole (>= 0.4%)'] : []
    };
  }

  // 4. Volatility Compression / Consolidation Range
  if (strategyId === 'VOLATILITY_COMPRESSION' || strategyId === 'CONSOLIDATION_RANGE') {
    const recent = prior.slice(-8);
    const boxHigh = Math.max(...recent.map(c => c.high));
    const boxLow = Math.min(...recent.map(c => c.low));
    const recentAtr = calcAtr(recent, 8);
    const compressed = recentAtr < atr * 0.9;
    const bull = last.close > boxHigh;
    const bear = last.close < boxLow;
    const dir: 'BULLISH' | 'BEARISH' = bull ? 'BULLISH' : bear ? 'BEARISH' : (price >= (boxHigh + boxLow) / 2 ? 'BULLISH' : 'BEARISH');
    const level = dir === 'BULLISH' ? boxHigh : boxLow;
    const boxH = Math.max(boxHigh - boxLow, atr);

    const stopLoss = Number((dir === 'BULLISH' ? boxLow : boxHigh).toFixed(4));
    const target1 = Number((dir === 'BULLISH' ? level + boxH * 1.5 : level - boxH * 1.5).toFixed(4));
    const target2 = Number((dir === 'BULLISH' ? level + boxH * 2.5 : level - boxH * 2.5).toFixed(4));
    const target3 = Number((dir === 'BULLISH' ? level + boxH * 3.5 : level - boxH * 3.5).toFixed(4));

    return {
      matched: compressed && (bull || bear),
      direction: dir,
      breakoutLevel: Number(level.toFixed(4)),
      entryState: (bull || bear) ? 'BREAKOUT_CONFIRMED' : compressed ? 'FORMING' : 'SCANNING',
      stopLoss,
      stopMethod: 'Compression Box Opposite Edge',
      target1,
      target2,
      target3,
      targetMethod: 'Compression Box Expansion (1.5x / 2.5x)',
      structurePts: (bull || bear) ? 17 : 10,
      volatilityPts: compressed ? 10 : 3,
      retestPts: 4,
      conditions: [
        { name: 'ATR Contraction (< 0.9x baseline)', status: compressed ? 'PASSED' : 'FAILED', actualValue: `${recentAtr.toFixed(2)}`, threshold: `< ${(atr * 0.9).toFixed(2)}`, timestamp: ts },
        { name: 'Range Expansion Close', status: bull || bear ? 'PASSED' : 'PENDING', actualValue: `${last.close}`, threshold: dir === 'BULLISH' ? `> ${boxHigh.toFixed(2)}` : `< ${boxLow.toFixed(2)}`, timestamp: ts }
      ],
      rejectionReasons: !compressed ? ['Volatility not compressed'] : []
    };
  }

  // 5. Order Block Breakout & Retest
  if (strategyId === 'ORDER_BLOCK_RETEST') {
    const ob = inst.topOrderBlock;
    if (!ob) {
      const fallbackDir: 'BULLISH' | 'BEARISH' = inst.sessionChangePct >= 0 ? 'BULLISH' : 'BEARISH';
      const sign = fallbackDir === 'BULLISH' ? 1 : -1;
      return {
        matched: false,
        direction: fallbackDir,
        breakoutLevel: price,
        entryState: 'REJECTED',
        stopLoss: Number((price - sign * atr).toFixed(4)),
        stopMethod: '1.0x ATR Fallback',
        target1: Number((price + sign * atr * 1.5).toFixed(4)),
        target2: Number((price + sign * atr * 2.5).toFixed(4)),
        target3: Number((price + sign * atr * 3.5).toFixed(4)),
        targetMethod: 'ATR Extension',
        structurePts: 4,
        volatilityPts: 4,
        retestPts: 0,
        conditions: [{ name: 'Active Unmitigated OB within 1.5%', status: 'FAILED', actualValue: 'None', threshold: '<= 1.5%', timestamp: ts }],
        rejectionReasons: ['No unmitigated order block within 1.5%']
      };
    }
    const dir = ob.direction;
    const swingTarget = dir === 'BULLISH' ? Math.max(...prior.slice(-14).map(c => c.high), price + atr * 1.5) : Math.min(...prior.slice(-14).map(c => c.low), price - atr * 1.5);
    const risk = Math.max(Math.abs(price - ob.invalidationLevel), atr * 0.5);
    return {
      matched: true,
      direction: dir,
      breakoutLevel: ob.midPrice,
      entryState: ob.status === 'IN_ZONE' ? 'RETEST_CONFIRMED' : 'WAITING_FOR_RETEST',
      stopLoss: ob.invalidationLevel,
      stopMethod: 'OB Far Edge -/+ 0.5x ATR',
      target1: Number(swingTarget.toFixed(4)),
      target2: Number((price + (dir === 'BULLISH' ? 1 : -1) * risk * 2.5).toFixed(4)),
      target3: Number((price + (dir === 'BULLISH' ? 1 : -1) * risk * 3.5).toFixed(4)),
      targetMethod: 'Prior Swing Liquidity / OB Extension',
      structurePts: 17,
      volatilityPts: 7,
      retestPts: ob.status === 'IN_ZONE' ? 10 : 6,
      conditions: [
        { name: 'Active OB Zone', status: 'PASSED', actualValue: `[${ob.zoneLow}–${ob.zoneHigh}]`, threshold: '<= 1.5% distance', timestamp: ts },
        { name: 'Retest Acceptance', status: ob.status === 'IN_ZONE' ? 'PASSED' : 'PENDING', actualValue: ob.status, threshold: 'IN_ZONE', timestamp: ts }
      ],
      rejectionReasons: []
    };
  }

  // 6. VWAP Reclaim / Breakdown & Failed Breakout Reversal
  const vwap = inst.vwap ?? price;
  const prevBar = prior[prior.length - 1] ?? last;
  if (strategyId === 'FAILED_BREAKOUT_REVERSAL') {
    const lookback = prior.slice(-10);
    const priorHigh = lookback.length ? Math.max(...lookback.map(c => c.high)) : last.high;
    const priorLow = lookback.length ? Math.min(...lookback.map(c => c.low)) : last.low;
    const bearFailed = last.high > priorHigh && last.close < priorHigh;
    const bullFailed = last.low < priorLow && last.close > priorLow;
    const matched = bearFailed || bullFailed;
    const dir: 'BULLISH' | 'BEARISH' = bearFailed ? 'BEARISH' : bullFailed ? 'BULLISH' : (price >= vwap ? 'BULLISH' : 'BEARISH');
    const level = dir === 'BEARISH' ? priorHigh : priorLow;
    const stopLoss = Number((dir === 'BULLISH' ? Math.min(last.low, level) - 0.5 * atr : Math.max(last.high, level) + 0.5 * atr).toFixed(4));
    const risk = Math.max(Math.abs(price - stopLoss), atr * 0.5);
    return {
      matched,
      direction: dir,
      breakoutLevel: Number(level.toFixed(4)),
      entryState: matched ? 'BREAKOUT_CONFIRMED' : 'SCANNING',
      stopLoss,
      stopMethod: 'Swept Wick Extreme +/- 0.5x ATR',
      target1: Number((price + (dir === 'BULLISH' ? 1 : -1) * risk * 1.6).toFixed(4)),
      target2: Number((price + (dir === 'BULLISH' ? 1 : -1) * risk * 2.4).toFixed(4)),
      target3: Number((price + (dir === 'BULLISH' ? 1 : -1) * risk * 3.2).toFixed(4)),
      targetMethod: 'Failed Breakout Reversal Extension',
      structurePts: matched ? 17 : 6,
      volatilityPts: matched ? 8 : 3,
      retestPts: matched ? 6 : 0,
      conditions: [
        { name: 'Sweep & Close Back Inside Level', status: matched ? 'PASSED' : 'FAILED', actualValue: `${last.close}`, threshold: dir === 'BEARISH' ? `High > ${priorHigh.toFixed(2)} & Close < ${priorHigh.toFixed(2)}` : `Low < ${priorLow.toFixed(2)} & Close > ${priorLow.toFixed(2)}`, timestamp: ts },
        rvolCond
      ],
      rejectionReasons: matched ? [] : ['No failed breakout sweep-and-reclaim candle detected']
    };
  }

  // VWAP_RECLAIM
  const bullReclaim = prevBar.close <= vwap && last.close > vwap;
  const bearBreakdown = prevBar.close >= vwap && last.close < vwap;
  const nearVwap = Math.abs(last.close - vwap) <= atr * 0.35;
  const matched = bullReclaim || bearBreakdown || nearVwap;
  const dir: 'BULLISH' | 'BEARISH' = bearBreakdown ? 'BEARISH' : bullReclaim ? 'BULLISH' : (price >= vwap ? 'BULLISH' : 'BEARISH');
  const stopLoss = Number((dir === 'BULLISH' ? vwap - atr : vwap + atr).toFixed(4));
  const swingTarget = dir === 'BULLISH'
    ? Math.max(...prior.slice(-12).map(c => c.high), price + atr * 1.5)
    : Math.min(...prior.slice(-12).map(c => c.low), price - atr * 1.5);

  return {
    matched,
    direction: dir,
    breakoutLevel: Number(vwap.toFixed(4)),
    entryState: (bullReclaim || bearBreakdown) ? 'BREAKOUT_CONFIRMED' : nearVwap ? 'APPROACHING_LEVEL' : 'SCANNING',
    stopLoss,
    stopMethod: 'VWAP -/+ 1.0x ATR',
    target1: Number(swingTarget.toFixed(4)),
    target2: Number((price + (dir === 'BULLISH' ? 1 : -1) * atr * 2.4).toFixed(4)),
    target3: Number((price + (dir === 'BULLISH' ? 1 : -1) * atr * 3.2).toFixed(4)),
    targetMethod: 'Session Swing High/Low',
    structurePts: (bullReclaim || bearBreakdown) ? 16 : nearVwap ? 11 : 5,
    volatilityPts: matched ? 7 : 3,
    retestPts: (bullReclaim || bearBreakdown) ? 6 : 2,
    conditions: [
      { name: 'VWAP Reclaim / Breakdown', status: (bullReclaim || bearBreakdown) ? 'PASSED' : nearVwap ? 'PENDING' : 'FAILED', actualValue: `${last.close}`, threshold: `${vwap.toFixed(2)}`, timestamp: ts },
      rvolCond
    ],
    rejectionReasons: matched ? [] : ['Price not reclaiming or near VWAP']
  };
}
