import { INSTRUMENT_CATALOG, INormalizedInstrument } from '../market/instrument.catalog';
import { getCandlesWithLiveFallback, ICandle } from '../market/market.service';
import {
  AssetClassTab,
  InstrumentOrderFlowSnapshot,
  MarketBreadthSummary,
  OrderBlockZone,
  OrderFlowSnapshotResponse,
  OrderFlowSortMode,
  OrderFlowTimeframe,
  SectorFlowSummary
} from './orderflow.types';

const SECTOR_MAP: Record<string, string> = {
  RELIANCE: 'Oil & Gas',
  ONGC: 'Oil & Gas',
  TCS: 'IT',
  INFY: 'IT',
  WIPRO: 'IT',
  HCLTECH: 'IT',
  HDFCBANK: 'Private Banks',
  ICICIBANK: 'Private Banks',
  AXISBANK: 'Private Banks',
  KOTAKBANK: 'Private Banks',
  SBIN: 'PSU Banks',
  BANKBARODA: 'PSU Banks',
  PNB: 'PSU Banks',
  BAJFINANCE: 'NBFC',
  TATAMOTORS: 'Auto',
  MARUTI: 'Auto',
  M_M: 'Auto',
  TATASTEEL: 'Metals',
  HINDALCO: 'Metals',
  LT: 'Infrastructure',
  SUNPHARMA: 'Pharma',
  DRREDDY: 'Pharma',
  BHARTIARTL: 'Telecom',
  ITC: 'FMCG',
  HINDUNILVR: 'FMCG',
  NIFTY: 'Index',
  BANKNIFTY: 'Index'
};

function inferSector(inst: INormalizedInstrument, assetClass: AssetClassTab): string {
  if (assetClass === 'crypto') return inst.market || 'Spot Crypto';
  if (assetClass === 'forex') {
    if (inst.ticker.includes('XAU') || inst.ticker.includes('XAG')) return 'Metals';
    return 'FX Pairs';
  }
  const clean = inst.ticker.replace(/^NSE:|^BSE:/, '').toUpperCase();
  return SECTOR_MAP[clean] ?? (inst.assetType === 'index' ? 'Index' : 'Other');
}

export function getInstrumentsForAssetClass(
  assetClass: AssetClassTab,
  instrumentType: 'all' | 'stock' | 'index' | 'futures' | 'options' | 'fund' = 'all'
): INormalizedInstrument[] {
  return INSTRUMENT_CATALOG.filter(inst => {
    if (assetClass === 'indian') {
      const isIndianVenue = inst.exchangeCode === 'NSE' || inst.exchangeCode === 'BSE' || inst.country === 'IN';
      if (!isIndianVenue) return false;
      // Exclude forex and government bonds from Indian Stocks universe
      if (inst.assetType === 'forex' || inst.assetType === 'bond') return false;
      if (instrumentType !== 'all' && inst.assetType !== instrumentType) return false;
      return true;
    }
    if (assetClass === 'crypto') return inst.assetType === 'crypto';
    return inst.assetType === 'forex';
  });
}

function p90(values: number[], floor: number): number {
  if (values.length === 0) return floor;
  const sorted = [...values].map(v => Math.abs(v)).sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.floor(sorted.length * 0.9));
  return Math.max(floor, sorted[idx] || floor);
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function detectOrderBlocksWithRules(symbol: string, candles: ICandle[], lastPrice: number): OrderBlockZone[] {
  if (candles.length < 20) return [];
  const zones: OrderBlockZone[] = [];

  for (let i = 14; i < candles.length - 2; i++) {
    const ob = candles[i];
    // Trailing 14-candle avg range (no lookahead)
    let rangeSum = 0;
    for (let k = i - 14; k < i; k++) {
      rangeSum += Math.max(candles[k].high - candles[k].low, 1e-8);
    }
    const atr = rangeSum / 14;
    if (atr <= 0) continue;

    // Prior 7-candle extreme
    let priorHigh = -Infinity;
    let priorLow = Infinity;
    for (let k = Math.max(0, i - 7); k < i; k++) {
      priorHigh = Math.max(priorHigh, candles[k].high);
      priorLow = Math.min(priorLow, candles[k].low);
    }

    const impulseSlice = candles.slice(i + 1, Math.min(candles.length - 1, i + 4));
    if (impulseSlice.length === 0) continue;

    const maxClose = Math.max(...impulseSlice.map(c => c.close));
    const minClose = Math.min(...impulseSlice.map(c => c.close));
    const zoneSize = Math.max(ob.high - ob.low, 1e-8);
    if (zoneSize >= 2.5 * atr) continue; // OB_RULES: drop zones >= 2.5 ATR

    const bullImpulseAtr = (maxClose - ob.low) / atr;
    const bearImpulseAtr = (ob.high - minClose) / atr;

    if (ob.close < ob.open && maxClose > priorHigh && bullImpulseAtr >= 1.8) {
      const zoneLow = ob.low;
      const zoneHigh = ob.high;
      const midPrice = (zoneLow + zoneHigh) / 2;
      const distPct = Number(((Math.abs(lastPrice - midPrice) / Math.max(lastPrice, 1e-8)) * 100).toFixed(3));
      if (distPct > 1.5) continue;

      const inZone = lastPrice >= zoneLow && lastPrice <= zoneHigh;
      const mitigated = candles.slice(i + 2, candles.length - 1).some(c => c.close < zoneLow);
      const status = mitigated ? 'MITIGATED' : inZone ? 'IN_ZONE' : 'UNTESTED';
      const barsSince = candles.length - 1 - i;
      const freshnessBonus = barsSince <= 5 ? 25 : barsSince <= 20 ? 15 : 5;
      const strPenalty = bullImpulseAtr >= 5 ? -15 : 10;
      const qualityScore = clamp(Math.round(50 + freshnessBonus + strPenalty + (inZone ? 15 : 0)), 0, 100);

      zones.push({
        id: `${symbol}-bull-${ob.timestamp}`,
        symbol,
        direction: 'BULLISH',
        zoneLow: Number(zoneLow.toFixed(4)),
        zoneHigh: Number(zoneHigh.toFixed(4)),
        midPrice: Number(midPrice.toFixed(4)),
        invalidationLevel: Number((zoneLow - 0.5 * atr).toFixed(4)),
        distancePct: distPct,
        status,
        qualityScore,
        impulseStrengthAtr: Number(bullImpulseAtr.toFixed(2)),
        createdAt: ob.timestamp
      });
    }

    if (ob.close > ob.open && minClose < priorLow && bearImpulseAtr >= 1.8) {
      const zoneLow = ob.low;
      const zoneHigh = ob.high;
      const midPrice = (zoneLow + zoneHigh) / 2;
      const distPct = Number(((Math.abs(lastPrice - midPrice) / Math.max(lastPrice, 1e-8)) * 100).toFixed(3));
      if (distPct > 1.5) continue;

      const inZone = lastPrice >= zoneLow && lastPrice <= zoneHigh;
      const mitigated = candles.slice(i + 2, candles.length - 1).some(c => c.close > zoneHigh);
      const status = mitigated ? 'MITIGATED' : inZone ? 'IN_ZONE' : 'UNTESTED';
      const barsSince = candles.length - 1 - i;
      const freshnessBonus = barsSince <= 5 ? 25 : barsSince <= 20 ? 15 : 5;
      const strPenalty = bearImpulseAtr >= 5 ? -15 : 10;
      const qualityScore = clamp(Math.round(50 + freshnessBonus + strPenalty + (inZone ? 15 : 0)), 0, 100);

      zones.push({
        id: `${symbol}-bear-${ob.timestamp}`,
        symbol,
        direction: 'BEARISH',
        zoneLow: Number(zoneLow.toFixed(4)),
        zoneHigh: Number(zoneHigh.toFixed(4)),
        midPrice: Number(midPrice.toFixed(4)),
        invalidationLevel: Number((zoneHigh + 0.5 * atr).toFixed(4)),
        distancePct: distPct,
        status,
        qualityScore,
        impulseStrengthAtr: Number(bearImpulseAtr.toFixed(2)),
        createdAt: ob.timestamp
      });
    }
  }

  return zones
    .filter(z => z.status !== 'MITIGATED')
    .sort((a, b) => b.qualityScore - a.qualityScore || a.distancePct - b.distancePct)
    .slice(0, 4);
}

const snapshotCache = new Map<string, { ts: number; data: OrderFlowSnapshotResponse }>();
let snapshotVersion = 1;

export async function buildOrderFlowSnapshot(params: {
  assetClass: AssetClassTab;
  instrumentType?: 'all' | 'stock' | 'index' | 'futures' | 'options' | 'fund';
  timeframe: OrderFlowTimeframe;
  sortMode: OrderFlowSortMode;
  sector?: string;
  search?: string;
  topN?: number;
}): Promise<OrderFlowSnapshotResponse> {
  const { assetClass, instrumentType = 'all', timeframe, sortMode, sector, search, topN = 3 } = params;
  const cacheKey = `${assetClass}:${instrumentType}:${timeframe}`;
  const cached = snapshotCache.get(cacheKey);

  let baseInstruments: InstrumentOrderFlowSnapshot[];
  if (cached && Date.now() - cached.ts < 4000) {
    baseInstruments = cached.data.instruments;
  } else {
    const catalog = getInstrumentsForAssetClass(assetClass, instrumentType);
    const rawItems = await Promise.all(
      catalog.map(async inst => {
        const res = await getCandlesWithLiveFallback(inst.symbol, timeframe, 80);
        const candles = res.candles;
        const last = candles[candles.length - 1];
        const first = candles[0];
        const prev = candles.length > 1 ? candles[candles.length - 2] : first;

        const lastPrice = last?.close ?? inst.basePrice;
        const previousClose = first?.open ?? inst.basePrice;
        const absChange = Number((lastPrice - previousClose).toFixed(4));
        const sessionChangePct = previousClose > 0 ? Number((((lastPrice - previousClose) / previousClose) * 100).toFixed(2)) : 0;
        const timeframeChangePct = prev?.open > 0 ? Number((((lastPrice - prev.open) / prev.open) * 100).toFixed(2)) : 0;

        let pvSum = 0;
        let volSum = 0;
        let buyVol = 0;
        let sellVol = 0;
        let cvd = 0;
        const buckets = new Map<number, number>();
        const step = Math.max(lastPrice * 0.0005, 0.01);

        for (const c of candles) {
          const vol = Math.max(c.volume || 0, 0);
          const typical = (c.high + c.low + c.close) / 3;
          pvSum += typical * vol;
          volSum += vol;
          const b = Math.round(typical / step) * step;
          buckets.set(b, (buckets.get(b) ?? 0) + vol);

          const range = Math.max(c.high - c.low, 1e-8);
          const buyRatio = clamp((c.close - c.low) / range, 0.05, 0.95);
          const bv = vol * buyRatio;
          const sv = vol - bv;
          buyVol += bv;
          sellVol += sv;
          cvd += bv - sv;
        }

        const vwap = volSum > 0 ? Number((pvSum / volSum).toFixed(4)) : null;
        let poc: number | null = null;
        let maxB = -1;
        for (const [p, v] of buckets.entries()) {
          if (v > maxB) { maxB = v; poc = Number(p.toFixed(4)); }
        }

        const isForex = assetClass === 'forex';
        const buyPct = !isForex && volSum > 0 ? Number(((buyVol / volSum) * 100).toFixed(2)) : null;
        const sellPct = buyPct !== null ? Number((100 - buyPct).toFixed(2)) : null;
        const cvdVal = !isForex && volSum > 0 ? Number(cvd.toFixed(2)) : null;

        // 5-signal confluence (dropping missing inputs instead of counting them bearish)
        let bullCount = 0;
        let bearCount = 0;
        let n = 0;
        const supporting: string[] = [];
        const conflicting: string[] = [];

        if (vwap !== null) {
          n++;
          const distPct = ((lastPrice - vwap) / Math.max(vwap, 1e-8)) * 100;
          if (distPct > 0.03) { bullCount++; supporting.push('Price > VWAP'); }
          else if (distPct < -0.03) { bearCount++; conflicting.push('Price < VWAP'); }
        }
        if (poc !== null) {
          n++;
          const distPct = ((lastPrice - poc) / Math.max(poc, 1e-8)) * 100;
          if (distPct > 0.03) { bullCount++; supporting.push('Price > POC'); }
          else if (distPct < -0.03) { bearCount++; conflicting.push('Price < POC'); }
        }
        if (buyPct !== null) {
          n++;
          if (buyPct > 51) { bullCount++; supporting.push(`Buy ${buyPct}%`); }
          else if (buyPct < 49) { bearCount++; conflicting.push(`Sell ${sellPct}%`); }
        }
        if (cvdVal !== null && volSum > 0) {
          n++;
          if (cvdVal > volSum * 0.001) { bullCount++; supporting.push('CVD > 0'); }
          else if (cvdVal < -volSum * 0.001) { bearCount++; conflicting.push('CVD < 0'); }
        }

        const scoreDiff = bullCount - bearCount;
        const side: 'BULL' | 'BEAR' | 'FLAT' = scoreDiff > 0 ? 'BULL' : scoreDiff < 0 ? 'BEAR' : 'FLAT';
        const agreeCount = side === 'BULL' ? bullCount : side === 'BEAR' ? bearCount : 0;

        const orderBlocks = detectOrderBlocksWithRules(inst.symbol, candles, lastPrice);
        const topOrderBlock = orderBlocks.find(ob =>
          (side === 'BULL' && ob.direction === 'BULLISH') ||
          (side === 'BEAR' && ob.direction === 'BEARISH')
        ) ?? orderBlocks[0] ?? null;

        const support1 = topOrderBlock ? topOrderBlock.zoneLow : Number((lastPrice * 0.992).toFixed(4));
        const support2 = topOrderBlock ? topOrderBlock.invalidationLevel : Number((lastPrice * 0.985).toFixed(4));
        const resistance1 = Number((Math.max(lastPrice, ...candles.slice(-14).map(c => c.high))).toFixed(4));
        const resistance2 = Number((resistance1 * 1.008).toFixed(4));

        const risk = Math.abs(lastPrice - support2);
        const reward = Math.abs(resistance1 - lastPrice);
        const riskRewardRatio = risk > 0 ? Number((reward / risk).toFixed(2)) : null;

        const trajectory = candles.slice(-30).map(c => ({
          t: c.timestamp,
          close: c.close,
          pct: previousClose > 0 ? Number((((c.close - previousClose) / previousClose) * 100).toFixed(2)) : 0
        }));

        return {
          instrumentId: inst.id,
          symbol: inst.symbol,
          displayName: inst.name,
          exchange: inst.exchangeCode,
          assetClass,
          instrumentType: inst.assetType,
          sector: inferSector(inst, assetClass),
          lastPrice: Number(lastPrice.toFixed(4)),
          previousClose: Number(previousClose.toFixed(4)),
          open: Number((last?.open ?? lastPrice).toFixed(4)),
          high: Number((last?.high ?? lastPrice).toFixed(4)),
          low: Number((last?.low ?? lastPrice).toFixed(4)),
          absChange,
          sessionChangePct,
          timeframeChangePct,
          volume: volSum,
          vwap,
          distanceFromVwapPct: vwap ? Number((((lastPrice - vwap) / vwap) * 100).toFixed(2)) : null,
          poc,
          buyPct,
          sellPct,
          volumeDelta: cvdVal,
          cvd: cvdVal,
          cvdSlope: cvdVal === null ? 'N/A' : cvdVal > 0 ? 'RISING' : cvdVal < 0 ? 'FALLING' : 'FLAT',
          bookImbalancePct: null,
          side,
          movementDirection: sessionChangePct > 0.02 ? 'UP' : sessionChangePct < -0.02 ? 'DOWN' : 'FLAT',
          agreeCount,
          maxChecks: Math.max(n, 1),
          strengthScore: 0,
          setupScore: 0,
          scoreBreakdown: { flowPts: 0, momentumPts: 0, obPts: 0 },
          topOrderBlock,
          orderBlocks,
          support1,
          support2,
          resistance1,
          resistance2,
          invalidationLevel: topOrderBlock?.invalidationLevel ?? support2,
          riskRewardRatio,
          supportingConditions: supporting,
          conflictingConditions: conflicting,
          trajectory,
          dataQuality: {
            provider: res.source ?? inst.providerId,
            marketStatus: inst.status === 'closed' ? 'CLOSED' : 'OPEN',
            isLive: res.source !== 'simulated',
            isEstimatedOrderFlow: true,
            depthAvailable: false,
            openInterestAvailable: false,
            missingMetrics: isForex
              ? ['Global FX Order Book', 'Exchange CVD', 'Open Interest']
              : ['5-Level Book Imbalance', 'Open Interest'],
            lastUpdateTimestamp: Date.now()
          }
        } as InstrumentOrderFlowSnapshot;
      })
    );

    // P90 normalization across universe
    const p90Buy = p90(rawItems.map(i => (i.buyPct ?? 50) - 50), 5);
    const p90Cvd = p90(rawItems.map(i => i.cvd ?? 0), 100);
    const p90Vwap = p90(rawItems.map(i => i.distanceFromVwapPct ?? 0), 0.25);

    for (const item of rawItems) {
      const dir = item.side === 'BULL' ? 1 : item.side === 'BEAR' ? -1 : 0;
      const confluencePts = (item.agreeCount / item.maxChecks) * 40;
      if (dir === 0) {
        item.strengthScore = Math.round(confluencePts);
      } else {
        const buyPts = item.buyPct !== null ? clamp(((item.buyPct - 50) * dir) / p90Buy, 0, 1) * 20 : 10;
        const cvdPts = item.cvd !== null ? clamp((item.cvd * dir) / p90Cvd, 0, 1) * 15 : 7.5;
        const depthPts = 5; // neutral when 5-level depth unavailable
        const vwapPts = item.distanceFromVwapPct !== null ? clamp((item.distanceFromVwapPct * dir) / p90Vwap, 0, 1) * 15 : 7.5;
        item.strengthScore = Math.round(confluencePts + buyPts + cvdPts + depthPts + vwapPts);
      }

      const flowPts = Number((clamp(item.strengthScore, 0, 100) * 0.6).toFixed(1));
      const momPts = Number((Math.min(1, Math.abs(item.sessionChangePct) / 5) * 20).toFixed(1));
      let obPts = 0;
      if (item.topOrderBlock) {
        if (item.topOrderBlock.status === 'IN_ZONE' || item.topOrderBlock.distancePct === 0) obPts = 20;
        else if (item.topOrderBlock.distancePct <= 0.5) obPts = 15;
        else if (item.topOrderBlock.distancePct <= 1.5) obPts = 10;
        else obPts = 5;
      }
      item.scoreBreakdown = { flowPts, momentumPts: momPts, obPts };
      item.setupScore = Number((flowPts + momPts + obPts).toFixed(1));
    }

    baseInstruments = rawItems;
    snapshotVersion++;
  }

  let filtered = baseInstruments;
  if (sector && sector !== 'ALL') {
    filtered = filtered.filter(i => i.sector === sector);
  }
  if (search && search.trim()) {
    const q = search.trim().toLowerCase();
    filtered = filtered.filter(i =>
      i.symbol.toLowerCase().includes(q) ||
      i.displayName.toLowerCase().includes(q) ||
      i.sector.toLowerCase().includes(q)
    );
  }

  const sorted = [...filtered].sort((a, b) => {
    if (sortMode === 'SETUP_SCORE') return b.setupScore - a.setupScore || b.agreeCount - a.agreeCount;
    if (sortMode === 'FLOW_SCORE') return b.agreeCount - a.agreeCount || b.strengthScore - a.strengthScore;
    if (sortMode === 'TOP_GAINERS') return b.sessionChangePct - a.sessionChangePct;
    if (sortMode === 'TOP_LOSERS') return a.sessionChangePct - b.sessionChangePct;
    if (sortMode === 'CVD_STRENGTH') return Math.abs(b.cvd ?? 0) - Math.abs(a.cvd ?? 0);
    if (sortMode === 'SYMBOL_AZ') return a.symbol.localeCompare(b.symbol);
    return Math.abs(b.sessionChangePct) - Math.abs(a.sessionChangePct) || b.strengthScore - a.strengthScore;
  });

  const bullish = sorted.filter(i => i.side === 'BULL' || (i.side === 'FLAT' && i.sessionChangePct > 0));
  const bearish = sorted.filter(i => i.side === 'BEAR' || (i.side === 'FLAT' && i.sessionChangePct < 0));
  const neutralCount = sorted.length - bullish.length - bearish.length;

  const breadth: MarketBreadthSummary = {
    total: sorted.length,
    bullish: bullish.length,
    bearish: bearish.length,
    neutral: neutralCount,
    bullishPct: bullish.length + bearish.length > 0 ? Math.round((bullish.length / (bullish.length + bearish.length)) * 100) : 50
  };

  const sectorMap = new Map<string, InstrumentOrderFlowSnapshot[]>();
  for (const item of sorted) {
    const arr = sectorMap.get(item.sector) ?? [];
    arr.push(item);
    sectorMap.set(item.sector, arr);
  }
  const sectors: SectorFlowSummary[] = Array.from(sectorMap.entries()).map(([sec, list]) => ({
    sector: sec,
    avgChangePct: Number((list.reduce((s, x) => s + x.sessionChangePct, 0) / list.length).toFixed(2)),
    bullishCount: list.filter(x => x.side === 'BULL' || x.sessionChangePct > 0).length,
    bearishCount: list.filter(x => x.side === 'BEAR' || x.sessionChangePct < 0).length,
    neutralCount: list.filter(x => x.side === 'FLAT' && x.sessionChangePct === 0).length,
    avgStrengthScore: Math.round(list.reduce((s, x) => s + x.strengthScore, 0) / list.length),
    instrumentCount: list.length
  })).sort((a, b) => Math.abs(b.avgChangePct) - Math.abs(a.avgChangePct));

  const signals = sorted
    .filter(i => i.topOrderBlock && (i.topOrderBlock.status === 'IN_ZONE' || i.topOrderBlock.distancePct <= 0.5))
    .map(i => ({
      id: `sig-${i.symbol}-${i.topOrderBlock!.id}`,
      symbol: i.symbol,
      timeframe,
      signalType: (i.topOrderBlock!.status === 'IN_ZONE' ? 'IN_ZONE' : 'APPROACHING') as 'IN_ZONE' | 'APPROACHING',
      bias: i.topOrderBlock!.direction,
      price: i.lastPrice,
      zoneLow: i.topOrderBlock!.zoneLow,
      zoneHigh: i.topOrderBlock!.zoneHigh,
      setupScore: i.setupScore,
      message: `${i.symbol} ${i.topOrderBlock!.status} ${i.topOrderBlock!.direction} OB [${i.topOrderBlock!.zoneLow}–${i.topOrderBlock!.zoneHigh}]`,
      timestamp: Date.now()
    }));

  const response: OrderFlowSnapshotResponse = {
    ok: true,
    version: snapshotVersion,
    timestamp: Date.now(),
    assetClass,
    universe: assetClass === 'indian' ? 'NSE/BSE' : assetClass === 'crypto' ? 'CRYPTO' : 'FOREX',
    timeframe,
    sortMode,
    breadth,
    sectors,
    instruments: sorted,
    topBullish: bullish.slice(0, topN),
    topBearish: bearish.slice(0, topN),
    signals
  };

  if (!sector && !search) {
    snapshotCache.set(cacheKey, { ts: Date.now(), data: response });
  }
  return response;
}
