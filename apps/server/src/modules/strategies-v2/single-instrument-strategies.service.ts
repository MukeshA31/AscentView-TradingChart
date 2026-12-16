import crypto from 'crypto';
import { ICandle } from '../market/market.service';
import {
  calcAdx,
  calcAtrSeries,
  calcBollinger,
  calcEma,
  calcRsiSeries,
  calcSma
} from '../analysis/quant-indicators.service';
import { detectMarketStructure } from '../analysis/market-structure.service';
import { analyzeLiquidity } from '../analysis/liquidity.service';
import { detectSmcZones } from '../analysis/smc-zones.service';
import { evaluateBreakoutStrategy } from '../breakout/breakout-strategies';
import { BreakoutStrategyId } from '../breakout/breakout.types';
import { InstrumentOrderFlowSnapshot, OrderFlowTimeframe } from '../orderflow/orderflow.types';
import { evaluateStrategyDataReadiness } from './data-capability.service';
import { getStrategyFamilyContract } from './strategy-catalog-v2.service';
import { computeReconciledMetrics } from './shared-accounting.service';
import {
  AccountingTradeRecord,
  CustomStrategyDefinition,
  RuleConditionGroup,
  RuleConditionLeaf,
  RuleOperandType,
  StrategyFamilyId,
  UnifiedBacktestReport
} from './strategy-v2.types';

export interface SingleBacktestInput {
  strategyId: StrategyFamilyId | 'CUSTOM_RULE_BUILDER';
  instrument: string;
  timeframe: string;
  candles: ICandle[];
  startingCapital?: number;
  riskPerTradePct?: number;
  feeBps?: number;
  slippageBps?: number;
  spreadPoints?: number;
  tickSize?: number;
  parameters?: Record<string, number | boolean | string>;
  customRule?: CustomStrategyDefinition;
  useSyntheticFixture?: boolean;
  datasetSource?: string;
}

function calcAtr(candles: ICandle[], period = 14): number | null {
  const s = calcAtrSeries(candles, period);
  return s.length ? s[s.length - 1] : null;
}

function calcRsi(closes: number[], period = 14): number | null {
  const s = calcRsiSeries(closes, period);
  return s.length ? s[s.length - 1] : null;
}

function calcSessionVwap(candles: ICandle[]): number | null {
  if (candles.length === 0) return null;
  let pv = 0;
  let vol = 0;
  for (const c of candles.slice(-50)) {
    const tp = (c.high + c.low + c.close) / 3;
    const v = Math.max(c.volume, 1);
    pv += tp * v;
    vol += v;
  }
  return vol > 0 ? pv / vol : null;
}

function roundTick(price: number, tickSize: number): number {
  if (tickSize <= 0) return Number(price.toFixed(4));
  return Number((Math.round(price / tickSize) * tickSize).toFixed(4));
}

function checksumCandles(candles: ICandle[]): string {
  const sample = candles.slice(-20).map(c => `${c.timestamp}:${c.close}`).join('|');
  return crypto.createHash('sha256').update(`${candles.length}:${sample}`).digest('hex').slice(0, 16);
}

function getOperandValue(
  op: RuleOperandType,
  candles: ICandle[],
  idx: number,
  numericVal?: number
): number | null {
  if (op === 'NUMBER') return Number(numericVal ?? 0);
  const sub = candles.slice(0, idx + 1);
  const bar = sub[sub.length - 1];
  const closes = sub.map(c => c.close);
  switch (op) {
    case 'CLOSE': return bar.close;
    case 'OPEN': return bar.open;
    case 'HIGH': return bar.high;
    case 'LOW': return bar.low;
    case 'VOLUME': return bar.volume;
    case 'EMA_9': return calcEma(closes, 9);
    case 'EMA_20': return calcEma(closes, 20);
    case 'EMA_50': return calcEma(closes, 50);
    case 'EMA_200': return calcEma(closes, 200);
    case 'SMA_20': return calcSma(closes, 20);
    case 'SMA_50': return calcSma(closes, 50);
    case 'SMA_200': return calcSma(closes, 200);
    case 'RSI_2': return calcRsi(closes, 2);
    case 'RSI_14': return calcRsi(closes, 14);
    case 'ADX_14': return calcAdx(sub, 14);
    case 'ATR_14': return calcAtr(sub, 14);
    case 'VWAP': return calcSessionVwap(sub);
    case 'BB_UPPER': return calcBollinger(closes, 20, 2)?.upper ?? null;
    case 'BB_LOWER': return calcBollinger(closes, 20, 2)?.lower ?? null;
    default: return null;
  }
}

export function evaluateRuleGroup(
  group: RuleConditionGroup | undefined,
  candles: ICandle[],
  idx: number
): boolean {
  if (!group || group.items.length === 0) return false;
  const evalNode = (node: RuleConditionLeaf | RuleConditionGroup): boolean => {
    if (node.kind === 'GROUP') return evaluateRuleGroup(node, candles, idx);
    const lCur = getOperandValue(node.left, candles, idx);
    const rCur = getOperandValue(node.right, candles, idx, node.rightValue);
    if (lCur === null || rCur === null) return false;

    if (node.operator === '>') return lCur > rCur;
    if (node.operator === '<') return lCur < rCur;
    if (node.operator === '>=') return lCur >= rCur;
    if (node.operator === '<=') return lCur <= rCur;

    if (idx < 1) return false;
    const lPrev = getOperandValue(node.left, candles, idx - 1);
    const rPrev = getOperandValue(node.right, candles, idx - 1, node.rightValue);
    if (lPrev === null || rPrev === null) return false;
    if (node.operator === 'CROSSES_ABOVE') return lPrev <= rPrev && lCur > rCur;
    if (node.operator === 'CROSSES_BELOW') return lPrev >= rPrev && lCur < rCur;
    return false;
  };
  return group.logic === 'AND' ? group.items.every(evalNode) : group.items.some(evalNode);
}

function buildMinimalFlowSnap(instrument: string, sub: ICandle[]): InstrumentOrderFlowSnapshot {
  const bar = sub[sub.length - 1];
  const prev = sub[sub.length - 2] ?? bar;
  const ch = prev.close > 0 ? ((bar.close - prev.close) / prev.close) * 100 : 0;
  const vwap = calcSessionVwap(sub);
  return {
    instrumentId: instrument,
    symbol: instrument,
    displayName: instrument,
    exchange: 'RESEARCH',
    assetClass: 'indian',
    instrumentType: 'stock',
    sector: 'Other',
    lastPrice: bar.close,
    previousClose: prev.close,
    open: bar.open,
    high: bar.high,
    low: bar.low,
    absChange: bar.close - prev.close,
    sessionChangePct: ch,
    timeframeChangePct: ch,
    volume: bar.volume,
    vwap,
    distanceFromVwapPct: vwap && vwap > 0 ? ((bar.close - vwap) / vwap) * 100 : null,
    poc: bar.close,
    buyPct: null,
    sellPct: null,
    volumeDelta: null,
    cvd: null,
    cvdSlope: 'N/A',
    bookImbalancePct: null,
    side: bar.close >= bar.open ? 'BULL' : 'BEAR',
    movementDirection: bar.close >= bar.open ? 'UP' : 'DOWN',
    agreeCount: 1,
    maxChecks: 1,
    strengthScore: 50,
    setupScore: 50,
    scoreBreakdown: { flowPts: 10, momentumPts: 10, obPts: 0 },
    topOrderBlock: null,
    orderBlocks: [],
    support1: null,
    support2: null,
    resistance1: null,
    resistance2: null,
    invalidationLevel: null,
    riskRewardRatio: null,
    supportingConditions: [],
    conflictingConditions: [],
    trajectory: [],
    dataQuality: {
      provider: 'RESEARCH',
      marketStatus: 'OPEN',
      isLive: false,
      isEstimatedOrderFlow: true,
      depthAvailable: false,
      openInterestAvailable: false,
      missingMetrics: ['Order Book Depth', 'Observed Aggressor'],
      lastUpdateTimestamp: bar.timestamp
    }
  };
}

export function runSingleInstrumentBacktest(input: SingleBacktestInput): UnifiedBacktestReport {
  const candles = [...input.candles].sort((a, b) => a.timestamp - b.timestamp);
  const startingCapital = input.startingCapital ?? 100_000;
  const riskPct = input.riskPerTradePct ?? 1.0;
  const feeRate = (input.feeBps ?? 5) / 10_000;
  const slipRate = (input.slippageBps ?? 2) / 10_000;
  const spread = input.spreadPoints ?? 0;
  const tickSize = input.tickSize ?? 0.01;
  const params = input.parameters ?? {};

  const contract =
    input.strategyId === 'CUSTOM_RULE_BUILDER'
      ? undefined
      : getStrategyFamilyContract(input.strategyId);

  const readiness = evaluateStrategyDataReadiness(
    contract ?? {
      id: 'CUSTOM_RULE_BUILDER',
      supportedAssetClasses: ['indian', 'crypto', 'forex'],
      requiredCapabilities: ['historicalOhlcv'],
      optionalCapabilities: []
    },
    input.instrument,
    {
      useSyntheticFixture: input.useSyntheticFixture,
      candleCount: candles.length,
      minCandles: 30
    }
  );

  const warnings: string[] = [...readiness.disclosures];
  const assumptions: string[] = [
    'Signals are evaluated strictly on closed bar i with zero future candle leakage.',
    'Orders execute at bar i+1 Open with configured spread, slippage, and commission.',
    'Conservative intrabar ordering: Stop-Loss is checked before Take-Profit if both levels fall inside the same bar.'
  ];

  const longSmaPeriod = Number(params.longSmaPeriod ?? 200);
  const rsi2StopPct = Number(params.stopLossPct ?? 4.0);
  if (input.strategyId === 'RSI2_MEAN_REVERSION' && rsi2StopPct === 0) {
    warnings.push('No-hard-stop RSI(2) research variant active: carries uncapped overnight/gap downside risk.');
  }
  if (input.strategyId === 'TIGHT_TARGET_SCALPING') {
    assumptions.push('OHLC bars do not capture sub-bar bid/ask tick sequencing; spread and slippage sensitivity should be tested.');
  }

  let cashEquity = startingCapital;
  let peakMtm = startingCapital;
  let maxMtmDdAbs = 0;
  let maxMtmDdPct = 0;
  let peakExposure = 0;

  const trades: AccountingTradeRecord[] = [];
  const equityCurve: Array<{ timestamp: number; equity: number; drawdownPct: number; exposure: number }> = [];

  interface OpenPos {
    direction: 'LONG' | 'SHORT';
    entryTime: number;
    entryBarIdx: number;
    entryPrice: number;
    quantity: number;
    stopLoss: number;
    takeProfit: number;
    entryFee: number;
    entrySlip: number;
    explanation: string;
    initialRiskPerUnit: number;
  }

  let pos: OpenPos | null = null;
  let sessionDay = '';
  let tradesToday = 0;
  let dailyLossToday = 0;
  let consecLosses = 0;
  let cooldownBars = 0;

  const warmUp =
    input.strategyId === 'RSI2_MEAN_REVERSION'
      ? Math.min(candles.length - 5, Math.max(20, longSmaPeriod))
      : input.strategyId === 'TREND_PULLBACK'
      ? Math.min(candles.length - 5, Math.max(30, Number(params.longEma ?? 200)))
      : 35;

  for (let i = Math.max(25, warmUp); i < candles.length - 1; i++) {
    const bar = candles[i];
    const nextBar = candles[i + 1];
    const dayKey = new Date(bar.timestamp).toISOString().slice(0, 10);
    if (dayKey !== sessionDay) {
      sessionDay = dayKey;
      tradesToday = 0;
      dailyLossToday = 0;
    }
    if (cooldownBars > 0) cooldownBars -= 1;

    const sub = candles.slice(0, i + 1);
    const closes = sub.map(c => c.close);

    // 1. Manage open position on current bar
    if (pos) {
      const isLong = pos.direction === 'LONG';
      const barsHeld = i - pos.entryBarIdx;
      let exitPx: number | null = null;
      let exitReason = '';

      // Protective Stop first (conservative intrabar order)
      if (pos.stopLoss > 0 && (isLong ? bar.low <= pos.stopLoss : bar.high >= pos.stopLoss)) {
        exitPx = roundTick(pos.stopLoss * (isLong ? 1 - slipRate : 1 + slipRate) - (isLong ? spread / 2 : -spread / 2), tickSize);
        exitReason = 'STOP_LOSS';
      } else if (pos.takeProfit > 0 && (isLong ? bar.high >= pos.takeProfit : bar.low <= pos.takeProfit)) {
        exitPx = roundTick(pos.takeProfit * (isLong ? 1 - slipRate : 1 + slipRate) - (isLong ? spread / 2 : -spread / 2), tickSize);
        exitReason = 'TAKE_PROFIT';
      }

      // Strategy-specific signal exits at nextBar.open
      if (exitPx === null) {
        if (input.strategyId === 'RSI2_MEAN_REVERSION') {
          const rsiVal = calcRsi(closes, Number(params.rsiPeriod ?? 2));
          const smaExit = calcSma(closes, Number(params.exitSmaPeriod ?? 5));
          const useSmaExit = params.useSmaExit !== false;
          const exitRsi = Number(params.exitRsi ?? 70);
          const maxHold = Number(params.maxHoldBars ?? 5);
          if ((rsiVal !== null && rsiVal >= exitRsi) || (useSmaExit && smaExit !== null && bar.close > smaExit) || barsHeld >= maxHold) {
            exitPx = roundTick(nextBar.open * (1 - slipRate), tickSize);
            exitReason = barsHeld >= maxHold ? 'MAX_HOLD_SESSION' : 'MEAN_REVERSION_EXIT';
          }
        } else if (input.strategyId === 'TIGHT_TARGET_SCALPING' && barsHeld >= Number(params.maxHoldBars ?? 6)) {
          exitPx = roundTick(nextBar.open * (isLong ? 1 - slipRate : 1 + slipRate), tickSize);
          exitReason = 'SCALP_TIME_EXIT';
        } else if (input.strategyId === 'VWAP_BOLLINGER_REVERSION') {
          const adx = calcAdx(sub, 14);
          if ((adx !== null && adx > Number(params.maxAdx ?? 22) + 8) || barsHeld >= 20) {
            exitPx = roundTick(nextBar.open * (isLong ? 1 - slipRate : 1 + slipRate), tickSize);
            exitReason = adx && adx > Number(params.maxAdx ?? 22) + 8 ? 'REGIME_TREND_EXIT' : 'SESSION_TIME_EXIT';
          }
        } else if (input.strategyId === 'CUSTOM_RULE_BUILDER' && input.customRule?.exitRuleGroup) {
          if (evaluateRuleGroup(input.customRule.exitRuleGroup, candles, i)) {
            exitPx = roundTick(nextBar.open * (isLong ? 1 - slipRate : 1 + slipRate), tickSize);
            exitReason = 'CUSTOM_RULE_EXIT';
          }
        }
      }

      if (exitPx !== null) {
        const gross = (isLong ? exitPx - pos.entryPrice : pos.entryPrice - exitPx) * pos.quantity;
        const exitFee = exitPx * pos.quantity * feeRate;
        const exitSlip = Math.abs(exitPx - pos.entryPrice) * 0 + pos.quantity * exitPx * slipRate * 0.25;
        const fees = pos.entryFee + exitFee;
        const slipCost = pos.entrySlip + exitSlip;
        const net = gross - fees;
        const initRiskTotal = Math.max(pos.initialRiskPerUnit * pos.quantity, 1);
        const rMult = net / initRiskTotal;

        cashEquity += net;
        if (net < 0) {
          dailyLossToday += Math.abs(net);
          consecLosses += 1;
          if (input.strategyId === 'TIGHT_TARGET_SCALPING' && consecLosses >= Number(params.cooldownLosses ?? 2)) {
            cooldownBars = 3;
            consecLosses = 0;
          }
        } else {
          consecLosses = 0;
        }

        trades.push({
          id: `tr_${trades.length + 1}`,
          symbol: input.instrument,
          direction: pos.direction,
          entryTime: pos.entryTime,
          exitTime: nextBar.timestamp,
          entryPrice: pos.entryPrice,
          exitPrice: exitPx,
          quantity: pos.quantity,
          stopLoss: pos.stopLoss,
          takeProfit: pos.takeProfit,
          grossPnl: Number(gross.toFixed(2)),
          fees: Number(fees.toFixed(2)),
          slippageCost: Number(slipCost.toFixed(2)),
          fundingOrBorrowCost: 0,
          netPnl: Number(net.toFixed(2)),
          rMultiple: Number(rMult.toFixed(2)),
          exitReason,
          holdingDurationMs: Math.max(0, nextBar.timestamp - pos.entryTime),
          signalExplanation: pos.explanation
        });
        pos = null;
      }
    }

    // Track mark-to-market equity
    const unrealized = pos
      ? (pos.direction === 'LONG' ? bar.close - pos.entryPrice : pos.entryPrice - bar.close) * pos.quantity
      : 0;
    const mtmEquity = cashEquity + unrealized;
    const exposure = pos ? pos.quantity * bar.close : 0;
    if (exposure > peakExposure) peakExposure = exposure;
    if (mtmEquity > peakMtm) peakMtm = mtmEquity;
    const ddAbs = peakMtm - mtmEquity;
    const ddPct = peakMtm > 0 ? (ddAbs / peakMtm) * 100 : 0;
    if (ddAbs > maxMtmDdAbs) maxMtmDdAbs = ddAbs;
    if (ddPct > maxMtmDdPct) maxMtmDdPct = ddPct;
    equityCurve.push({
      timestamp: bar.timestamp,
      equity: Number(mtmEquity.toFixed(2)),
      drawdownPct: Number(ddPct.toFixed(4)),
      exposure: Number(exposure.toFixed(2))
    });

    // 2. Entry evaluation on closed bar i -> execute at nextBar.open
    if (pos) continue;

    let entryDir: 'LONG' | 'SHORT' | null = null;
    let stopLoss = 0;
    let takeProfit = 0;
    let explanation = '';

    const atr = calcAtr(sub, 14) ?? Math.max(bar.close * 0.006, tickSize * 5);

    if (input.strategyId === 'RSI2_MEAN_REVERSION') {
      const trendSma = calcSma(closes, Math.min(longSmaPeriod, closes.length));
      const rsiVal = calcRsi(closes, Number(params.rsiPeriod ?? 2));
      const entryRsi = Number(params.entryRsi ?? 10);
      if (trendSma !== null && rsiVal !== null && bar.close > trendSma && rsiVal < entryRsi) {
        entryDir = 'LONG';
        const stopPct = Number(params.stopLossPct ?? 4.0);
        stopLoss = stopPct > 0 ? roundTick(nextBar.open * (1 - stopPct / 100), tickSize) : 0;
        takeProfit = 0;
        explanation = `Close (${bar.close}) > SMA(${longSmaPeriod}) (${trendSma.toFixed(2)}) & RSI(${params.rsiPeriod ?? 2})=${rsiVal.toFixed(1)} < ${entryRsi}`;
      }
    } else if (input.strategyId === 'TIGHT_TARGET_SCALPING') {
      const maxTrades = Number(params.maxTradesPerSession ?? 8);
      const maxDailyLossAmt = (startingCapital * Number(params.maxDailyLossPct ?? 2.0)) / 100;
      const ema20 = calcEma(closes, Number(params.emaPeriod ?? 20));
      const prev = sub[sub.length - 2];
      if (ema20 !== null && prev && cooldownBars === 0 && tradesToday < maxTrades && dailyLossToday < maxDailyLossAmt) {
        const stopDist = atr * Number(params.stopAtrMult ?? 1.0);
        const targetDist = stopDist * Number(params.targetR ?? 0.3);
        if (bar.close > ema20 && prev.close < prev.open && bar.close > bar.open) {
          entryDir = 'LONG';
          stopLoss = roundTick(nextBar.open - stopDist, tickSize);
          takeProfit = roundTick(nextBar.open + targetDist, tickSize);
          explanation = `Scalp LONG pullback above EMA(${params.emaPeriod ?? 20})=${ema20.toFixed(2)}, Target 0.3R`;
        } else if (bar.close < ema20 && prev.close > prev.open && bar.close < bar.open) {
          entryDir = 'SHORT';
          stopLoss = roundTick(nextBar.open + stopDist, tickSize);
          takeProfit = roundTick(nextBar.open - targetDist, tickSize);
          explanation = `Scalp SHORT pullback below EMA(${params.emaPeriod ?? 20})=${ema20.toFixed(2)}, Target 0.3R`;
        }
      }
    } else if (input.strategyId === 'VWAP_BOLLINGER_REVERSION') {
      const adx = calcAdx(sub, 14);
      const bb = calcBollinger(closes, Number(params.bbPeriod ?? 20), Number(params.bbStd ?? 2.0));
      const rsi14 = calcRsi(closes, Number(params.rsiPeriod ?? 14));
      const vwap = calcSessionVwap(sub);
      const prev = sub[sub.length - 2];
      const maxAdx = Number(params.maxAdx ?? 22);
      if (adx !== null && bb && prev && adx <= maxAdx) {
        const stopDist = atr * Number(params.stopAtrMult ?? 1.5);
        const targetRef = params.targetMode === 'VWAP' && vwap ? vwap : bb.middle;
        if (prev.low <= bb.lower && bar.close > bb.lower && (rsi14 === null || rsi14 <= 42)) {
          entryDir = 'LONG';
          stopLoss = roundTick(nextBar.open - stopDist, tickSize);
          takeProfit = roundTick(Math.max(nextBar.open + atr * 0.5, targetRef), tickSize);
          explanation = `Range Reversion LONG: ADX=${adx.toFixed(1)}<=${maxAdx}, snapback inside lower BB`;
        } else if (prev.high >= bb.upper && bar.close < bb.upper && (rsi14 === null || rsi14 >= 58)) {
          entryDir = 'SHORT';
          stopLoss = roundTick(nextBar.open + stopDist, tickSize);
          takeProfit = roundTick(Math.min(nextBar.open - atr * 0.5, targetRef), tickSize);
          explanation = `Range Reversion SHORT: ADX=${adx.toFixed(1)}<=${maxAdx}, snapback inside upper BB`;
        }
      }
    } else if (input.strategyId === 'TREND_PULLBACK') {
      const fEma = calcEma(closes, Number(params.fastEma ?? 20));
      const sEma = calcEma(closes, Number(params.slowEma ?? 50));
      const lEma = calcEma(closes, Math.min(Number(params.longEma ?? 200), closes.length));
      const adx = calcAdx(sub, 14);
      const minAdx = Number(params.minAdx ?? 22);
      const prev = sub[sub.length - 2];
      if (fEma && sEma && lEma && adx !== null && prev && adx >= minAdx) {
        const stopDist = atr * Number(params.stopAtrMult ?? 1.5);
        const targetR = Number(params.targetR ?? 2.0);
        if (fEma > sEma && bar.close > lEma && prev.low <= fEma && bar.close > bar.open) {
          entryDir = 'LONG';
          stopLoss = roundTick(nextBar.open - stopDist, tickSize);
          takeProfit = roundTick(nextBar.open + stopDist * targetR, tickSize);
          explanation = `Trend Pullback LONG: EMA20>EMA50, Close>EMA200, ADX=${adx.toFixed(1)}`;
        } else if (fEma < sEma && bar.close < lEma && prev.high >= fEma && bar.close < bar.open) {
          entryDir = 'SHORT';
          stopLoss = roundTick(nextBar.open + stopDist, tickSize);
          takeProfit = roundTick(nextBar.open - stopDist * targetR, tickSize);
          explanation = `Trend Pullback SHORT: EMA20<EMA50, Close<EMA200, ADX=${adx.toFixed(1)}`;
        }
      }
    } else if (input.strategyId === 'LIQUIDITY_SWEEP_OB_REVERSAL') {
      // Zero future leakage: all structure/liquidity/zones run strictly on `sub` (bars <= i)
      const structure = detectMarketStructure(input.instrument, input.timeframe, sub);
      const liq = analyzeLiquidity(input.instrument, input.timeframe, sub, structure.swings, 0.01, bar.timestamp);
      const zones = detectSmcZones(input.instrument, input.timeframe, sub, atr);
      const minRr = Number(params.minRewardRisk ?? 1.8);
      const buf = atr * Number(params.stopBufferAtr ?? 0.3);
      const sweptLow = liq.sweeps.find(s => s.swept && (s.type === 'SSL' || s.type === 'EQL') && bar.close >= s.price);
      const sweptHigh = liq.sweeps.find(s => s.swept && (s.type === 'BSL' || s.type === 'EQH') && bar.close <= s.price);

      if (sweptLow && zones.orderBlocks.some(ob => ob.direction === 'BULLISH' && !ob.invalidated && ob.mitigationStatus !== 'MITIGATED')) {
        entryDir = 'LONG';
        stopLoss = roundTick(bar.low - buf, tickSize);
        const risk = Math.max(nextBar.open - stopLoss, atr * 0.5);
        takeProfit = roundTick(nextBar.open + risk * minRr, tickSize);
        explanation = `Bullish SSL Liquidity Sweep reclaim + active Bullish OB (confirmed strictly on closed bar ${i})`;
      } else if (sweptHigh && zones.orderBlocks.some(ob => ob.direction === 'BEARISH' && !ob.invalidated && ob.mitigationStatus !== 'MITIGATED')) {
        entryDir = 'SHORT';
        stopLoss = roundTick(bar.high + buf, tickSize);
        const risk = Math.max(stopLoss - nextBar.open, atr * 0.5);
        takeProfit = roundTick(nextBar.open - risk * minRr, tickSize);
        explanation = `Bearish BSL Liquidity Sweep rejection + active Bearish OB (confirmed strictly on closed bar ${i})`;
      }
    } else if (input.strategyId === 'BREAKOUT_TREND_FOLLOWING') {
      const variant = (params.variant as BreakoutStrategyId) || 'N_DAY_BREAKOUT';
      const instSnap = buildMinimalFlowSnap(input.instrument, sub);
      const avgVol = sub.slice(-20, -1).reduce((s, c) => s + c.volume, 0) / Math.max(1, sub.slice(-20, -1).length);
      const rvol = avgVol > 0 && bar.volume > 0 ? Number((bar.volume / avgVol).toFixed(2)) : null;
      const evalRes = evaluateBreakoutStrategy(variant, sub, instSnap, rvol);
      if (evalRes.matched) {
        entryDir = evalRes.direction === 'BULLISH' ? 'LONG' : 'SHORT';
        stopLoss = roundTick(evalRes.stopLoss, tickSize);
        const risk = Math.max(Math.abs(nextBar.open - stopLoss), atr * 0.5);
        const targetR = Number(params.targetR ?? 3.0);
        takeProfit = roundTick(entryDir === 'LONG' ? nextBar.open + risk * targetR : nextBar.open - risk * targetR, tickSize);
        explanation = `Breakout (${variant}) ${entryDir} confirmed at level ${evalRes.breakoutLevel}`;
      }
    } else if (input.strategyId === 'CUSTOM_RULE_BUILDER' && input.customRule) {
      if (evaluateRuleGroup(input.customRule.entryRuleGroup, candles, i)) {
        entryDir = input.customRule.direction === 'SHORT' ? 'SHORT' : 'LONG';
        const slPct = Number(input.customRule.stopLossPct ?? 1.5) / 100;
        const tpPct = Number(input.customRule.takeProfitPct ?? 3.0) / 100;
        stopLoss = roundTick(entryDir === 'LONG' ? nextBar.open * (1 - slPct) : nextBar.open * (1 + slPct), tickSize);
        takeProfit = roundTick(entryDir === 'LONG' ? nextBar.open * (1 + tpPct) : nextBar.open * (1 - tpPct), tickSize);
        explanation = `Custom Rule (${input.customRule.name}) matched on bar ${i}`;
      }
    }

    if (entryDir !== null) {
      const isLong = entryDir === 'LONG';
      const fillPx = roundTick(nextBar.open * (isLong ? 1 + slipRate : 1 - slipRate) + (isLong ? spread / 2 : -spread / 2), tickSize);
      const riskPerUnit = stopLoss > 0 ? Math.max(Math.abs(fillPx - stopLoss), fillPx * 0.002) : fillPx * 0.04;
      const riskBudget = (cashEquity * riskPct) / 100;
      const qty = Math.max(1, Math.min(Math.floor((cashEquity * 0.95) / Math.max(fillPx, 0.01)), Math.floor(riskBudget / riskPerUnit)));
      const entryFee = fillPx * qty * feeRate;
      const entrySlip = Math.abs(fillPx - nextBar.open) * qty;

      pos = {
        direction: entryDir,
        entryTime: nextBar.timestamp,
        entryBarIdx: i + 1,
        entryPrice: fillPx,
        quantity: qty,
        stopLoss,
        takeProfit,
        entryFee,
        entrySlip,
        explanation,
        initialRiskPerUnit: riskPerUnit
      };
      tradesToday += 1;
    }
  }

  // Close open position at final bar close
  if (pos && candles.length > 0) {
    const last = candles[candles.length - 1];
    const isLong = pos.direction === 'LONG';
    const exitPx = roundTick(last.close, tickSize);
    const gross = (isLong ? exitPx - pos.entryPrice : pos.entryPrice - exitPx) * pos.quantity;
    const fees = pos.entryFee + exitPx * pos.quantity * feeRate;
    const net = gross - fees;
    cashEquity += net;
    trades.push({
      id: `tr_${trades.length + 1}`,
      symbol: input.instrument,
      direction: pos.direction,
      entryTime: pos.entryTime,
      exitTime: last.timestamp,
      entryPrice: pos.entryPrice,
      exitPrice: exitPx,
      quantity: pos.quantity,
      stopLoss: pos.stopLoss,
      takeProfit: pos.takeProfit,
      grossPnl: Number(gross.toFixed(2)),
      fees: Number(fees.toFixed(2)),
      slippageCost: Number(pos.entrySlip.toFixed(2)),
      fundingOrBorrowCost: 0,
      netPnl: Number(net.toFixed(2)),
      rMultiple: Number((net / Math.max(pos.initialRiskPerUnit * pos.quantity, 1)).toFixed(2)),
      exitReason: 'END_OF_DATASET',
      holdingDurationMs: Math.max(0, last.timestamp - pos.entryTime),
      signalExplanation: pos.explanation
    });
  }

  const metrics = computeReconciledMetrics(trades, startingCapital, equityCurve);

  let scalpingDiagnostics: UnifiedBacktestReport['scalpingDiagnostics'];
  if (input.strategyId === 'TIGHT_TARGET_SCALPING') {
    const targetR = Number(params.targetR ?? 0.3);
    const winsNeeded = targetR > 0 ? Number((1 / targetR).toFixed(2)) : 0;
    const beWinRate = Number(((1 / (1 + targetR)) * 100).toFixed(2));
    scalpingDiagnostics = {
      winsRequiredToRecoverOneLoss: winsNeeded,
      breakEvenWinRatePct: beWinRate,
      ticksPerTarget: Math.round((candles[candles.length - 1]?.close ?? 100) * 0.002 / Math.max(tickSize, 0.0001))
    };
  }

  return {
    runId: `run_${crypto.randomUUID().slice(0, 12)}`,
    engineVersion: '2.0.0',
    strategyId: input.strategyId,
    strategyName: contract?.name ?? input.customRule?.name ?? input.strategyId,
    strategyVersion: contract?.version ?? `custom-v${input.customRule?.version ?? 1}`,
    executionModel: input.strategyId === 'CUSTOM_RULE_BUILDER' ? 'CUSTOM_RULE_BUILDER' : 'SINGLE_INSTRUMENT',
    researchStatus: trades.length >= 3 ? 'IN_SAMPLE_ONLY' : 'INSUFFICIENT_EVIDENCE',
    dataReadiness: readiness,
    isSyntheticFixture: Boolean(input.useSyntheticFixture),
    instrument: input.instrument,
    timeframe: input.timeframe,
    datasetSource: input.datasetSource ?? readiness.providerId,
    datasetChecksum: checksumCandles(candles),
    ...metrics,
    maxMtmDrawdownAbs: Number(maxMtmDdAbs.toFixed(2)),
    maxMtmDrawdownPct: Number(maxMtmDdPct.toFixed(4)),
    peakExposure: Number(peakExposure.toFixed(2)),
    peakMarginUsage: Number(peakExposure.toFixed(2)),
    openPositionsAtEnd: 0,
    equityCurve,
    trades,
    candles,
    assumptions,
    warnings,
    scalpingDiagnostics,
    completedAt: Date.now()
  };
}
