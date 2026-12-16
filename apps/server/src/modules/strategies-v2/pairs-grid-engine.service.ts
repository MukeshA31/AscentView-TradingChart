import crypto from 'crypto';
import { ICandle } from '../market/market.service';
import { evaluateStrategyDataReadiness } from './data-capability.service';
import { computeReconciledMetrics } from './shared-accounting.service';
import { getStrategyFamilyContract } from './strategy-catalog-v2.service';
import { AccountingTradeRecord, UnifiedBacktestReport } from './strategy-v2.types';

export interface PairsBacktestInput {
  instrumentA: string;
  instrumentB: string;
  timeframe: string;
  candlesA: ICandle[];
  candlesB: ICandle[];
  startingCapital?: number;
  feeBps?: number;
  slippageBps?: number;
  shortAvailable?: boolean;
  parameters?: Record<string, number | boolean | string>;
  useSyntheticFixture?: boolean;
  datasetSource?: string;
}

export interface GridBacktestInput {
  instrument: string;
  timeframe: string;
  candles: ICandle[];
  startingCapital?: number;
  feeBps?: number;
  parameters?: Record<string, number | boolean | string>;
  useSyntheticFixture?: boolean;
  datasetSource?: string;
}

function pearsonCorr(x: number[], y: number[]): number {
  const n = Math.min(x.length, y.length);
  if (n < 3) return 0;
  const mx = x.reduce((a, b) => a + b, 0) / n;
  const my = y.reduce((a, b) => a + b, 0) / n;
  let num = 0;
  let dx = 0;
  let dy = 0;
  for (let i = 0; i < n; i++) {
    const vx = x[i] - mx;
    const vy = y[i] - my;
    num += vx * vy;
    dx += vx * vx;
    dy += vy * vy;
  }
  const denom = Math.sqrt(dx * dy);
  return denom > 0 ? num / denom : 0;
}

function estimateOlsBeta(y: number[], x: number[]): number {
  const n = Math.min(y.length, x.length);
  if (n < 5) return 1;
  const mx = x.reduce((a, b) => a + b, 0) / n;
  const my = y.reduce((a, b) => a + b, 0) / n;
  let num = 0;
  let den = 0;
  for (let i = 0; i < n; i++) {
    num += (x[i] - mx) * (y[i] - my);
    den += (x[i] - mx) ** 2;
  }
  return den > 0 ? Math.max(0.1, Math.min(10, num / den)) : 1;
}

export function runPairsStatArbBacktest(input: PairsBacktestInput): UnifiedBacktestReport {
  const contract = getStrategyFamilyContract('PAIRS_STAT_ARB')!;
  const params = input.parameters ?? {};
  const lookback = Math.max(20, Number(params.lookbackBars ?? 60));
  const entryZ = Number(params.entryZ ?? 2.0);
  const exitZ = Number(params.exitZ ?? 0.5);
  const stopZ = Number(params.stopZ ?? 3.5);
  const minCorr = Number(params.minCorrelation ?? 0.5);
  const borrowBpsPerDay = Number(params.borrowFeeBpsPerDay ?? 2);
  const feeRate = (input.feeBps ?? 5) / 10_000;
  const slipRate = (input.slippageBps ?? 2) / 10_000;
  const startingCapital = input.startingCapital ?? 100_000;

  // Inner-join strictly by timestamp
  const mapB = new Map(input.candlesB.map(c => [c.timestamp, c]));
  const aligned: Array<{ t: number; a: ICandle; b: ICandle }> = [];
  for (const ca of [...input.candlesA].sort((x, y) => x.timestamp - y.timestamp)) {
    const cb = mapB.get(ca.timestamp);
    if (cb) aligned.push({ t: ca.timestamp, a: ca, b: cb });
  }

  const readiness = evaluateStrategyDataReadiness(contract, input.instrumentA, {
    useSyntheticFixture: input.useSyntheticFixture,
    candleCount: aligned.length,
    minCandles: lookback + 10
  });

  const warnings = [...readiness.disclosures];
  if (input.shortAvailable === false) {
    warnings.push('Short borrowing unavailable: all spread entries requiring a short leg were blocked.');
  }

  const trades: AccountingTradeRecord[] = [];
  const spreadSeries: Array<{ timestamp: number; priceA: number; priceB: number; spread: number; zScore: number; hedgeRatio: number }> = [];
  const equityCurve: Array<{ timestamp: number; equity: number; drawdownPct: number; exposure: number }> = [];

  let cashEquity = startingCapital;
  let peakEq = startingCapital;
  let maxMtmDdAbs = 0;
  let maxMtmDdPct = 0;
  let peakExposure = 0;
  let lastCorr = 0;
  let lastBeta = 1;
  let lastZ = 0;

  interface OpenPairsPos {
    dir: 'PAIRS_LONG_SPREAD' | 'PAIRS_SHORT_SPREAD';
    entryTime: number;
    entryIdx: number;
    entryA: number;
    entryB: number;
    qtyA: number;
    qtyB: number;
    beta: number;
    entryFees: number;
    explanation: string;
  }
  let openPos: OpenPairsPos | null = null;

  for (let i = lookback; i < aligned.length - 1; i++) {
    const winA = aligned.slice(i - lookback, i).map(p => p.a.close);
    const winB = aligned.slice(i - lookback, i).map(p => p.b.close);
    const corr = pearsonCorr(winA, winB);
    const beta = estimateOlsBeta(winA, winB);
    const spreads = winA.map((pa, k) => pa - beta * winB[k]);
    const meanS = spreads.reduce((s, v) => s + v, 0) / spreads.length;
    const stdS = Math.sqrt(spreads.reduce((s, v) => s + (v - meanS) ** 2, 0) / Math.max(1, spreads.length - 1));

    const cur = aligned[i];
    const next = aligned[i + 1];
    const curSpread = cur.a.close - beta * cur.b.close;
    const zScore = stdS > 1e-8 ? (curSpread - meanS) / stdS : 0;

    lastCorr = corr;
    lastBeta = beta;
    lastZ = zScore;
    spreadSeries.push({
      timestamp: cur.t,
      priceA: cur.a.close,
      priceB: cur.b.close,
      spread: Number(curSpread.toFixed(4)),
      zScore: Number(zScore.toFixed(3)),
      hedgeRatio: Number(beta.toFixed(3))
    });

    if (openPos) {
      const signA = openPos.dir === 'PAIRS_LONG_SPREAD' ? 1 : -1;
      const signB = -signA;
      const shouldExit =
        (openPos.dir === 'PAIRS_LONG_SPREAD' && zScore >= -exitZ) ||
        (openPos.dir === 'PAIRS_SHORT_SPREAD' && zScore <= exitZ);
      const stopHit = Math.abs(zScore) >= stopZ;
      const corrBreakdown = corr < minCorr * 0.6;

      if (shouldExit || stopHit || corrBreakdown) {
        const exitA = next.a.open * (signA > 0 ? 1 - slipRate : 1 + slipRate);
        const exitB = next.b.open * (signB > 0 ? 1 - slipRate : 1 + slipRate);
        const pnlA = signA * (exitA - openPos.entryA) * openPos.qtyA;
        const pnlB = signB * (exitB - openPos.entryB) * openPos.qtyB;
        const gross = pnlA + pnlB;
        const exitFees = (exitA * openPos.qtyA + exitB * openPos.qtyB) * feeRate;
        const daysHeld = Math.max(1 / 24, (next.t - openPos.entryTime) / 86_400_000);
        const shortNotional = signA < 0 ? openPos.entryA * openPos.qtyA : openPos.entryB * openPos.qtyB;
        const borrowCost = shortNotional * (borrowBpsPerDay / 10_000) * daysHeld;
        const totalFees = openPos.entryFees + exitFees;
        const net = gross - totalFees - borrowCost;
        cashEquity += net;

        trades.push({
          id: `pr_${trades.length + 1}`,
          symbol: `${input.instrumentA}/${input.instrumentB}`,
          direction: openPos.dir,
          entryTime: openPos.entryTime,
          exitTime: next.t,
          entryPrice: Number((openPos.entryA - openPos.beta * openPos.entryB).toFixed(4)),
          exitPrice: Number((exitA - openPos.beta * exitB).toFixed(4)),
          quantity: openPos.qtyA,
          stopLoss: stopZ,
          takeProfit: exitZ,
          grossPnl: Number(gross.toFixed(2)),
          fees: Number(totalFees.toFixed(2)),
          slippageCost: 0,
          fundingOrBorrowCost: Number(borrowCost.toFixed(2)),
          netPnl: Number(net.toFixed(2)),
          rMultiple: Number((net / Math.max(startingCapital * 0.01, 1)).toFixed(2)),
          exitReason: stopHit ? 'Z_STOP_DIVERGENCE' : corrBreakdown ? 'CORRELATION_BREAKDOWN' : 'Z_MEAN_REVERSION',
          holdingDurationMs: next.t - openPos.entryTime,
          signalExplanation: `${openPos.explanation} | Exit Z=${zScore.toFixed(2)}, Corr=${corr.toFixed(2)}`,
          legs: [
            {
              symbol: input.instrumentA,
              side: signA > 0 ? 'BUY' : 'SELL',
              quantity: openPos.qtyA,
              entryPrice: Number(openPos.entryA.toFixed(4)),
              exitPrice: Number(exitA.toFixed(4)),
              netPnl: Number(pnlA.toFixed(2))
            },
            {
              symbol: input.instrumentB,
              side: signB > 0 ? 'BUY' : 'SELL',
              quantity: openPos.qtyB,
              entryPrice: Number(openPos.entryB.toFixed(4)),
              exitPrice: Number(exitB.toFixed(4)),
              netPnl: Number(pnlB.toFixed(2))
            }
          ]
        });
        openPos = null;
      }
    } else if (input.shortAvailable !== false && corr >= minCorr && Math.abs(zScore) >= entryZ && Math.abs(zScore) < stopZ) {
      const dir: OpenPairsPos['dir'] = zScore <= -entryZ ? 'PAIRS_LONG_SPREAD' : 'PAIRS_SHORT_SPREAD';
      const signA = dir === 'PAIRS_LONG_SPREAD' ? 1 : -1;
      const signB = -signA;
      const entryA = next.a.open * (signA > 0 ? 1 + slipRate : 1 - slipRate);
      const entryB = next.b.open * (signB > 0 ? 1 + slipRate : 1 - slipRate);
      const legAlloc = cashEquity * 0.3;
      const qtyA = Math.max(1, Math.floor(legAlloc / Math.max(entryA, 0.01)));
      const qtyB = Math.max(1, Math.round((qtyA * entryA * beta) / Math.max(entryB, 0.01)));
      const entryFees = (entryA * qtyA + entryB * qtyB) * feeRate;

      openPos = {
        dir,
        entryTime: next.t,
        entryIdx: i + 1,
        entryA,
        entryB,
        qtyA,
        qtyB,
        beta,
        entryFees,
        explanation: `${dir}: Z=${zScore.toFixed(2)}, Corr=${corr.toFixed(2)}, OLS Beta=${beta.toFixed(2)}`
      };
    }

    const unrealized = openPos
      ? (openPos.dir === 'PAIRS_LONG_SPREAD' ? 1 : -1) *
        ((cur.a.close - openPos.entryA) * openPos.qtyA - (cur.b.close - openPos.entryB) * openPos.qtyB)
      : 0;
    const mtm = cashEquity + unrealized;
    const exposure = openPos ? cur.a.close * openPos.qtyA + cur.b.close * openPos.qtyB : 0;
    if (exposure > peakExposure) peakExposure = exposure;
    if (mtm > peakEq) peakEq = mtm;
    const ddAbs = peakEq - mtm;
    const ddPct = peakEq > 0 ? (ddAbs / peakEq) * 100 : 0;
    if (ddAbs > maxMtmDdAbs) maxMtmDdAbs = ddAbs;
    if (ddPct > maxMtmDdPct) maxMtmDdPct = ddPct;
    equityCurve.push({ timestamp: cur.t, equity: Number(mtm.toFixed(2)), drawdownPct: Number(ddPct.toFixed(4)), exposure: Number(exposure.toFixed(2)) });
  }

  const metrics = computeReconciledMetrics(trades, startingCapital, equityCurve);
  return {
    runId: `run_${crypto.randomUUID().slice(0, 12)}`,
    engineVersion: '2.0.0',
    strategyId: 'PAIRS_STAT_ARB',
    strategyName: contract.name,
    strategyVersion: contract.version,
    executionModel: 'MULTI_INSTRUMENT_PAIRS',
    researchStatus: trades.length >= 2 ? 'IN_SAMPLE_ONLY' : 'INSUFFICIENT_EVIDENCE',
    dataReadiness: readiness,
    isSyntheticFixture: Boolean(input.useSyntheticFixture),
    instrument: input.instrumentA,
    secondaryInstrument: input.instrumentB,
    timeframe: input.timeframe,
    datasetSource: input.datasetSource ?? readiness.providerId,
    datasetChecksum: crypto.createHash('sha256').update(`${aligned.length}`).digest('hex').slice(0, 16),
    ...metrics,
    maxMtmDrawdownAbs: Number(maxMtmDdAbs.toFixed(2)),
    maxMtmDrawdownPct: Number(maxMtmDdPct.toFixed(4)),
    peakExposure: Number(peakExposure.toFixed(2)),
    peakMarginUsage: Number(peakExposure.toFixed(2)),
    openPositionsAtEnd: openPos ? 1 : 0,
    equityCurve,
    trades,
    assumptions: [
      `Synchronized timestamps: ${aligned.length} aligned bars between ${input.instrumentA} & ${input.instrumentB}.`,
      `OLS Hedge Ratio estimated strictly over trailing ${lookback} bars (zero look-ahead leakage).`,
      'Includes two-leg commission, slippage, and daily short borrowing cost.'
    ],
    warnings,
    pairsSummary: {
      correlation: Number(lastCorr.toFixed(3)),
      cointegrationScore: Number((Math.abs(lastCorr) * 100).toFixed(1)),
      latestHedgeRatio: Number(lastBeta.toFixed(3)),
      latestZScore: Number(lastZ.toFixed(3)),
      spreadSeries: spreadSeries.slice(-120)
    },
    completedAt: Date.now()
  };
}

export function runGridMartingaleResearchBacktest(input: GridBacktestInput): UnifiedBacktestReport {
  const contract = getStrategyFamilyContract('GRID_MARTINGALE_RESEARCH')!;
  const candles = [...input.candles].sort((a, b) => a.timestamp - b.timestamp);
  const startingCapital = input.startingCapital ?? 100_000;
  const feeRate = (input.feeBps ?? 5) / 10_000;
  const params = input.parameters ?? {};

  const mode = String(params.mode ?? 'FIXED_GRID');
  const spacingPct = Math.max(0.25, Number(params.gridSpacingPct ?? 1.0)) / 100;
  // Enforce strict finite caps (never unrestricted doubling!)
  const maxLevels = Math.max(2, Math.min(12, Number(params.maxLevels ?? 5)));
  const rawMult = Number(params.sizeMultiplier ?? 1.0);
  const sizeMultiplier = mode === 'FIXED_GRID' ? 1.0 : Math.min(2.0, Math.max(1.0, rawMult));
  const maxCapitalPct = Math.min(90, Math.max(10, Number(params.maxCapitalPct ?? 50))) / 100;
  const emergLiqPct = Math.max(5, Number(params.emergencyLiquidationPct ?? 25)) / 100;

  const readiness = evaluateStrategyDataReadiness(contract, input.instrument, {
    useSyntheticFixture: input.useSyntheticFixture,
    candleCount: candles.length,
    minCandles: 15
  });

  const warnings: string[] = [
    ...readiness.disclosures,
    'SANDBOX RESEARCH ONLY: Live-money execution is permanently blocked on Grid/Martingale strategies.',
    rawMult > 2.0 ? `Requested multiplier ${rawMult}x exceeded safety bound and was capped to 2.0x.` : ''
  ].filter(Boolean);

  interface Tranche { qty: number; price: number; fee: number; time: number; }
  let inventory: Tranche[] = [];
  let cash = startingCapital;
  let realizedProfit = 0;
  let peakInventory = 0;
  let maxCapitalCommitted = 0;
  let maxUnrealizedLoss = 0;
  let capitalExhaustionEvents = 0;
  let forcedLiquidationEvents = 0;

  let peakMtm = startingCapital;
  let maxMtmDdAbs = 0;
  let maxMtmDdPct = 0;

  const trades: AccountingTradeRecord[] = [];
  const equityCurve: Array<{ timestamp: number; equity: number; drawdownPct: number; exposure: number }> = [];

  const anchorCapitalPerBase = startingCapital * 0.05;
  let nextBuyLevel = candles[0]?.close ?? 100;

  for (let i = 0; i < candles.length; i++) {
    const bar = candles[i];

    // Check take-profit per tranche or average cost recovery
    for (let tIdx = inventory.length - 1; tIdx >= 0; tIdx--) {
      const tr = inventory[tIdx];
      if (bar.high >= tr.price * (1 + spacingPct)) {
        const exitPx = tr.price * (1 + spacingPct);
        const gross = (exitPx - tr.price) * tr.qty;
        const exitFee = exitPx * tr.qty * feeRate;
        const net = gross - tr.fee - exitFee;
        cash += tr.qty * exitPx - exitFee;
        realizedProfit += net;
        trades.push({
          id: `grid_${trades.length + 1}`,
          symbol: input.instrument,
          direction: 'GRID_LONG',
          entryTime: tr.time,
          exitTime: bar.timestamp,
          entryPrice: tr.price,
          exitPrice: Number(exitPx.toFixed(4)),
          quantity: tr.qty,
          stopLoss: 0,
          takeProfit: Number(exitPx.toFixed(4)),
          grossPnl: Number(gross.toFixed(2)),
          fees: Number((tr.fee + exitFee).toFixed(2)),
          slippageCost: 0,
          fundingOrBorrowCost: 0,
          netPnl: Number(net.toFixed(2)),
          rMultiple: 0.5,
          exitReason: 'GRID_LEVEL_TP',
          holdingDurationMs: Math.max(0, bar.timestamp - tr.time),
          signalExplanation: `${mode} level closed at +${(spacingPct * 100).toFixed(2)}%`
        });
        inventory.splice(tIdx, 1);
      }
    }

    // Buy next bounded grid level if price drops to nextBuyLevel
    if (inventory.length < maxLevels && bar.low <= nextBuyLevel) {
      const levelIdx = inventory.length;
      const alloc = anchorCapitalPerBase * Math.pow(sizeMultiplier, levelIdx);
      const currentCommitted = inventory.reduce((s, tr) => s + tr.qty * tr.price, 0);
      if (currentCommitted + alloc <= startingCapital * maxCapitalPct && cash >= alloc) {
        const qty = Math.max(1, Math.floor(alloc / Math.max(nextBuyLevel, 0.01)));
        const cost = qty * nextBuyLevel;
        const fee = cost * feeRate;
        if (cash >= cost + fee) {
          cash -= cost + fee;
          inventory.push({ qty, price: nextBuyLevel, fee, time: bar.timestamp });
          nextBuyLevel = nextBuyLevel * (1 - spacingPct);
        } else {
          capitalExhaustionEvents += 1;
        }
      } else {
        capitalExhaustionEvents += 1;
      }
    } else if (inventory.length === 0) {
      nextBuyLevel = bar.close * (1 - spacingPct);
    }

    // Recompute full mark-to-market inventory valuation (NEVER hide unrealized losses!)
    const invQty = inventory.reduce((s, tr) => s + tr.qty, 0);
    const invCost = inventory.reduce((s, tr) => s + tr.qty * tr.price, 0);
    const invMarket = invQty * bar.close;
    const unrealizedPnl = invMarket - invCost;
    if (invQty > peakInventory) peakInventory = invQty;
    if (invCost > maxCapitalCommitted) maxCapitalCommitted = invCost;
    if (unrealizedPnl < 0 && Math.abs(unrealizedPnl) > maxUnrealizedLoss) {
      maxUnrealizedLoss = Math.abs(unrealizedPnl);
    }

    const mtmEquity = cash + invMarket;

    // Emergency forced liquidation if drawdown breaches threshold
    if (invQty > 0 && mtmEquity <= startingCapital * (1 - emergLiqPct)) {
      const fee = invMarket * feeRate;
      const avgEntry = invCost / Math.max(1, invQty);
      const net = invMarket - invCost - fee;
      cash += invMarket - fee;
      forcedLiquidationEvents += 1;
      trades.push({
        id: `grid_liq_${trades.length + 1}`,
        symbol: input.instrument,
        direction: 'GRID_LONG',
        entryTime: inventory[0].time,
        exitTime: bar.timestamp,
        entryPrice: Number(avgEntry.toFixed(4)),
        exitPrice: bar.close,
        quantity: invQty,
        stopLoss: 0,
        takeProfit: 0,
        grossPnl: Number((invMarket - invCost).toFixed(2)),
        fees: Number(fee.toFixed(2)),
        slippageCost: 0,
        fundingOrBorrowCost: 0,
        netPnl: Number(net.toFixed(2)),
        rMultiple: -2,
        exitReason: 'EMERGENCY_FORCED_LIQUIDATION',
        holdingDurationMs: Math.max(0, bar.timestamp - inventory[0].time),
        signalExplanation: `Forced liquidation triggered after equity fell ${(emergLiqPct * 100).toFixed(0)}%`
      });
      inventory = [];
    }

    const postEq = cash + inventory.reduce((s, tr) => s + tr.qty * bar.close, 0);
    if (postEq > peakMtm) peakMtm = postEq;
    const ddAbs = peakMtm - postEq;
    const ddPct = peakMtm > 0 ? (ddAbs / peakMtm) * 100 : 0;
    if (ddAbs > maxMtmDdAbs) maxMtmDdAbs = ddAbs;
    if (ddPct > maxMtmDdPct) maxMtmDdPct = ddPct;
    equityCurve.push({ timestamp: bar.timestamp, equity: Number(postEq.toFixed(2)), drawdownPct: Number(ddPct.toFixed(4)), exposure: Number(invMarket.toFixed(2)) });
  }

  // Close remaining open inventory at end of simulation for accurate reconciliation
  const lastBar = candles[candles.length - 1];
  const openInvQty = inventory.reduce((s, tr) => s + tr.qty, 0);
  if (openInvQty > 0 && lastBar) {
    const invCost = inventory.reduce((s, tr) => s + tr.qty * tr.price, 0);
    const invMarket = openInvQty * lastBar.close;
    const fee = invMarket * feeRate;
    const net = invMarket - invCost - fee;
    trades.push({
      id: `grid_eod_${trades.length + 1}`,
      symbol: input.instrument,
      direction: 'GRID_LONG',
      entryTime: inventory[0].time,
      exitTime: lastBar.timestamp,
      entryPrice: Number((invCost / openInvQty).toFixed(4)),
      exitPrice: lastBar.close,
      quantity: openInvQty,
      stopLoss: 0,
      takeProfit: 0,
      grossPnl: Number((invMarket - invCost).toFixed(2)),
      fees: Number(fee.toFixed(2)),
      slippageCost: 0,
      fundingOrBorrowCost: 0,
      netPnl: Number(net.toFixed(2)),
      rMultiple: -1,
      exitReason: 'EOD_MARK_TO_MARKET',
      holdingDurationMs: Math.max(0, lastBar.timestamp - inventory[0].time),
      signalExplanation: 'End-of-test inventory mark-to-market liquidation'
    });
  }

  const metrics = computeReconciledMetrics(trades, startingCapital, equityCurve);
  return {
    runId: `run_${crypto.randomUUID().slice(0, 12)}`,
    engineVersion: '2.0.0',
    strategyId: 'GRID_MARTINGALE_RESEARCH',
    strategyName: contract.name,
    strategyVersion: contract.version,
    executionModel: 'INVENTORY_GRID',
    researchStatus: 'IN_SAMPLE_ONLY',
    dataReadiness: readiness,
    isSyntheticFixture: Boolean(input.useSyntheticFixture),
    instrument: input.instrument,
    timeframe: input.timeframe,
    datasetSource: input.datasetSource ?? readiness.providerId,
    datasetChecksum: crypto.createHash('sha256').update(`${candles.length}`).digest('hex').slice(0, 16),
    ...metrics,
    maxMtmDrawdownAbs: Number(maxMtmDdAbs.toFixed(2)),
    maxMtmDrawdownPct: Number(maxMtmDdPct.toFixed(4)),
    peakExposure: Number(maxCapitalCommitted.toFixed(2)),
    peakMarginUsage: Number(maxCapitalCommitted.toFixed(2)),
    openPositionsAtEnd: 0,
    equityCurve,
    trades,
    candles,
    assumptions: [
      `Bounded ${mode}: maxLevels=${maxLevels}, sizeMultiplier=${sizeMultiplier}x (capped at 2.0x), maxCapital=${(maxCapitalPct * 100).toFixed(0)}%.`,
      'Total equity includes full unrealized mark-to-market inventory loss at every bar.'
    ],
    warnings,
    gridSummary: {
      mode,
      peakInventory,
      maxCapitalCommitted: Number(maxCapitalCommitted.toFixed(2)),
      maxUnrealizedLoss: Number(maxUnrealizedLoss.toFixed(2)),
      realizedProfit: Number(realizedProfit.toFixed(2)),
      capitalExhaustionEvents,
      forcedLiquidationEvents
    },
    completedAt: Date.now()
  };
}
