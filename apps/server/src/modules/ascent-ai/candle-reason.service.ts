import { ICandle, getCandlesWithLiveFallback } from '../market/market.service';
import { isDatabasePersistenceEnabled, safePersistQuery } from '../persistence/pg-repository.service';
import { computeIndicatorSnapshot } from '../analysis/quant-indicators.service';
import { filterConfirmedClosedCandles } from '../market/multi-timeframe.service';
import { detectMarketStructure } from '../analysis/market-structure.service';
import { sharedOllamaProvider } from '../ai/providers/ollama.provider';
import { validateAiOutputText, validateNumbersGroundedInFacts } from '../ai/providers/ai-response-validator';
import { CandleReason, MarketScenario } from './advisor.types';

function roundN(v: number, decimals = 4): number {
  const f = Math.pow(10, decimals);
  return Math.round(v * f) / f;
}

function causalAtrAt(candles: ICandle[], idx: number, period = 14): number {
  const start = Math.max(1, idx - period + 1);
  let sum = 0;
  let count = 0;
  for (let i = start; i <= idx; i++) {
    const cur = candles[i];
    const prev = candles[i - 1];
    const tr = Math.max(
      cur.high - cur.low,
      Math.abs(cur.high - prev.close),
      Math.abs(cur.low - prev.close)
    );
    sum += tr;
    count++;
  }
  if (count === 0) return Math.max(0.0001, candles[idx].high - candles[idx].low);
  return Math.max(0.0001, sum / count);
}

function classifyBody(c: ICandle): {
  bodyType: CandleReason['bodyType'];
  closeLocation: CandleReason['closeLocation'];
} {
  const range = Math.max(1e-9, c.high - c.low);
  const body = c.close - c.open;
  const absBody = Math.abs(body);
  const bodyPct = absBody / range;
  const upperWick = c.high - Math.max(c.open, c.close);
  const lowerWick = Math.min(c.open, c.close) - c.low;
  const closePos = (c.close - c.low) / range;

  const closeLocation: CandleReason['closeLocation'] =
    closePos >= 0.67 ? 'TOP_THIRD' : closePos <= 0.33 ? 'BOTTOM_THIRD' : 'MIDDLE_THIRD';

  let bodyType: CandleReason['bodyType'];
  if (bodyPct < 0.12) {
    bodyType = 'DOJI';
  } else if (lowerWick >= absBody * 2 && upperWick <= absBody * 0.6 && closePos >= 0.6) {
    bodyType = 'HAMMER';
  } else if (upperWick >= absBody * 2 && lowerWick <= absBody * 0.6 && closePos <= 0.4) {
    bodyType = 'SHOOTING_STAR';
  } else if (body > 0) {
    bodyType = bodyPct >= 0.6 ? 'STRONG_BULL' : 'BULL';
  } else {
    bodyType = bodyPct >= 0.6 ? 'STRONG_BEAR' : 'BEAR';
  }

  return { bodyType, closeLocation };
}

export function explainCandleAtIndex(
  candles: ICandle[],
  idx: number,
  symbol: string,
  timeframe: string,
  options?: { isProvisional?: boolean; scenarios?: MarketScenario[] }
): CandleReason {
  const c = candles[idx];
  const isProvisional = Boolean(options?.isProvisional);
  const { bodyType, closeLocation } = classifyBody(c);
  const atr = causalAtrAt(candles, idx, 14);
  const range = Math.max(0, c.high - c.low);
  const rangeVsAtr = roundN(range / atr, 2);

  // Causal 20-bar average volume (strictly bars <= idx)
  const volStart = Math.max(0, idx - 20);
  const volSlice = candles.slice(volStart, idx).map(b => b.volume || 0).filter(v => v > 0);
  const avgVol = volSlice.length >= 5 ? volSlice.reduce((a, b) => a + b, 0) / volSlice.length : 0;
  const volumeVsAvg = avgVol > 0 && c.volume > 0 ? roundN(c.volume / avgVol, 2) : null;

  // Causal indicators & structure up to idx
  const slice = candles.slice(0, idx + 1);
  const snap = slice.length >= 5 ? computeIndicatorSnapshot(symbol, timeframe, slice, c.timestamp + 1) : null;
  const structure = slice.length >= 15 ? detectMarketStructure(symbol, timeframe, slice, 3, 3, c.timestamp + 1) : null;

  const levelInteractions: string[] = [];
  const ruleIds: string[] = [`BODY_${bodyType}`, `CLOSE_${closeLocation}`];

  const tol = atr * 0.35;
  const near = (level: number | null | undefined, label: string) => {
    if (level === null || level === undefined || !Number.isFinite(level)) return;
    if (c.low - tol <= level && c.high + tol >= level) {
      levelInteractions.push(`${label} (${roundN(level, 2)})`);
      ruleIds.push(`TOUCH_${label.toUpperCase().replace(/[^A-Z0-9]+/g, '_')}`);
    }
  };

  if (snap) {
    near(snap.vwap, 'VWAP');
    near(snap.ema['20'], 'EMA20');
    near(snap.levels.pdh, 'Prev Day High');
    near(snap.levels.pdl, 'Prev Day Low');
  }

  let structureEvent: string | null = null;
  if (structure && structure.events.length > 0) {
    const latestEv = structure.events[structure.events.length - 1];
    if (Math.abs(latestEv.candleTimestamp - c.timestamp) <= 1) {
      structureEvent = `${latestEv.eventType} ${latestEv.direction} (${roundN(latestEv.priceLevel, 2)})`;
      ruleIds.push(`STRUCTURE_${latestEv.eventType}_${latestEv.direction}`);
    }
  }

  if (volumeVsAvg !== null && volumeVsAvg >= 1.5) {
    ruleIds.push('VOL_EXPANSION');
  } else if (volumeVsAvg !== null && volumeVsAvg <= 0.65) {
    ruleIds.push('VOL_DRY_UP');
  }
  if (rangeVsAtr >= 1.5) {
    ruleIds.push('RANGE_WIDE');
  } else if (rangeVsAtr <= 0.5) {
    ruleIds.push('RANGE_NARROW');
  }

  const bullishBody = bodyType === 'STRONG_BULL' || bodyType === 'BULL' || bodyType === 'HAMMER';
  const bearishBody = bodyType === 'STRONG_BEAR' || bodyType === 'BEAR' || bodyType === 'SHOOTING_STAR';

  let suggests = 'Balanced two-way trading without clear directional control.';
  let confirmsNext = 'Wait for a strong close above this bar high or below this bar low.';
  let invalidates = `A close beyond ${roundN(c.low, 2)}–${roundN(c.high, 2)} shifts control.`;

  if (bullishBody && closeLocation === 'TOP_THIRD') {
    suggests =
      bodyType === 'HAMMER'
        ? 'Buyers absorbed lower prices and pushed the close back into the top third.'
        : 'Buyers controlled this candle and closed near the high.';
    confirmsNext = `Follow-through above ${roundN(c.high, 2)} confirms buyer continuation.`;
    invalidates = `A close back below ${roundN(c.low, 2)} cancels this bullish push.`;
  } else if (bearishBody && closeLocation === 'BOTTOM_THIRD') {
    suggests =
      bodyType === 'SHOOTING_STAR'
        ? 'Sellers rejected higher prices and forced the close into the bottom third.'
        : 'Sellers controlled this candle and closed near the low.';
    confirmsNext = `Follow-through below ${roundN(c.low, 2)} confirms seller continuation.`;
    invalidates = `A close back above ${roundN(c.high, 2)} cancels this bearish push.`;
  }

  const scenarioShifts: CandleReason['scenarioShifts'] = (options?.scenarios ?? []).map(s => {
    if (s.direction === 'BULLISH') {
      return {
        scenarioId: s.id,
        shift: bullishBody && closeLocation === 'TOP_THIRD' ? 'STRENGTHENED' : bearishBody ? 'WEAKENED' : 'UNCHANGED',
      };
    }
    if (s.direction === 'BEARISH') {
      return {
        scenarioId: s.id,
        shift: bearishBody && closeLocation === 'BOTTOM_THIRD' ? 'STRENGTHENED' : bullishBody ? 'WEAKENED' : 'UNCHANGED',
      };
    }
    return {
      scenarioId: s.id,
      shift: bodyType === 'DOJI' || rangeVsAtr <= 0.6 ? 'STRENGTHENED' : 'UNCHANGED',
    };
  });

  const volText = volumeVsAvg !== null ? ` Volume was ${volumeVsAvg}x the 20-bar average.` : '';
  const levelText = levelInteractions.length > 0 ? ` Tested ${levelInteractions.slice(0, 2).join(' and ')}.` : '';
  const provPrefix = isProvisional ? '[PROVISIONAL forming bar] ' : '';
  const summaryText = `${provPrefix}${suggests}${levelText}${volText} ${confirmsNext}`;

  return {
    symbol,
    timeframe,
    timestamp: c.timestamp,
    isProvisional,
    open: roundN(c.open, 4),
    high: roundN(c.high, 4),
    low: roundN(c.low, 4),
    close: roundN(c.close, 4),
    bodyType,
    closeLocation,
    rangeVsAtr,
    volumeVsAvg,
    levelInteractions,
    structureEvent,
    ruleIds,
    suggests,
    confirmsNext,
    invalidates,
    scenarioShifts,
    summaryText,
  };
}

async function getStoredCandleReasons(
  symbol: string,
  timeframe: string,
  timestamps: number[]
): Promise<Map<number, CandleReason>> {
  const map = new Map<number, CandleReason>();
  if (!isDatabasePersistenceEnabled() || timestamps.length === 0) return map;
  const rows = await safePersistQuery<{ bar_timestamp: string; reason_json: CandleReason }>(
    `SELECT bar_timestamp, reason_json FROM candle_reason_snapshots
     WHERE symbol = $1 AND timeframe = $2 AND bar_timestamp = ANY($3::bigint[])`,
    [symbol, timeframe, timestamps.map(t => Math.floor(t))]
  );
  for (const r of rows) {
    if (r.reason_json) {
      map.set(Number(r.bar_timestamp), r.reason_json);
    }
  }
  return map;
}

async function saveImmutableCandleReason(reason: CandleReason): Promise<void> {
  if (!isDatabasePersistenceEnabled() || reason.isProvisional) return;
  await safePersistQuery(
    `INSERT INTO candle_reason_snapshots (symbol, timeframe, bar_timestamp, reason_json)
     VALUES ($1, $2, $3, $4::jsonb)
     ON CONFLICT (symbol, timeframe, bar_timestamp) DO NOTHING`,
    [reason.symbol, reason.timeframe, Math.floor(reason.timestamp), JSON.stringify(reason)]
  );
}

export async function explainCandles(
  symbol: string,
  timeframe = '15m',
  options?: { limit?: number; asOf?: number; useOllama?: boolean; customCandles?: ICandle[]; scenarios?: MarketScenario[] }
): Promise<{ reasons: CandleReason[]; provider: string; dataSource?: string; insufficientDataReason?: string }> {
  const asOf = options?.asOf ?? Date.now();
  const limit = Math.min(60, Math.max(1, options?.limit ?? 20));
  let allCandles: ICandle[];
  let provider = 'custom';
  let dataSource: 'LIVE' | 'CACHED' | 'SYNTHETIC' | 'CUSTOM' = 'CUSTOM';

  if (options?.customCandles) {
    allCandles = options.customCandles.filter(c => c.timestamp <= asOf);
  } else {
    const feed = await getCandlesWithLiveFallback(symbol, timeframe, 180);
    dataSource = feed.dataSource;
    allCandles = feed.candles.filter(c => c.timestamp <= asOf);
    provider = feed.source;
  }

  if (dataSource === 'SYNTHETIC') {
    return {
      reasons: [],
      provider,
      dataSource,
      insufficientDataReason: 'INSUFFICIENT_DATA: Refusing to explain synthetic candles.',
    };
  }

  if (allCandles.length === 0) {
    return { reasons: [], provider };
  }

  const { closed: closedCandles } = filterConfirmedClosedCandles(allCandles, timeframe, asOf);
  const lastBar = allCandles[allCandles.length - 1];
  const hasProvisional =
    closedCandles.length === 0 || closedCandles[closedCandles.length - 1].timestamp < lastBar.timestamp;

  const startIdx = Math.max(0, allCandles.length - limit);
  const targetTimestamps = allCandles
    .slice(startIdx, hasProvisional ? allCandles.length - 1 : allCandles.length)
    .map(c => c.timestamp);

  const cachedMap = await getStoredCandleReasons(symbol, timeframe, targetTimestamps);
  const reasons: CandleReason[] = [];

  for (let idx = startIdx; idx < allCandles.length; idx++) {
    const bar = allCandles[idx];
    const isProvisional = hasProvisional && idx === allCandles.length - 1;

    if (!isProvisional && cachedMap.has(Math.floor(bar.timestamp))) {
      reasons.push(cachedMap.get(Math.floor(bar.timestamp))!);
      continue;
    }

    const reason = explainCandleAtIndex(allCandles, idx, symbol, timeframe, {
      isProvisional,
      scenarios: options?.scenarios,
    });

    if (!isProvisional) {
      await saveImmutableCandleReason(reason);
    }
    reasons.push(reason);
  }

  if (options?.useOllama && reasons.length > 0) {
    const latest = reasons[reasons.length - 1];
    try {
      const llmRes = await sharedOllamaProvider.chat({
        messages: [
          {
            role: 'system',
            content:
              'You explain a single price candle in at most 2 short, plain English sentences. Use ONLY numbers present in the JSON facts. Never promise profits or invent numbers.',
          },
          { role: 'user', content: JSON.stringify(latest) },
        ],
        temperature: 0.2,
        maxTokens: 120,
      });
      const text = (llmRes.content || '').trim();
      const grounded = validateNumbersGroundedInFacts(text, latest);
      const safe = validateAiOutputText(text);
      if (text && grounded.valid && safe.valid) {
        latest.llmRephrase = text;
      }
    } catch {
      // Deterministic summaryText remains authoritative when Ollama is offline
    }
  }

  return { reasons, provider };
}
