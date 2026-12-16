import path from 'path';
import { ICandle, getCandlesWithLiveFallback } from '../market/market.service';
import { ILiveQuoteSnapshot, fetchLiveQuoteOnly } from '../market/live-market-feed';

export interface OrderFlowMetrics {
  symbol: string;
  timeframe: string;
  lastPrice: number;
  vwap: number;
  poc: number;
  buyPct: number;
  sellPct: number;
  cvd: number;
  deltaLastBar: number;
  depthAvailable: boolean;
  source: 'live' | 'demo';
  timestamp: number;
}

export interface OrderBlockCandidate {
  id: string;
  symbol: string;
  type: 'BULLISH_OB' | 'BEARISH_OB';
  zoneLow: number;
  zoneHigh: number;
  midPrice: number;
  distancePct: number;
  inZone: boolean;
  approaching: boolean;
  strengthScore: number;
  volumeRatio: number;
  createdAt: number;
}

export interface RankedSymbolOrderFlow {
  rank: number;
  symbol: string;
  score: number;
  bias: 'BULLISH' | 'BEARISH' | 'NEUTRAL';
  metrics: OrderFlowMetrics;
  topOrderBlock: OrderBlockCandidate | null;
  orderBlocks: OrderBlockCandidate[];
}

export interface OrderBlockSignal {
  id: string;
  symbol: string;
  timeframe: string;
  signalType: 'IN_ZONE' | 'APPROACHING' | 'CVD_DIVERGENCE';
  bias: 'BULLISH' | 'BEARISH';
  price: number;
  zoneLow: number;
  zoneHigh: number;
  score: number;
  buyPct: number;
  cvd: number;
  message: string;
  timestamp: number;
  source: 'live' | 'demo';
}

export interface OrderFlowRuleConfig {
  id?: string;
  userId?: string;
  topN: number;
  minAgree: number;
  obProximityPct: number;
  cooldownMinutes: number;
  minPrice: number;
  watchlist: string[];
  updatedAt?: number;
}

export const DEFAULT_ORDERFLOW_RULES: OrderFlowRuleConfig = {
  topN: 5,
  minAgree: 4,
  obProximityPct: 0.5,
  cooldownMinutes: 20,
  minPrice: 0,
  watchlist: ['FX:XAUUSD', 'BINANCE:BTCUSDT', 'NASDAQ:AAPL', 'NSE:RELIANCE', 'NSE:NIFTY']
};

export function computeOrderFlowMetrics(
  symbol: string,
  timeframe: string,
  candles: ICandle[],
  quote?: ILiveQuoteSnapshot | null,
  source: 'live' | 'demo' = 'live'
): OrderFlowMetrics {
  if (!candles || candles.length === 0) {
    const fallbackPrice = quote?.price ?? 0;
    return {
      symbol,
      timeframe,
      lastPrice: fallbackPrice,
      vwap: fallbackPrice,
      poc: fallbackPrice,
      buyPct: 50,
      sellPct: 50,
      cvd: 0,
      deltaLastBar: 0,
      depthAvailable: false,
      source,
      timestamp: Date.now()
    };
  }

  let pvSum = 0;
  let volSum = 0;
  let cvd = 0;
  let totalBuyVol = 0;
  let totalSellVol = 0;
  let deltaLastBar = 0;

  // Volume-at-price histogram for POC
  const priceBuckets = new Map<number, number>();
  const lastClose = quote?.price ?? candles[candles.length - 1].close;
  const bucketStep = Math.max(lastClose * 0.0005, 0.01);

  for (let i = 0; i < candles.length; i++) {
    const c = candles[i];
    const vol = Math.max(c.volume || 1, 1);
    const typical = (c.high + c.low + c.close) / 3;
    pvSum += typical * vol;
    volSum += vol;

    const bucket = Math.round(typical / bucketStep) * bucketStep;
    priceBuckets.set(bucket, (priceBuckets.get(bucket) ?? 0) + vol);

    // Aggressor volume approximation (gracefully handles absence of 5-level depth)
    const range = Math.max(c.high - c.low, 1e-8);
    const closePos = (c.close - c.low) / range; // 0..1
    const buyRatio = Math.min(0.95, Math.max(0.05, closePos));
    const buyVol = vol * buyRatio;
    const sellVol = vol - buyVol;
    const delta = buyVol - sellVol;
    cvd += delta;
    totalBuyVol += buyVol;
    totalSellVol += sellVol;
    if (i === candles.length - 1) {
      deltaLastBar = delta;
    }
  }

  let poc = lastClose;
  let maxBucketVol = -1;
  for (const [price, bVol] of priceBuckets.entries()) {
    if (bVol > maxBucketVol) {
      maxBucketVol = bVol;
      poc = price;
    }
  }

  const vwap = volSum > 0 ? pvSum / volSum : lastClose;
  const totalVol = totalBuyVol + totalSellVol;
  const buyPct = totalVol > 0 ? Number(((totalBuyVol / totalVol) * 100).toFixed(2)) : 50;
  const sellPct = Number((100 - buyPct).toFixed(2));

  return {
    symbol,
    timeframe,
    lastPrice: Number(lastClose.toFixed(4)),
    vwap: Number(vwap.toFixed(4)),
    poc: Number(poc.toFixed(4)),
    buyPct,
    sellPct,
    cvd: Number(cvd.toFixed(2)),
    deltaLastBar: Number(deltaLastBar.toFixed(2)),
    depthAvailable: false,
    source,
    timestamp: Date.now()
  };
}

export function detectAndRankOrderBlocks(
  symbol: string,
  candles: ICandle[],
  lastPrice: number,
  proximityPct = 0.5
): OrderBlockCandidate[] {
  if (!candles || candles.length < 5) return [];

  const avgVol = candles.reduce((acc, c) => acc + (c.volume || 1), 0) / candles.length;
  const candidates: OrderBlockCandidate[] = [];

  for (let i = 1; i < candles.length - 2; i++) {
    const prev = candles[i];
    const next = candles[i + 1];
    const follow = candles[i + 2];

    const prevBearish = prev.close < prev.open;
    const nextBullish = next.close > next.open;
    const prevBullish = prev.close > prev.open;
    const nextBearish = next.close < next.open;

    const volRatio = Number(((next.volume || 1) / Math.max(avgVol, 1)).toFixed(2));

    // Bullish Order Block: last bearish candle before strong bullish displacement
    if (prevBearish && nextBullish && follow.close > prev.high && volRatio >= 1.1) {
      const zoneLow = Math.min(prev.low, prev.close);
      const zoneHigh = Math.max(prev.open, prev.high);
      const midPrice = (zoneLow + zoneHigh) / 2;
      const distancePct = Number((Math.abs(lastPrice - midPrice) / Math.max(lastPrice, 1e-8) * 100).toFixed(3));
      const inZone = lastPrice >= zoneLow && lastPrice <= zoneHigh;
      const approaching = !inZone && distancePct <= proximityPct;
      const strengthScore = Number(Math.min(100, 45 + volRatio * 18 + (inZone ? 20 : approaching ? 10 : 0)).toFixed(1));

      candidates.push({
        id: `${symbol}-bull-${prev.timestamp}`,
        symbol,
        type: 'BULLISH_OB',
        zoneLow: Number(zoneLow.toFixed(4)),
        zoneHigh: Number(zoneHigh.toFixed(4)),
        midPrice: Number(midPrice.toFixed(4)),
        distancePct,
        inZone,
        approaching,
        strengthScore,
        volumeRatio: volRatio,
        createdAt: prev.timestamp
      });
    }

    // Bearish Order Block: last bullish candle before strong bearish displacement
    if (prevBullish && nextBearish && follow.close < prev.low && volRatio >= 1.1) {
      const zoneLow = Math.min(prev.open, prev.low);
      const zoneHigh = Math.max(prev.high, prev.close);
      const midPrice = (zoneLow + zoneHigh) / 2;
      const distancePct = Number((Math.abs(lastPrice - midPrice) / Math.max(lastPrice, 1e-8) * 100).toFixed(3));
      const inZone = lastPrice >= zoneLow && lastPrice <= zoneHigh;
      const approaching = !inZone && distancePct <= proximityPct;
      const strengthScore = Number(Math.min(100, 45 + volRatio * 18 + (inZone ? 20 : approaching ? 10 : 0)).toFixed(1));

      candidates.push({
        id: `${symbol}-bear-${prev.timestamp}`,
        symbol,
        type: 'BEARISH_OB',
        zoneLow: Number(zoneLow.toFixed(4)),
        zoneHigh: Number(zoneHigh.toFixed(4)),
        midPrice: Number(midPrice.toFixed(4)),
        distancePct,
        inZone,
        approaching,
        strengthScore,
        volumeRatio: volRatio,
        createdAt: prev.timestamp
      });
    }
  }

  return candidates
    .sort((a, b) => b.strengthScore - a.strengthScore || a.distancePct - b.distancePct)
    .slice(0, 6);
}

export function loadDemoFixtureCandles(symbol: string): ICandle[] {
  try {
    const fixturePath = path.resolve(__dirname, '../orderflow/vendor/sample-fixture.js');
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const fixture = require(fixturePath);
    const raw = Array.isArray(fixture?.candles) ? fixture.candles : Array.isArray(fixture) ? fixture : [];
    if (raw.length > 0) {
      return raw.map((c: any, idx: number) => ({
        timestamp: Number(c.timestamp ?? c.time ?? Date.now() - (raw.length - idx) * 60_000),
        open: Number(c.open ?? c.o ?? 100),
        high: Number(c.high ?? c.h ?? 101),
        low: Number(c.low ?? c.l ?? 99),
        close: Number(c.close ?? c.c ?? 100.5),
        volume: Number(c.volume ?? c.v ?? 1000)
      }));
    }
  } catch {
    // fallback synthetic demo candles if fixture shape differs
  }
  const base = symbol.includes('XAU') ? 2650 : symbol.includes('BTC') ? 95000 : 180;
  const now = Date.now();
  return Array.from({ length: 40 }, (_, i) => {
    const drift = Math.sin(i / 4) * (base * 0.003);
    const open = base + drift;
    const close = open + (i % 3 === 0 ? -1 : 1) * (base * 0.0015);
    return {
      timestamp: now - (40 - i) * 300_000,
      open,
      high: Math.max(open, close) + base * 0.001,
      low: Math.min(open, close) - base * 0.001,
      close,
      volume: 1000 + (i % 5) * 350
    };
  });
}

export async function rankOrderFlowSymbols(
  symbols: string[],
  timeframe = '15m',
  rules: OrderFlowRuleConfig = DEFAULT_ORDERFLOW_RULES,
  mode: 'live' | 'demo' = 'live'
): Promise<{ rankings: RankedSymbolOrderFlow[]; signals: OrderBlockSignal[] }> {
  const results: RankedSymbolOrderFlow[] = [];
  const signals: OrderBlockSignal[] = [];

  for (const symbol of symbols) {
    let candles: ICandle[] = [];
    let quote: ILiveQuoteSnapshot | null = null;
    let source: 'live' | 'demo' = mode;

    if (mode === 'live') {
      try {
        const res = await getCandlesWithLiveFallback(symbol, timeframe, 120);
        candles = res.candles;
        quote = await fetchLiveQuoteOnly(symbol);
      } catch {
        candles = [];
      }
    }

    if (candles.length === 0) {
      candles = loadDemoFixtureCandles(symbol);
      source = 'demo';
    }

    const metrics = computeOrderFlowMetrics(symbol, timeframe, candles, quote, source);
    if (metrics.lastPrice < rules.minPrice) continue;

    const orderBlocks = detectAndRankOrderBlocks(symbol, candles, metrics.lastPrice, rules.obProximityPct);
    const topOrderBlock = orderBlocks[0] ?? null;

    const bias: 'BULLISH' | 'BEARISH' | 'NEUTRAL' =
      metrics.buyPct >= 54 && metrics.lastPrice >= metrics.vwap
        ? 'BULLISH'
        : metrics.buyPct <= 46 && metrics.lastPrice <= metrics.vwap
          ? 'BEARISH'
          : 'NEUTRAL';

    const score = Number(
      (
        (topOrderBlock ? topOrderBlock.strengthScore * 0.6 : 25) +
        Math.abs(metrics.buyPct - 50) * 1.2 +
        (bias !== 'NEUTRAL' ? 12 : 0)
      ).toFixed(1)
    );

    results.push({
      rank: 0,
      symbol,
      score,
      bias,
      metrics,
      topOrderBlock,
      orderBlocks
    });

    if (topOrderBlock && (topOrderBlock.inZone || topOrderBlock.approaching)) {
      signals.push({
        id: `sig-${symbol}-${topOrderBlock.id}`,
        symbol,
        timeframe,
        signalType: topOrderBlock.inZone ? 'IN_ZONE' : 'APPROACHING',
        bias: topOrderBlock.type === 'BULLISH_OB' ? 'BULLISH' : 'BEARISH',
        price: metrics.lastPrice,
        zoneLow: topOrderBlock.zoneLow,
        zoneHigh: topOrderBlock.zoneHigh,
        score,
        buyPct: metrics.buyPct,
        cvd: metrics.cvd,
        message: `${symbol} ${topOrderBlock.inZone ? 'IN' : 'APPROACHING'} ${topOrderBlock.type} [${topOrderBlock.zoneLow} - ${topOrderBlock.zoneHigh}] (Buy ${metrics.buyPct}%)`,
        timestamp: Date.now(),
        source
      });
    }
  }

  results.sort((a, b) => b.score - a.score);
  results.forEach((r, idx) => { r.rank = idx + 1; });

  return {
    rankings: results.slice(0, rules.topN),
    signals: signals.sort((a, b) => b.score - a.score)
  };
}
