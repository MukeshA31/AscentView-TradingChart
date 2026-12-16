import { AccountingTradeRecord } from './strategy-v2.types';

export interface ReconciledMetrics {
  startingCapital: number;
  endingCapital: number;
  netProfit: number;
  totalReturnPct: number;
  grossProfit: number;
  grossLoss: number;
  totalTrades: number;
  winningTrades: number;
  losingTrades: number;
  winRatePct: number;
  profitFactor: number;
  expectancy: number;
  avgWinningTrade: number;
  avgLosingTrade: number;
  avgRMultiple: number;
  maxClosedDrawdownAbs: number;
  maxClosedDrawdownPct: number;
  recoveryDurationBars: number;
  maxConsecutiveLosses: number;
  sharpeRatio: number;
  sortinoRatio: number;
  calmarRatio: number;
  totalTransactionCosts: number;
  longStats: { trades: number; winRatePct: number; netPnl: number };
  shortStats: { trades: number; winRatePct: number; netPnl: number };
  monthlyReturns: Array<{ month: string; trades: number; netPnl: number; winRatePct: number }>;
}

function round6(n: number): number {
  return Math.round(n * 1_000_000) / 1_000_000;
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

export function computeReconciledMetrics(
  trades: AccountingTradeRecord[],
  startingCapital: number,
  equityCurve?: Array<{ timestamp: number; equity: number; drawdownPct: number }>
): ReconciledMetrics {
  const wins = trades.filter(t => t.netPnl > 0);
  const losses = trades.filter(t => t.netPnl < 0);
  const grossProfit = wins.reduce((s, t) => s + t.netPnl, 0);
  const grossLoss = losses.reduce((s, t) => s + Math.abs(t.netPnl), 0);
  const netProfit = trades.reduce((s, t) => s + t.netPnl, 0);
  const endingCapital = startingCapital + netProfit;
  const totalReturnPct = startingCapital > 0 ? (netProfit / startingCapital) * 100 : 0;

  const totalTrades = trades.length;
  const winRatePct = totalTrades > 0 ? (wins.length / totalTrades) * 100 : 0;
  const profitFactor = grossLoss > 0 ? grossProfit / grossLoss : grossProfit > 0 ? 99 : 0;
  const expectancy = totalTrades > 0 ? netProfit / totalTrades : 0;
  const avgWinningTrade = wins.length > 0 ? grossProfit / wins.length : 0;
  const avgLosingTrade = losses.length > 0 ? grossLoss / losses.length : 0;
  const avgRMultiple = totalTrades > 0 ? trades.reduce((s, t) => s + t.rMultiple, 0) / totalTrades : 0;
  const totalTransactionCosts = trades.reduce((s, t) => s + t.fees + t.slippageCost + t.fundingOrBorrowCost, 0);

  // Closed-trade equity curve for exact closed-trade drawdown reconciliation
  let eq = startingCapital;
  let peak = startingCapital;
  let maxClosedDrawdownAbs = 0;
  let maxClosedDrawdownPct = 0;
  let maxConsecutiveLosses = 0;
  let curLossStreak = 0;

  for (const t of trades) {
    eq += t.netPnl;
    if (eq > peak) peak = eq;
    const ddAbs = peak - eq;
    const ddPct = peak > 0 ? (ddAbs / peak) * 100 : 0;
    if (ddAbs > maxClosedDrawdownAbs) maxClosedDrawdownAbs = ddAbs;
    if (ddPct > maxClosedDrawdownPct) maxClosedDrawdownPct = ddPct;

    if (t.netPnl < 0) {
      curLossStreak += 1;
      if (curLossStreak > maxConsecutiveLosses) maxConsecutiveLosses = curLossStreak;
    } else if (t.netPnl > 0) {
      curLossStreak = 0;
    }
  }

  // Longest drawdown recovery duration in bars
  let recoveryDurationBars = 0;
  if (equityCurve && equityCurve.length > 0) {
    let curRec = 0;
    for (const p of equityCurve) {
      if (p.drawdownPct > 0) {
        curRec += 1;
        if (curRec > recoveryDurationBars) recoveryDurationBars = curRec;
      } else {
        curRec = 0;
      }
    }
  }

  // Sharpe / Sortino / Calmar on per-trade returns
  const returns = trades.map(t => (startingCapital > 0 ? t.netPnl / startingCapital : 0));
  const meanRet = returns.length > 0 ? returns.reduce((a, b) => a + b, 0) / returns.length : 0;
  const stdDev =
    returns.length > 1
      ? Math.sqrt(returns.reduce((s, r) => s + (r - meanRet) ** 2, 0) / (returns.length - 1))
      : 0;
  const downReturns = returns.filter(r => r < 0);
  const downDev =
    downReturns.length > 1
      ? Math.sqrt(downReturns.reduce((s, r) => s + r ** 2, 0) / (downReturns.length - 1))
      : downReturns.length === 1
      ? Math.abs(downReturns[0])
      : 0;

  const sharpeRatio = stdDev > 0 ? (meanRet / stdDev) * Math.sqrt(returns.length) : 0;
  const sortinoRatio = downDev > 0 ? (meanRet / downDev) * Math.sqrt(returns.length) : 0;
  const calmarRatio = maxClosedDrawdownPct > 0 ? totalReturnPct / maxClosedDrawdownPct : 0;

  const isLongSide = (d: AccountingTradeRecord['direction']) =>
    d === 'LONG' || d === 'PAIRS_LONG_SPREAD' || d === 'GRID_LONG' || d === 'WHEEL_PUT' || d === 'SHORT_PREMIUM';
  const longTrades = trades.filter(t => isLongSide(t.direction));
  const shortTrades = trades.filter(t => !isLongSide(t.direction));

  const monthMap = new Map<string, AccountingTradeRecord[]>();
  for (const t of trades) {
    const m = new Date(t.exitTime || Date.now()).toISOString().slice(0, 7);
    const list = monthMap.get(m) ?? [];
    list.push(t);
    monthMap.set(m, list);
  }
  const monthlyReturns = Array.from(monthMap.entries()).map(([month, list]) => ({
    month,
    trades: list.length,
    netPnl: round2(list.reduce((s, t) => s + t.netPnl, 0)),
    winRatePct: round2((list.filter(t => t.netPnl > 0).length / list.length) * 100)
  }));

  return {
    startingCapital: round2(startingCapital),
    endingCapital: round2(endingCapital),
    netProfit: round2(netProfit),
    totalReturnPct: round6(totalReturnPct),
    grossProfit: round2(grossProfit),
    grossLoss: round2(grossLoss),
    totalTrades,
    winningTrades: wins.length,
    losingTrades: losses.length,
    winRatePct: round2(winRatePct),
    profitFactor: round2(profitFactor),
    expectancy: round2(expectancy),
    avgWinningTrade: round2(avgWinningTrade),
    avgLosingTrade: round2(avgLosingTrade),
    avgRMultiple: round2(avgRMultiple),
    maxClosedDrawdownAbs: round2(maxClosedDrawdownAbs),
    maxClosedDrawdownPct: round6(maxClosedDrawdownPct),
    recoveryDurationBars,
    maxConsecutiveLosses,
    sharpeRatio: round2(sharpeRatio),
    sortinoRatio: round2(sortinoRatio),
    calmarRatio: round2(calmarRatio),
    totalTransactionCosts: round2(totalTransactionCosts),
    longStats: {
      trades: longTrades.length,
      winRatePct: longTrades.length > 0 ? round2((longTrades.filter(t => t.netPnl > 0).length / longTrades.length) * 100) : 0,
      netPnl: round2(longTrades.reduce((s, t) => s + t.netPnl, 0))
    },
    shortStats: {
      trades: shortTrades.length,
      winRatePct: shortTrades.length > 0 ? round2((shortTrades.filter(t => t.netPnl > 0).length / shortTrades.length) * 100) : 0,
      netPnl: round2(shortTrades.reduce((s, t) => s + t.netPnl, 0))
    },
    monthlyReturns
  };
}
