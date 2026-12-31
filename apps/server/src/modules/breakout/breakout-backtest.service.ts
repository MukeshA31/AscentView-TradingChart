import { ICandle } from '../market/market.service';
import type { Footprint } from '../orderflow/footprint';
import { diagonals } from '../orderflow/footprint-analytics';
import { InstrumentOrderFlowSnapshot } from '../orderflow/orderflow.types';
import { evaluateBreakoutStrategy } from './breakout-strategies';
import { BREAKOUT_STRATEGIES } from './breakout-scanner.service';
import { BreakoutSetup, BreakoutStrategyId } from './breakout.types';

export interface BacktestTradeRecord {
  entryTime: number;
  exitTime: number;
  direction: 'BULLISH' | 'BEARISH';
  entryPrice: number;
  exitPrice: number;
  stopLoss: number;
  targetPrice: number;
  outcome: 'TARGET' | 'STOP' | 'EOD';
  rMultiple: number;
  returnPct: number;
}

export interface BacktestResult {
  ok: true;
  symbol: string;
  strategyId: BreakoutStrategyId;
  strategyName: string;
  timeframe: string;
  candleCount: number;
  totalTrades: number;
  winningTrades: number;
  losingTrades: number;
  winRatePct: number;
  profitFactor: number;
  netExpectancyR: number;
  maxDrawdownPct: number;
  totalReturnPct: number;
  avgWinR: number;
  avgLossR: number;
  equityCurve: Array<{ time: number; equity: number; drawdownPct: number }>;
  trades: BacktestTradeRecord[];
  methodology: string;
}

function toICandle(raw: { t: number; o: number; h: number; l: number; c: number; v: number }): ICandle {
  return {
    timestamp: raw.t,
    open: raw.o,
    high: raw.h,
    low: raw.l,
    close: raw.c,
    volume: raw.v
  };
}

function buildBarSnapshot(setup: BreakoutSetup, bar: ICandle, prevClose: number): InstrumentOrderFlowSnapshot {
  const changePct = prevClose > 0 ? ((bar.close - prevClose) / prevClose) * 100 : 0;
  const vwap = (bar.high + bar.low + bar.close) / 3;
  const bull = bar.close >= bar.open;
  return {
    instrumentId: setup.symbol,
    symbol: setup.symbol,
    displayName: setup.displayName,
    exchange: setup.assetClass === 'indian' ? 'NSE' : setup.assetClass === 'crypto' ? 'BINANCE' : 'FX',
    assetClass: setup.assetClass,
    instrumentType: setup.instrumentType,
    sector: setup.sector,
    lastPrice: bar.close,
    previousClose: prevClose,
    open: bar.open,
    high: bar.high,
    low: bar.low,
    absChange: bar.close - prevClose,
    sessionChangePct: changePct,
    timeframeChangePct: changePct,
    volume: bar.volume,
    vwap,
    distanceFromVwapPct: vwap > 0 ? ((bar.close - vwap) / vwap) * 100 : null,
    poc: bar.close,
    buyPct: bull ? 58 : 42,
    sellPct: bull ? 42 : 58,
    volumeDelta: bull ? bar.volume * 0.16 : -bar.volume * 0.16,
    cvd: 0,
    cvdSlope: bull ? 'RISING' : 'FALLING',
    bookImbalancePct: null,
    side: bull ? 'BULL' : 'BEAR',
    movementDirection: bull ? 'UP' : 'DOWN',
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
      provider: 'BACKTEST',
      marketStatus: 'OPEN',
      isLive: false,
      isEstimatedOrderFlow: true,
      depthAvailable: false,
      openInterestAvailable: false,
      missingMetrics: [],
      lastUpdateTimestamp: bar.timestamp
    }
  };
}

function calcRvolAt(candles: ICandle[], idx: number): number | null {
  if (idx < 5) return null;
  const currentVol = candles[idx].volume;
  if (currentVol <= 0) return null;
  const lookback = candles.slice(Math.max(0, idx - 20), idx).filter(c => c.volume > 0);
  if (lookback.length === 0) return null;
  const avg = lookback.reduce((s, c) => s + c.volume, 0) / lookback.length;
  return avg > 0 ? Number((currentVol / avg).toFixed(2)) : null;
}

export function compareTradeFlow(setup:BreakoutSetup, bars:Footprint[], threshold:number, requireStack:boolean) {
  if(bars.length<22 || bars.some((b,i)=>b.symbol!==setup.symbol || b.timeframe!==setup.timeframe ||
    b.provider!=='binance'|| b.coverage!=='CLOSED' || b.lastReceipt>b.closeTime ||
    b.classifiedRatio!==1 || (i>0 && b.openTime!==bars[i-1].closeTime+1))) return null;
  const sample={...setup,candles:bars.map(b=>({t:b.openTime,o:+b.open,h:+b.high,l:+b.low,c:+b.close,v:+b.totalVolume}))};
  const compare=(filter:boolean)=>{
    const result=runChronologicalBacktest(sample,setup.strategyId,0.05,0.03,(i,direction)=>{
      const b=bars[i],sign=direction==='BULLISH'?1:-1;
      return !filter || (sign*(b.deltaPercent??0)>=threshold &&
        (!requireStack || diagonals(b).some(m=>m.stacked && m.side===(sign===1?'BUY':'SELL'))));
    });
    return {...result,profitFactor:result.trades.some(t=>t.rMultiple<0)?result.profitFactor:null,
      methodology:'Closed bar decision, next open entry, stop first, 0.05% costs and 0.03% entry slippage. In sample.'};
  };
  return {from:bars[0].openTime,to:bars.at(-1)!.closeTime,threshold,requireStack,
    baseline:compare(false),filtered:compare(true)};
}

export function runChronologicalBacktest(
  setup: BreakoutSetup,
  strategyId: BreakoutStrategyId = setup.strategyId,
  costPct = setup.exitPlan.estimatedCostPct || 0.05,
  slippagePct = 0.03,
  nextOpenFilter?: (index:number,direction:'BULLISH'|'BEARISH')=>boolean
): BacktestResult {
  const candles: ICandle[] = (setup.candles ?? []).map(toICandle);
  const meta = BREAKOUT_STRATEGIES.find(s => s.id === strategyId);
  const trades: BacktestTradeRecord[] = [];
  const equityCurve: Array<{ time: number; equity: number; drawdownPct: number }> = [];

  let equity = 100;
  let peak = 100;
  let maxDrawdownPct = 0;

  let i = Math.min(20, Math.max(0, candles.length - 1));
  if (candles.length >= 22) {
    while (i < candles.length - 1) {
      const closed = candles.slice(0, i + 1);
      const bar = closed[closed.length - 1];
      const prev = closed[closed.length - 2];
      const inst = buildBarSnapshot(setup, bar, prev.close);
      const rvol = calcRvolAt(candles, i);
      const evalRes = evaluateBreakoutStrategy(strategyId, closed, inst, rvol);

      if (!evalRes.matched || (nextOpenFilter && !nextOpenFilter(i,evalRes.direction))) {
        i += 1;
        continue;
      }

      const dir = evalRes.direction;
      const slipFactor = slippagePct / 100;
      const entryBar=nextOpenFilter?candles[i+1]:bar;
      const rawEntry = (nextOpenFilter?entryBar.open:bar.close) * (dir === 'BULLISH' ? 1 + slipFactor : 1 - slipFactor);
      const risk = Math.max(Math.abs(rawEntry - evalRes.stopLoss), rawEntry * 0.0015);
      const stopLoss = dir === 'BULLISH' ? Math.min(evalRes.stopLoss, rawEntry - risk) : Math.max(evalRes.stopLoss, rawEntry + risk);
      const target = dir === 'BULLISH' ? Math.max(evalRes.target1, rawEntry + risk * 1.2) : Math.min(evalRes.target1, rawEntry - risk * 1.2);

      let exitIdx = candles.length - 1;
      let exitPrice = candles[exitIdx].close;
      let outcome: 'TARGET' | 'STOP' | 'EOD' = 'EOD';

      for (let j = i + 1; j < candles.length; j += 1) {
        const fwd = candles[j];
        if (dir === 'BULLISH') {
          if (fwd.low <= stopLoss) {
            exitIdx = j;
            exitPrice = stopLoss;
            outcome = 'STOP';
            break;
          }
          if (fwd.high >= target) {
            exitIdx = j;
            exitPrice = target;
            outcome = 'TARGET';
            break;
          }
        } else {
          if (fwd.high >= stopLoss) {
            exitIdx = j;
            exitPrice = stopLoss;
            outcome = 'STOP';
            break;
          }
          if (fwd.low <= target) {
            exitIdx = j;
            exitPrice = target;
            outcome = 'TARGET';
            break;
          }
        }
      }

      const grossReturnPct = dir === 'BULLISH'
        ? ((exitPrice - rawEntry) / rawEntry) * 100
        : ((rawEntry - exitPrice) / rawEntry) * 100;
      const netReturnPct = grossReturnPct - costPct;
      const rMultiple = (dir === 'BULLISH' ? exitPrice - rawEntry : rawEntry - exitPrice) / risk - (costPct / 100) * (rawEntry / risk);

      equity = Math.max(1, equity * (1 + netReturnPct / 100));
      if (equity > peak) peak = equity;
      const dd = peak > 0 ? ((peak - equity) / peak) * 100 : 0;
      if (dd > maxDrawdownPct) maxDrawdownPct = dd;

      trades.push({
        entryTime: entryBar.timestamp,
        exitTime: candles[exitIdx].timestamp,
        direction: dir,
        entryPrice: Number(rawEntry.toFixed(4)),
        exitPrice: Number(exitPrice.toFixed(4)),
        stopLoss: Number(stopLoss.toFixed(4)),
        targetPrice: Number(target.toFixed(4)),
        outcome,
        rMultiple: Number(rMultiple.toFixed(2)),
        returnPct: Number(netReturnPct.toFixed(2))
      });

      equityCurve.push({
        time: candles[exitIdx].timestamp,
        equity: Number(equity.toFixed(2)),
        drawdownPct: Number(dd.toFixed(2))
      });

      i = exitIdx + 1;
    }
  }

  const wins = trades.filter(t => t.rMultiple > 0);
  const losses = trades.filter(t => t.rMultiple <= 0);
  const grossWinR = wins.reduce((s, t) => s + t.rMultiple, 0);
  const grossLossR = Math.abs(losses.reduce((s, t) => s + t.rMultiple, 0));
  const totalTrades = trades.length;

  return {
    ok: true,
    symbol: setup.symbol,
    strategyId,
    strategyName: meta?.name ?? strategyId,
    timeframe: setup.timeframe,
    candleCount: candles.length,
    totalTrades,
    winningTrades: wins.length,
    losingTrades: losses.length,
    winRatePct: totalTrades > 0 ? Number(((wins.length / totalTrades) * 100).toFixed(1)) : 0,
    profitFactor: grossLossR > 0 ? Number((grossWinR / grossLossR).toFixed(2)) : grossWinR > 0 ? 9.99 : 0,
    netExpectancyR: totalTrades > 0 ? Number(((grossWinR - grossLossR) / totalTrades).toFixed(2)) : 0,
    maxDrawdownPct: Number(maxDrawdownPct.toFixed(2)),
    totalReturnPct: Number((equity - 100).toFixed(2)),
    avgWinR: wins.length > 0 ? Number((grossWinR / wins.length).toFixed(2)) : 0,
    avgLossR: losses.length > 0 ? Number((-grossLossR / losses.length).toFixed(2)) : 0,
    equityCurve,
    trades,
    methodology: 'Chronological closed-candle walk-forward backtest (no look-ahead bias; conservative stop-first ordering; slippage & brokerage cost deducted).'
  };
}

export function compareAllStrategiesOnSetup(setup: BreakoutSetup, costPct?: number) {
  const rows = BREAKOUT_STRATEGIES.map(s => {
    const res = runChronologicalBacktest(setup, s.id, costPct);
    return {
      strategyId: s.id,
      strategyName: s.name,
      totalTrades: res.totalTrades,
      winRatePct: res.winRatePct,
      profitFactor: res.profitFactor,
      netExpectancyR: res.netExpectancyR,
      maxDrawdownPct: res.maxDrawdownPct,
      totalReturnPct: res.totalReturnPct
    };
  }).sort((a, b) => b.netExpectancyR - a.netExpectancyR || b.totalTrades - a.totalTrades);

  return {
    ok: true,
    symbol: setup.symbol,
    timeframe: setup.timeframe,
    candleCount: setup.candles.length,
    results: rows
  };
}
