import crypto from 'crypto';
import { CanonicalCandle, StrategyConfig } from './strategy.types';
import { computeIndicatorSnapshot } from '../analysis/quant-indicators.service';
import { detectMarketStructure } from '../analysis/market-structure.service';
import { analyzeLiquidity } from '../analysis/liquidity.service';
import { detectSmcZones } from '../analysis/smc-zones.service';
import { getRegisteredStrategy, getStrategyConfig } from './strategy-registry';

export interface BacktestRequest {
  strategyId: string;
  instrument: string;
  timeframe: string;
  candles: CanonicalCandle[];
  startingCapital?: number;
  riskPerTradePct?: number;
  maxOpenPositions?: number;
  feeBps?: number; // e.g. 5 = 0.05% per side
  slippageBps?: number; // e.g. 2 = 0.02%
  spreadPoints?: number;
  fundingBpsPerDay?: number;
  tickSize?: number;
  contractMultiplier?: number;
  partialExitPct?: number; // e.g. 0.5 at TP1
  parameterOverrides?: Record<string, number | boolean | string>;
}

export interface BacktestTrade {
  id: string;
  direction: 'LONG' | 'SHORT';
  entryTime: number;
  exitTime: number;
  entryPrice: number;
  exitPrice: number;
  quantity: number;
  stopLoss: number;
  takeProfits: number[];
  partialExitExecuted: boolean;
  grossPnl: number;
  fees: number;
  slippageCost: number;
  fundingCost: number;
  netPnl: number;
  rMultiple: number;
  exitReason: 'TP1' | 'TP2' | 'SL' | 'END_OF_DATA';
  holdingDurationMs: number;
}

export interface EquityPoint {
  timestamp: number;
  equity: number;
  drawdownPct: number;
}

export interface MonthlyPerformance {
  month: string;
  trades: number;
  netPnl: number;
  winRate: number;
}

export interface BacktestReport {
  strategyId: string;
  strategyName: string;
  instrument: string;
  timeframe: string;
  startingCapital: number;
  endingCapital: number;
  totalTrades: number;
  winningTrades: number;
  losingTrades: number;
  winRate: number;
  netProfitLoss: number;
  grossProfit: number;
  grossLoss: number;
  profitFactor: number;
  expectancy: number;
  avgRMultiple: number;
  maxDrawdownAbs: number;
  maxDrawdownPct: number;
  avgHoldingDurationMs: number;
  maxConsecutiveWins: number;
  maxConsecutiveLosses: number;
  sharpeRatio: number;
  sortinoRatio: number;
  longStats: { trades: number; winRate: number; netPnl: number };
  shortStats: { trades: number; winRate: number; netPnl: number };
  equityCurve: EquityPoint[];
  monthlyPerformance: MonthlyPerformance[];
  trades: BacktestTrade[];
  assumptionsAndLimitations: string[];
  generatedAt: number;
}

interface OpenPosition {
  id: string;
  direction: 'LONG' | 'SHORT';
  entryTime: number;
  entryPrice: number;
  quantity: number;
  remainingQty: number;
  initialRiskPerUnit: number;
  stopLoss: number;
  takeProfits: number[];
  partialExitExecuted: boolean;
  realizedGrossPnl: number;
  feesPaid: number;
  slippagePaid: number;
}

function roundToTick(price: number, tickSize: number): number {
  if (tickSize <= 0) return price;
  return Math.round(price / tickSize) * tickSize;
}

export function runBacktest(req: BacktestRequest): BacktestReport {
  const strategy = getRegisteredStrategy(req.strategyId);
  if (!strategy) {
    throw new Error(`Unknown strategy: ${req.strategyId}`);
  }

  const baseConfig = getStrategyConfig(req.strategyId)!;
  const config: StrategyConfig = {
    ...baseConfig,
    parameters: { ...baseConfig.parameters, ...(req.parameterOverrides ?? {}) },
    riskPerTradePct: req.riskPerTradePct ?? baseConfig.riskPerTradePct,
    maxOpenPositions: req.maxOpenPositions ?? baseConfig.maxOpenPositions
  };

  const startingCapital = req.startingCapital ?? 100_000;
  const feeRate = (req.feeBps ?? 5) / 10_000;
  const slipRate = (req.slippageBps ?? 2) / 10_000;
  const spread = req.spreadPoints ?? 0;
  const fundingRatePerDay = (req.fundingBpsPerDay ?? 0) / 10_000;
  const tickSize = req.tickSize ?? 0.01;
  const multiplier = req.contractMultiplier ?? 1;
  const partialPct = req.partialExitPct ?? 0.5;

  const candles = [...req.candles].sort((a, b) => a.timestamp - b.timestamp);
  let equity = startingCapital;
  let peakEquity = startingCapital;
  let maxDrawdownAbs = 0;
  let maxDrawdownPct = 0;

  const openPositions: OpenPosition[] = [];
  const closedTrades: BacktestTrade[] = [];
  const equityCurve: EquityPoint[] = [];

  const minLookback = Math.min(30, Math.max(20, Math.floor(candles.length / 4)));

  for (let i = 0; i < candles.length; i++) {
    const bar = candles[i];

    // 1. Process open positions on current bar (SL / TP1 / TP2)
    for (let pIdx = openPositions.length - 1; pIdx >= 0; pIdx--) {
      const pos = openPositions[pIdx];
      const isLong = pos.direction === 'LONG';
      const tp1 = pos.takeProfits[0];
      const tp2 = pos.takeProfits[1];

      let exitPrice: number | null = null;
      let exitReason: BacktestTrade['exitReason'] | null = null;

      // Conservative ordering: check SL first if both SL and TP are hit in same bar
      if (isLong ? bar.low <= pos.stopLoss : bar.high >= pos.stopLoss) {
        exitPrice = roundToTick(pos.stopLoss * (isLong ? 1 - slipRate : 1 + slipRate), tickSize);
        exitReason = 'SL';
      } else if (tp1 != null && !pos.partialExitExecuted && (isLong ? bar.high >= tp1 : bar.low <= tp1)) {
        if (tp2 != null && partialPct > 0 && partialPct < 1) {
          const closeQty = pos.remainingQty * partialPct;
          const partialFill = roundToTick(tp1 * (isLong ? 1 - slipRate : 1 + slipRate), tickSize);
          const partialGross = (isLong ? partialFill - pos.entryPrice : pos.entryPrice - partialFill) * closeQty * multiplier;
          const partialFee = partialFill * closeQty * multiplier * feeRate;
          pos.realizedGrossPnl += partialGross;
          pos.feesPaid += partialFee;
          pos.remainingQty -= closeQty;
          pos.partialExitExecuted = true;
          pos.stopLoss = pos.entryPrice; // Move SL to breakeven after TP1
        } else {
          exitPrice = roundToTick(tp1 * (isLong ? 1 - slipRate : 1 + slipRate), tickSize);
          exitReason = 'TP1';
        }
      } else if (tp2 != null && (isLong ? bar.high >= tp2 : bar.low <= tp2)) {
        exitPrice = roundToTick(tp2 * (isLong ? 1 - slipRate : 1 + slipRate), tickSize);
        exitReason = 'TP2';
      }

      if (exitPrice != null && exitReason != null) {
        const remGross = (isLong ? exitPrice - pos.entryPrice : pos.entryPrice - exitPrice) * pos.remainingQty * multiplier;
        const totalGross = pos.realizedGrossPnl + remGross;
        const exitFee = exitPrice * pos.remainingQty * multiplier * feeRate;
        const totalFees = pos.feesPaid + exitFee;
        const holdingMs = Math.max(0, bar.timestamp - pos.entryTime);
        const daysHeld = holdingMs / (24 * 3600 * 1000);
        const fundingCost = pos.entryPrice * pos.quantity * multiplier * fundingRatePerDay * daysHeld;
        const netPnl = totalGross - totalFees - fundingCost;
        const initialRiskTotal = pos.initialRiskPerUnit * pos.quantity * multiplier;
        const rMultiple = initialRiskTotal > 0 ? netPnl / initialRiskTotal : 0;

        equity += netPnl;
        closedTrades.push({
          id: pos.id,
          direction: pos.direction,
          entryTime: pos.entryTime,
          exitTime: bar.timestamp,
          entryPrice: pos.entryPrice,
          exitPrice,
          quantity: pos.quantity,
          stopLoss: pos.stopLoss,
          takeProfits: pos.takeProfits,
          partialExitExecuted: pos.partialExitExecuted,
          grossPnl: Number(totalGross.toFixed(2)),
          fees: Number(totalFees.toFixed(2)),
          slippageCost: Number(pos.slippagePaid.toFixed(2)),
          fundingCost: Number(fundingCost.toFixed(2)),
          netPnl: Number(netPnl.toFixed(2)),
          rMultiple: Number(rMultiple.toFixed(2)),
          exitReason,
          holdingDurationMs: holdingMs
        });
        openPositions.splice(pIdx, 1);
      }
    }

    // 2. Evaluate strategy on closed candles [0..i] (zero look-ahead)
    if (i >= minLookback && openPositions.length < config.maxOpenPositions && i < candles.length - 1) {
      const slice = candles.slice(0, i + 1);
      const indicators = computeIndicatorSnapshot(req.instrument, req.timeframe, slice);
      const structure = detectMarketStructure(req.instrument, req.timeframe, slice);
      const liquidity = analyzeLiquidity(req.instrument, req.timeframe, slice, structure.swings, tickSize, indicators.atr14 ?? undefined);
      const barNowMs = (slice[slice.length - 1]?.timestamp ?? Date.now()) + 86_400_000;
      const zones = detectSmcZones(req.instrument, req.timeframe, slice, barNowMs);

      const signal = strategy.evaluate({
        instrument: req.instrument,
        timeframe: req.timeframe,
        candles: slice,
        indicators,
        structure,
        liquidity,
        zones,
        config
      });

      if (signal.confirmationStatus === 'CONFIRMED' && signal.direction !== 'NEUTRAL') {
        const isLong = signal.direction === 'LONG';
        const nextBar = candles[i + 1];
        const rawEntry = nextBar.open + (isLong ? spread / 2 : -spread / 2);
        const fillPrice = roundToTick(rawEntry * (isLong ? 1 + slipRate : 1 - slipRate), tickSize);
        const riskPerUnit = Math.abs(fillPrice - signal.stopLoss);

        if (riskPerUnit > 0) {
          const riskCapital = equity * (config.riskPerTradePct / 100);
          const qty = Math.max(0.01, Number((riskCapital / (riskPerUnit * multiplier)).toFixed(4)));
          const entryFee = fillPrice * qty * multiplier * feeRate;
          const entrySlip = Math.abs(fillPrice - rawEntry) * qty * multiplier;

          openPositions.push({
            id: `tr_${crypto.randomUUID().slice(0, 10)}`,
            direction: signal.direction,
            entryTime: nextBar.timestamp,
            entryPrice: fillPrice,
            quantity: qty,
            remainingQty: qty,
            initialRiskPerUnit: riskPerUnit,
            stopLoss: signal.stopLoss,
            takeProfits: signal.takeProfits,
            partialExitExecuted: false,
            realizedGrossPnl: 0,
            feesPaid: entryFee,
            slippagePaid: entrySlip
          });
        }
      }
    }

    if (equity > peakEquity) peakEquity = equity;
    const ddAbs = peakEquity - equity;
    const ddPct = peakEquity > 0 ? (ddAbs / peakEquity) * 100 : 0;
    if (ddAbs > maxDrawdownAbs) maxDrawdownAbs = ddAbs;
    if (ddPct > maxDrawdownPct) maxDrawdownPct = ddPct;

    equityCurve.push({
      timestamp: bar.timestamp,
      equity: Number(equity.toFixed(2)),
      drawdownPct: Number(ddPct.toFixed(2))
    });
  }

  // Close any remaining open positions at last bar close
  const lastBar = candles[candles.length - 1];
  if (lastBar) {
    for (const pos of openPositions) {
      const isLong = pos.direction === 'LONG';
      const exitPrice = lastBar.close;
      const remGross = (isLong ? exitPrice - pos.entryPrice : pos.entryPrice - exitPrice) * pos.remainingQty * multiplier;
      const totalGross = pos.realizedGrossPnl + remGross;
      const exitFee = exitPrice * pos.remainingQty * multiplier * feeRate;
      const totalFees = pos.feesPaid + exitFee;
      const netPnl = totalGross - totalFees;
      const initialRiskTotal = pos.initialRiskPerUnit * pos.quantity * multiplier;
      equity += netPnl;
      closedTrades.push({
        id: pos.id,
        direction: pos.direction,
        entryTime: pos.entryTime,
        exitTime: lastBar.timestamp,
        entryPrice: pos.entryPrice,
        exitPrice,
        quantity: pos.quantity,
        stopLoss: pos.stopLoss,
        takeProfits: pos.takeProfits,
        partialExitExecuted: pos.partialExitExecuted,
        grossPnl: Number(totalGross.toFixed(2)),
        fees: Number(totalFees.toFixed(2)),
        slippageCost: Number(pos.slippagePaid.toFixed(2)),
        fundingCost: 0,
        netPnl: Number(netPnl.toFixed(2)),
        rMultiple: initialRiskTotal > 0 ? Number((netPnl / initialRiskTotal).toFixed(2)) : 0,
        exitReason: 'END_OF_DATA',
        holdingDurationMs: Math.max(0, lastBar.timestamp - pos.entryTime)
      });
    }
  }

  const wins = closedTrades.filter(t => t.netPnl > 0);
  const losses = closedTrades.filter(t => t.netPnl <= 0);
  const grossProfit = wins.reduce((s, t) => s + t.netPnl, 0);
  const grossLoss = Math.abs(losses.reduce((s, t) => s + t.netPnl, 0));
  const netProfitLoss = equity - startingCapital;
  const profitFactor = grossLoss > 0 ? grossProfit / grossLoss : grossProfit > 0 ? 99 : 0;
  const winRate = closedTrades.length > 0 ? (wins.length / closedTrades.length) * 100 : 0;
  const expectancy = closedTrades.length > 0 ? netProfitLoss / closedTrades.length : 0;
  const avgRMultiple = closedTrades.length > 0
    ? closedTrades.reduce((s, t) => s + t.rMultiple, 0) / closedTrades.length
    : 0;
  const avgHoldingDurationMs = closedTrades.length > 0
    ? closedTrades.reduce((s, t) => s + t.holdingDurationMs, 0) / closedTrades.length
    : 0;

  let maxConsecWins = 0;
  let maxConsecLosses = 0;
  let curW = 0;
  let curL = 0;
  for (const t of closedTrades) {
    if (t.netPnl > 0) {
      curW++;
      curL = 0;
      if (curW > maxConsecWins) maxConsecWins = curW;
    } else {
      curL++;
      curW = 0;
      if (curL > maxConsecLosses) maxConsecLosses = curL;
    }
  }

  const returns = closedTrades.map(t => t.netPnl / startingCapital);
  const meanRet = returns.length > 0 ? returns.reduce((a, b) => a + b, 0) / returns.length : 0;
  const stdDev = returns.length > 1
    ? Math.sqrt(returns.reduce((s, r) => s + (r - meanRet) ** 2, 0) / (returns.length - 1))
    : 0;
  const downReturns = returns.filter(r => r < 0);
  const downDev = downReturns.length > 1
    ? Math.sqrt(downReturns.reduce((s, r) => s + r ** 2, 0) / (downReturns.length - 1))
    : 0;
  const sharpeRatio = stdDev > 0 ? (meanRet / stdDev) * Math.sqrt(returns.length) : 0;
  const sortinoRatio = downDev > 0 ? (meanRet / downDev) * Math.sqrt(returns.length) : 0;

  const longTrades = closedTrades.filter(t => t.direction === 'LONG');
  const shortTrades = closedTrades.filter(t => t.direction === 'SHORT');

  const monthMap = new Map<string, BacktestTrade[]>();
  for (const t of closedTrades) {
    const m = new Date(t.exitTime).toISOString().slice(0, 7);
    const list = monthMap.get(m) ?? [];
    list.push(t);
    monthMap.set(m, list);
  }
  const monthlyPerformance: MonthlyPerformance[] = Array.from(monthMap.entries()).map(([month, list]) => {
    const w = list.filter(t => t.netPnl > 0).length;
    return {
      month,
      trades: list.length,
      netPnl: Number(list.reduce((s, t) => s + t.netPnl, 0).toFixed(2)),
      winRate: Number(((w / list.length) * 100).toFixed(1))
    };
  });

  return {
    strategyId: strategy.metadata.id,
    strategyName: strategy.metadata.name,
    instrument: req.instrument,
    timeframe: req.timeframe,
    startingCapital,
    endingCapital: Number(equity.toFixed(2)),
    totalTrades: closedTrades.length,
    winningTrades: wins.length,
    losingTrades: losses.length,
    winRate: Number(winRate.toFixed(2)),
    netProfitLoss: Number(netProfitLoss.toFixed(2)),
    grossProfit: Number(grossProfit.toFixed(2)),
    grossLoss: Number(grossLoss.toFixed(2)),
    profitFactor: Number(profitFactor.toFixed(2)),
    expectancy: Number(expectancy.toFixed(2)),
    avgRMultiple: Number(avgRMultiple.toFixed(2)),
    maxDrawdownAbs: Number(maxDrawdownAbs.toFixed(2)),
    maxDrawdownPct: Number(maxDrawdownPct.toFixed(2)),
    avgHoldingDurationMs: Math.round(avgHoldingDurationMs),
    maxConsecutiveWins: maxConsecWins,
    maxConsecutiveLosses: maxConsecLosses,
    sharpeRatio: Number(sharpeRatio.toFixed(2)),
    sortinoRatio: Number(sortinoRatio.toFixed(2)),
    longStats: {
      trades: longTrades.length,
      winRate: longTrades.length > 0 ? Number(((longTrades.filter(t => t.netPnl > 0).length / longTrades.length) * 100).toFixed(1)) : 0,
      netPnl: Number(longTrades.reduce((s, t) => s + t.netPnl, 0).toFixed(2))
    },
    shortStats: {
      trades: shortTrades.length,
      winRate: shortTrades.length > 0 ? Number(((shortTrades.filter(t => t.netPnl > 0).length / shortTrades.length) * 100).toFixed(1)) : 0,
      netPnl: Number(shortTrades.reduce((s, t) => s + t.netPnl, 0).toFixed(2))
    },
    equityCurve,
    monthlyPerformance,
    trades: closedTrades,
    assumptionsAndLimitations: [
      'Signals are evaluated strictly on closed bar i and executed at bar i+1 open with configured spread and slippage.',
      'If both Stop-Loss and Take-Profit are touched within the same bar, Stop-Loss is assumed to trigger first (conservative).',
      'Sharpe and Sortino ratios are computed per-trade without risk-free rate deduction; past performance does not guarantee future results.'
    ],
    generatedAt: Date.now()
  };
}
