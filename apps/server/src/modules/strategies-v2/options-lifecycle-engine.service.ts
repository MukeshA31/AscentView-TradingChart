import crypto from 'crypto';
import { evaluateStrategyDataReadiness } from './data-capability.service';
import { computeReconciledMetrics } from './shared-accounting.service';
import { getStrategyFamilyContract } from './strategy-catalog-v2.service';
import {
  AccountingTradeRecord,
  OptionChainSlice,
  OptionContractQuote,
  OptionTradeLeg,
  UnifiedBacktestReport
} from './strategy-v2.types';

export interface OptionsBacktestInput {
  strategyId: 'SHORT_PREMIUM' | 'WHEEL_INCOME';
  underlying: string;
  optionChains?: OptionChainSlice[];
  startingCapital?: number;
  commissionPerContract?: number;
  parameters?: Record<string, number | boolean | string>;
  allowSyntheticFixture?: boolean;
}

function closestByAbsDelta(
  contracts: OptionContractQuote[],
  right: 'PUT' | 'CALL',
  targetAbsDelta: number
): OptionContractQuote | undefined {
  const pool = contracts.filter(c => c.right === right);
  if (pool.length === 0) return undefined;
  return [...pool].sort((a, b) => Math.abs(Math.abs(a.delta) - targetAbsDelta) - Math.abs(Math.abs(b.delta) - targetAbsDelta))[0];
}

function spreadPctOfQuote(c: OptionContractQuote): number {
  return c.mid > 0 ? ((c.ask - c.bid) / c.mid) * 100 : 100;
}

export function runShortPremiumBacktest(input: OptionsBacktestInput): UnifiedBacktestReport {
  const contract = getStrategyFamilyContract('SHORT_PREMIUM')!;
  const params = input.parameters ?? {};
  const variant = String(params.variant ?? 'IRON_CONDOR');
  const targetDelta = Number(params.targetDelta ?? 0.14);
  const spreadWidth = Number(params.spreadWidth ?? 200);
  const profitTakePct = Number(params.profitTakePct ?? 50) / 100;
  const stopLossMult = Number(params.stopLossMultiple ?? 2.0);
  const maxRiskPct = Number(params.maxPortfolioRiskPct ?? 5) / 100;
  const maxSpreadPct = Number(params.maxBidAskSpreadPct ?? 18);
  const feePerLeg = input.commissionPerContract ?? 2.5;
  const startingCapital = input.startingCapital ?? 100_000;

  const isSynthetic = Boolean(input.optionChains?.some(s => s.isSynthetic));
  const readiness = evaluateStrategyDataReadiness(contract, input.underlying, {
    useSyntheticFixture: isSynthetic && Boolean(input.allowSyntheticFixture)
  });

  if (readiness.status === 'DATA_REQUIRED' || !input.optionChains || input.optionChains.length === 0) {
    throw new Error(
      `DATA_REQUIRED: Real historical option chain data is unavailable for ${input.underlying}. Provide optionChains or enable labeled synthetic fixture mode for engineering testing.`
    );
  }

  const slices = [...input.optionChains].sort((a, b) => a.timestamp - b.timestamp);
  const warnings: string[] = [...readiness.disclosures];
  if (isSynthetic) {
    warnings.push('SYNTHETIC OPTION FIXTURE: Results validate multi-leg spread math and collateral accounting only — NOT real market profitability.');
  }

  // Group slices by expiry cycle
  const cycles = new Map<string, OptionChainSlice[]>();
  for (const s of slices) {
    const arr = cycles.get(s.expiryDate) ?? [];
    arr.push(s);
    cycles.set(s.expiryDate, arr);
  }

  let cash = startingCapital;
  let peakEq = startingCapital;
  let maxMtmDdAbs = 0;
  let maxMtmDdPct = 0;
  let peakMargin = 0;
  let expirationWins = 0;
  let totalPremiumCollected = 0;

  const trades: AccountingTradeRecord[] = [];
  const equityCurve: Array<{ timestamp: number; equity: number; drawdownPct: number; exposure: number }> = [];
  let sampleLegsForPayoff: OptionTradeLeg[] = [];
  let sampleSpot = slices[0].underlyingPrice;

  for (const [expiry, cycleSlices] of cycles.entries()) {
    const entrySlice = cycleSlices[0];
    const exitSliceFinal = cycleSlices[cycleSlices.length - 1];
    const contracts = entrySlice.contracts;
    const legs: OptionTradeLeg[] = [];

    const addSpreadLegs = (right: 'PUT' | 'CALL') => {
      const shortLeg = closestByAbsDelta(contracts, right, targetDelta);
      if (!shortLeg) return;
      const longStrike = right === 'PUT' ? shortLeg.strike - spreadWidth : shortLeg.strike + spreadWidth;
      const wingPool = contracts.filter(c => c.right === right && (right === 'PUT' ? c.strike < shortLeg.strike : c.strike > shortLeg.strike));
      const longLeg = wingPool.find(c => c.strike === longStrike)
        ?? wingPool.sort((a, b) => Math.abs(a.strike - longStrike) - Math.abs(b.strike - longStrike))[0];
      if (!longLeg || shortLeg.strike === longLeg.strike) return;
      if (spreadPctOfQuote(shortLeg) > maxSpreadPct || spreadPctOfQuote(longLeg) > maxSpreadPct) return;

      legs.push({
        symbol: shortLeg.symbol,
        right,
        side: 'SELL',
        strike: shortLeg.strike,
        expiry,
        contracts: 1,
        lotSize: shortLeg.lotSize,
        entryPrice: shortLeg.bid,
        exitPrice: shortLeg.bid,
        deltaAtEntry: shortLeg.delta
      });
      legs.push({
        symbol: longLeg.symbol,
        right,
        side: 'BUY',
        strike: longLeg.strike,
        expiry,
        contracts: 1,
        lotSize: longLeg.lotSize,
        entryPrice: longLeg.ask,
        exitPrice: longLeg.ask,
        deltaAtEntry: longLeg.delta
      });
    };

    if (variant === 'BULL_PUT_SPREAD' || variant === 'IRON_CONDOR') addSpreadLegs('PUT');
    if (variant === 'BEAR_CALL_SPREAD' || variant === 'IRON_CONDOR') addSpreadLegs('CALL');

    if (legs.length < 2) {
      warnings.push(`Cycle ${expiry} skipped: bid/ask spread exceeded ${maxSpreadPct}% or valid strikes unavailable.`);
      continue;
    }

    const netCreditPerShare = legs.reduce((s, l) => s + (l.side === 'SELL' ? l.entryPrice : -l.entryPrice), 0);
    if (netCreditPerShare <= 0) {
      warnings.push(`Cycle ${expiry} skipped: non-positive net credit after bid/ask.`);
      continue;
    }

    const lotSize = legs[0].lotSize;
    const widthActual = Math.max(
      ...(['PUT', 'CALL'] as const).map(r => {
        const sub = legs.filter(l => l.right === r);
        return sub.length === 2 ? Math.abs(sub[0].strike - sub[1].strike) : 0;
      })
    );
    const maxLossPerSpread = Math.max(1, (widthActual - netCreditPerShare) * lotSize);
    if (maxLossPerSpread > cash * maxRiskPct && cash * maxRiskPct < maxLossPerSpread) {
      // Check collateral check strictly
      if (maxLossPerSpread > cash) {
        warnings.push(`Cycle ${expiry} rejected: insufficient collateral (needed ${maxLossPerSpread.toFixed(0)}, cash ${cash.toFixed(0)}).`);
        continue;
      }
    }

    if (maxLossPerSpread > peakMargin) peakMargin = maxLossPerSpread;
    if (sampleLegsForPayoff.length === 0) {
      sampleLegsForPayoff = legs.map(l => ({ ...l }));
      sampleSpot = entrySlice.underlyingPrice;
    }

    const creditTotal = netCreditPerShare * lotSize;
    totalPremiumCollected += creditTotal;
    let exitSlice = exitSliceFinal;
    let exitReason = 'EXPIRATION_SETTLEMENT';
    let closeCostPerShare = 0;

    for (let k = 1; k < cycleSlices.length; k++) {
      const cur = cycleSlices[k];
      let buyBackCost = 0;
      for (const l of legs) {
        const match = cur.contracts.find(c => c.right === l.right && c.strike === l.strike);
        const intr = l.right === 'PUT'
          ? Math.max(0, l.strike - cur.underlyingPrice)
          : Math.max(0, cur.underlyingPrice - l.strike);
        const mark = cur.dte === 0 || !match ? intr : l.side === 'SELL' ? match.ask : match.bid;
        l.exitPrice = mark;
        buyBackCost += l.side === 'SELL' ? mark : -mark;
      }
      const unrealizedProfit = creditTotal - buyBackCost * lotSize;
      if (unrealizedProfit >= creditTotal * profitTakePct && cur.dte > 0) {
        closeCostPerShare = buyBackCost;
        exitSlice = cur;
        exitReason = 'PROFIT_TARGET_EARLY';
        break;
      }
      if (unrealizedProfit <= -creditTotal * stopLossMult) {
        closeCostPerShare = buyBackCost;
        exitSlice = cur;
        exitReason = 'STOP_LOSS_MULTIPLE';
        break;
      }
      if (k === cycleSlices.length - 1) {
        closeCostPerShare = buyBackCost;
        if (buyBackCost <= 0.05) expirationWins += 1;
      }
    }

    const gross = creditTotal - closeCostPerShare * lotSize;
    const fees = legs.length * feePerLeg * 2;
    const net = gross - fees;
    cash += net;

    if (cash > peakEq) peakEq = cash;
    const ddAbs = peakEq - cash;
    const ddPct = peakEq > 0 ? (ddAbs / peakEq) * 100 : 0;
    if (ddAbs > maxMtmDdAbs) maxMtmDdAbs = ddAbs;
    if (ddPct > maxMtmDdPct) maxMtmDdPct = ddPct;
    equityCurve.push({ timestamp: exitSlice.timestamp, equity: Number(cash.toFixed(2)), drawdownPct: Number(ddPct.toFixed(4)), exposure: maxLossPerSpread });

    trades.push({
      id: `opt_${trades.length + 1}`,
      symbol: `${input.underlying} ${variant} (${expiry})`,
      direction: 'SHORT_PREMIUM',
      entryTime: entrySlice.timestamp,
      exitTime: exitSlice.timestamp,
      entryPrice: Number(netCreditPerShare.toFixed(2)),
      exitPrice: Number(closeCostPerShare.toFixed(2)),
      quantity: lotSize,
      stopLoss: Number((netCreditPerShare * (1 + stopLossMult)).toFixed(2)),
      takeProfit: Number((netCreditPerShare * (1 - profitTakePct)).toFixed(2)),
      grossPnl: Number(gross.toFixed(2)),
      fees: Number(fees.toFixed(2)),
      slippageCost: 0,
      fundingOrBorrowCost: 0,
      netPnl: Number(net.toFixed(2)),
      rMultiple: Number((net / Math.max(maxLossPerSpread, 1)).toFixed(2)),
      exitReason,
      holdingDurationMs: Math.max(0, exitSlice.timestamp - entrySlice.timestamp),
      signalExplanation: `${variant} collected $${creditTotal.toFixed(2)} credit on ${legs.length} option legs (Collateral $${maxLossPerSpread.toFixed(0)})`,
      optionLegs: legs
    });
  }

  // Payoff curve +/-15% around sample entry spot
  const payoffDiagram: Array<{ underlyingPrice: number; pnl: number }> = [];
  if (sampleLegsForPayoff.length > 0) {
    const lot = sampleLegsForPayoff[0].lotSize;
    for (let stepPct = -0.15; stepPct <= 0.151; stepPct += 0.025) {
      const testSpot = Number((sampleSpot * (1 + stepPct)).toFixed(2));
      const pnl = sampleLegsForPayoff.reduce((acc, l) => {
        const intr = l.right === 'PUT' ? Math.max(0, l.strike - testSpot) : Math.max(0, testSpot - l.strike);
        const legPnl = l.side === 'SELL' ? (l.entryPrice - intr) : (intr - l.entryPrice);
        return acc + legPnl * l.contracts * lot;
      }, 0);
      payoffDiagram.push({ underlyingPrice: testSpot, pnl: Number(pnl.toFixed(2)) });
    }
  }

  const metrics = computeReconciledMetrics(trades, startingCapital, equityCurve);
  return {
    runId: `run_${crypto.randomUUID().slice(0, 12)}`,
    engineVersion: '2.0.0',
    strategyId: 'SHORT_PREMIUM',
    strategyName: contract.name,
    strategyVersion: contract.version,
    executionModel: 'MULTI_LEG_OPTIONS',
    researchStatus: isSynthetic ? 'INSUFFICIENT_EVIDENCE' : 'IN_SAMPLE_ONLY',
    dataReadiness: readiness,
    isSyntheticFixture: isSynthetic,
    instrument: input.underlying,
    timeframe: '1D',
    datasetSource: isSynthetic ? 'synthetic-option-chain' : readiness.providerId,
    datasetChecksum: crypto.createHash('sha256').update(`${slices.length}:${variant}`).digest('hex').slice(0, 16),
    ...metrics,
    maxMtmDrawdownAbs: Number(maxMtmDdAbs.toFixed(2)),
    maxMtmDrawdownPct: Number(maxMtmDdPct.toFixed(4)),
    peakExposure: Number(peakMargin.toFixed(2)),
    peakMarginUsage: Number(peakMargin.toFixed(2)),
    openPositionsAtEnd: 0,
    equityCurve,
    trades,
    assumptions: [
      `Defined-risk ${variant}: collateral reserved at full spread width minus net credit.`,
      'No naked short options permitted; leg bid/ask fills and per-leg commissions enforced.'
    ],
    warnings,
    optionsSummary: {
      structure: variant,
      totalPremiumCollected: Number(totalPremiumCollected.toFixed(2)),
      assignmentCount: 0,
      expirationWins,
      payoffDiagram
    },
    completedAt: Date.now()
  };
}

export function runWheelIncomeBacktest(input: OptionsBacktestInput): UnifiedBacktestReport {
  const contract = getStrategyFamilyContract('WHEEL_INCOME')!;
  const params = input.parameters ?? {};
  const putDelta = Number(params.putDelta ?? 0.25);
  const callDelta = Number(params.callDelta ?? 0.25);
  const assignmentFee = Number(params.assignmentFee ?? 5);
  const startingCapital = input.startingCapital ?? 100_000;

  const isSynthetic = Boolean(input.optionChains?.some(s => s.isSynthetic));
  const readiness = evaluateStrategyDataReadiness(contract, input.underlying, {
    useSyntheticFixture: isSynthetic && Boolean(input.allowSyntheticFixture)
  });

  if (readiness.status === 'DATA_REQUIRED' || !input.optionChains || input.optionChains.length === 0) {
    throw new Error(
      `DATA_REQUIRED: Historical option chains unavailable for ${input.underlying}. Enable labeled synthetic fixture mode for Wheel lifecycle testing.`
    );
  }

  const slices = [...input.optionChains].sort((a, b) => a.timestamp - b.timestamp);
  const cycles = new Map<string, OptionChainSlice[]>();
  for (const s of slices) {
    const arr = cycles.get(s.expiryDate) ?? [];
    arr.push(s);
    cycles.set(s.expiryDate, arr);
  }

  type WheelState =
    | 'CASH_AVAILABLE'
    | 'CASH_SECURED_PUT_OPEN'
    | 'PUT_EXPIRED'
    | 'PUT_ASSIGNED'
    | 'SHARES_HELD'
    | 'COVERED_CALL_OPEN'
    | 'CALL_EXPIRED'
    | 'SHARES_CALLED_AWAY'
    | 'CYCLE_COMPLETED';

  let cash = startingCapital;
  let sharesHeld = 0;
  let costBasis = 0;
  let assignmentCount = 0;
  let expirationWins = 0;
  let totalPremiumCollected = 0;

  const trades: AccountingTradeRecord[] = [];
  const stateHistory: Array<{ timestamp: number; state: WheelState; underlyingPrice: number; equity: number; costBasis: number }> = [];
  const equityCurve: Array<{ timestamp: number; equity: number; drawdownPct: number; exposure: number }> = [];

  let peakEq = startingCapital;
  let maxDdAbs = 0;
  let maxDdPct = 0;
  const firstSpot = slices[0].underlyingPrice;

  for (const [expiry, cycleSlices] of cycles.entries()) {
    const entrySlice = cycleSlices[0];
    const expSlice = cycleSlices[cycleSlices.length - 1];
    const lotSize = entrySlice.contracts[0]?.lotSize ?? 100;

    if (sharesHeld === 0) {
      stateHistory.push({ timestamp: entrySlice.timestamp, state: 'CASH_AVAILABLE', underlyingPrice: entrySlice.underlyingPrice, equity: cash, costBasis: 0 });
      const putContract = closestByAbsDelta(entrySlice.contracts, 'PUT', putDelta);
      if (!putContract || putContract.strike * lotSize > cash) continue;

      const premium = putContract.bid * lotSize;
      cash += premium;
      totalPremiumCollected += premium;
      stateHistory.push({ timestamp: entrySlice.timestamp, state: 'CASH_SECURED_PUT_OPEN', underlyingPrice: entrySlice.underlyingPrice, equity: cash, costBasis: 0 });

      if (expSlice.underlyingPrice < putContract.strike) {
        // Put assigned -> acquire 100 shares at strike, adjust cost basis by collected premium
        const assignCost = putContract.strike * lotSize + assignmentFee;
        cash -= assignCost;
        sharesHeld = lotSize;
        costBasis = Number((putContract.strike - putContract.bid).toFixed(2));
        assignmentCount += 1;
        stateHistory.push({ timestamp: expSlice.timestamp, state: 'PUT_ASSIGNED', underlyingPrice: expSlice.underlyingPrice, equity: cash + sharesHeld * expSlice.underlyingPrice, costBasis });
        stateHistory.push({ timestamp: expSlice.timestamp, state: 'SHARES_HELD', underlyingPrice: expSlice.underlyingPrice, equity: cash + sharesHeld * expSlice.underlyingPrice, costBasis });
        trades.push({
          id: `whl_${trades.length + 1}`,
          symbol: putContract.symbol,
          direction: 'WHEEL_PUT',
          entryTime: entrySlice.timestamp,
          exitTime: expSlice.timestamp,
          entryPrice: putContract.bid,
          exitPrice: Number(Math.max(0, putContract.strike - expSlice.underlyingPrice).toFixed(2)),
          quantity: lotSize,
          stopLoss: 0,
          takeProfit: 0,
          grossPnl: Number((premium - Math.max(0, putContract.strike - expSlice.underlyingPrice) * lotSize).toFixed(2)),
          fees: assignmentFee,
          slippageCost: 0,
          fundingOrBorrowCost: 0,
          netPnl: Number((premium - assignmentFee).toFixed(2)),
          rMultiple: 0.2,
          exitReason: 'PUT_ASSIGNED_SHARES_ACQUIRED',
          holdingDurationMs: expSlice.timestamp - entrySlice.timestamp,
          signalExplanation: `CSP ${putContract.strike}PE assigned; ${lotSize} shares acquired @ adj basis ${costBasis}`,
          optionLegs: [{ symbol: putContract.symbol, right: 'PUT', side: 'SELL', strike: putContract.strike, expiry, contracts: 1, lotSize, entryPrice: putContract.bid, exitPrice: 0, deltaAtEntry: putContract.delta }]
        });
      } else {
        expirationWins += 1;
        stateHistory.push({ timestamp: expSlice.timestamp, state: 'PUT_EXPIRED', underlyingPrice: expSlice.underlyingPrice, equity: cash, costBasis: 0 });
        trades.push({
          id: `whl_${trades.length + 1}`,
          symbol: putContract.symbol,
          direction: 'WHEEL_PUT',
          entryTime: entrySlice.timestamp,
          exitTime: expSlice.timestamp,
          entryPrice: putContract.bid,
          exitPrice: 0,
          quantity: lotSize,
          stopLoss: 0,
          takeProfit: 0,
          grossPnl: Number(premium.toFixed(2)),
          fees: 0,
          slippageCost: 0,
          fundingOrBorrowCost: 0,
          netPnl: Number(premium.toFixed(2)),
          rMultiple: 1,
          exitReason: 'PUT_EXPIRED_OTM',
          holdingDurationMs: expSlice.timestamp - entrySlice.timestamp,
          signalExplanation: `CSP ${putContract.strike}PE expired worthless (+${premium.toFixed(2)})`
        });
      }
    } else {
      // SHARES_HELD -> sell Covered Call
      const callsEligible = entrySlice.contracts.filter(c => c.right === 'CALL' && c.strike >= costBasis);
      const callContract = closestByAbsDelta(callsEligible.length > 0 ? callsEligible : entrySlice.contracts, 'CALL', callDelta);
      if (!callContract) continue;

      const premium = callContract.bid * sharesHeld;
      cash += premium;
      totalPremiumCollected += premium;
      costBasis = Number(Math.max(0.01, costBasis - callContract.bid).toFixed(2));
      stateHistory.push({ timestamp: entrySlice.timestamp, state: 'COVERED_CALL_OPEN', underlyingPrice: entrySlice.underlyingPrice, equity: cash + sharesHeld * entrySlice.underlyingPrice, costBasis });

      if (expSlice.underlyingPrice >= callContract.strike) {
        const proceeds = callContract.strike * sharesHeld - assignmentFee;
        const stockPnl = (callContract.strike - costBasis) * sharesHeld;
        cash += proceeds;
        sharesHeld = 0;
        stateHistory.push({ timestamp: expSlice.timestamp, state: 'SHARES_CALLED_AWAY', underlyingPrice: expSlice.underlyingPrice, equity: cash, costBasis: 0 });
        stateHistory.push({ timestamp: expSlice.timestamp, state: 'CYCLE_COMPLETED', underlyingPrice: expSlice.underlyingPrice, equity: cash, costBasis: 0 });
        trades.push({
          id: `whl_${trades.length + 1}`,
          symbol: callContract.symbol,
          direction: 'WHEEL_CALL',
          entryTime: entrySlice.timestamp,
          exitTime: expSlice.timestamp,
          entryPrice: callContract.bid,
          exitPrice: 0,
          quantity: lotSize,
          stopLoss: 0,
          takeProfit: 0,
          grossPnl: Number(stockPnl.toFixed(2)),
          fees: assignmentFee,
          slippageCost: 0,
          fundingOrBorrowCost: 0,
          netPnl: Number((stockPnl - assignmentFee).toFixed(2)),
          rMultiple: 1,
          exitReason: 'SHARES_CALLED_AWAY',
          holdingDurationMs: expSlice.timestamp - entrySlice.timestamp,
          signalExplanation: `Covered Call ${callContract.strike}CE assigned; shares called away, full Wheel cycle completed.`
        });
      } else {
        expirationWins += 1;
        stateHistory.push({ timestamp: expSlice.timestamp, state: 'CALL_EXPIRED', underlyingPrice: expSlice.underlyingPrice, equity: cash + sharesHeld * expSlice.underlyingPrice, costBasis });
        trades.push({
          id: `whl_${trades.length + 1}`,
          symbol: callContract.symbol,
          direction: 'WHEEL_CALL',
          entryTime: entrySlice.timestamp,
          exitTime: expSlice.timestamp,
          entryPrice: callContract.bid,
          exitPrice: 0,
          quantity: lotSize,
          stopLoss: 0,
          takeProfit: 0,
          grossPnl: Number(premium.toFixed(2)),
          fees: 0,
          slippageCost: 0,
          fundingOrBorrowCost: 0,
          netPnl: Number(premium.toFixed(2)),
          rMultiple: 1,
          exitReason: 'CALL_EXPIRED_OTM',
          holdingDurationMs: expSlice.timestamp - entrySlice.timestamp,
          signalExplanation: `Covered Call ${callContract.strike}CE expired worthless (+${premium.toFixed(2)}; adj basis ${costBasis})`
        });
      }
    }

    const eqNow = cash + sharesHeld * expSlice.underlyingPrice;
    if (eqNow > peakEq) peakEq = eqNow;
    const ddAbs = peakEq - eqNow;
    const ddPct = peakEq > 0 ? (ddAbs / peakEq) * 100 : 0;
    if (ddAbs > maxDdAbs) maxDdAbs = ddAbs;
    if (ddPct > maxDdPct) maxDdPct = ddPct;
    equityCurve.push({ timestamp: expSlice.timestamp, equity: Number(eqNow.toFixed(2)), drawdownPct: Number(ddPct.toFixed(4)), exposure: sharesHeld * expSlice.underlyingPrice });
  }

  const lastSpot = slices[slices.length - 1].underlyingPrice;
  const buyHoldPct = firstSpot > 0 ? Number((((lastSpot - firstSpot) / firstSpot) * 100).toFixed(2)) : 0;
  const metrics = computeReconciledMetrics(trades, startingCapital, equityCurve);

  return {
    runId: `run_${crypto.randomUUID().slice(0, 12)}`,
    engineVersion: '2.0.0',
    strategyId: 'WHEEL_INCOME',
    strategyName: contract.name,
    strategyVersion: contract.version,
    executionModel: 'WHEEL_LIFECYCLE',
    researchStatus: isSynthetic ? 'INSUFFICIENT_EVIDENCE' : 'IN_SAMPLE_ONLY',
    dataReadiness: readiness,
    isSyntheticFixture: isSynthetic,
    instrument: input.underlying,
    timeframe: '1D',
    datasetSource: isSynthetic ? 'synthetic-wheel-chain' : readiness.providerId,
    datasetChecksum: crypto.createHash('sha256').update(`${slices.length}:wheel`).digest('hex').slice(0, 16),
    ...metrics,
    endingCapital: Number((cash + sharesHeld * lastSpot).toFixed(2)),
    maxMtmDrawdownAbs: Number(maxDdAbs.toFixed(2)),
    maxMtmDrawdownPct: Number(maxDdPct.toFixed(4)),
    peakExposure: Number((sharesHeld * lastSpot).toFixed(2)),
    peakMarginUsage: startingCapital - cash,
    openPositionsAtEnd: sharesHeld > 0 ? 1 : 0,
    equityCurve,
    trades,
    assumptions: [
      'Physical equity assignment lifecycle modeled with cash reservation & adjusted cost basis.',
      `Compared against underlying Buy-and-Hold return (${buyHoldPct}%).`
    ],
    warnings: [
      ...readiness.disclosures,
      isSynthetic ? 'SYNTHETIC OPTION FIXTURE: Lifecycle transitions verified deterministically; not real profitability.' : ''
    ].filter(Boolean),
    optionsSummary: {
      structure: 'WHEEL_LIFECYCLE',
      totalPremiumCollected: Number(totalPremiumCollected.toFixed(2)),
      assignmentCount,
      expirationWins,
      payoffDiagram: [],
      wheelStateHistory: stateHistory,
      buyAndHoldReturnPct: buyHoldPct
    },
    completedAt: Date.now()
  };
}
