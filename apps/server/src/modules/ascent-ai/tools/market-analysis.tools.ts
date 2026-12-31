import { INSTRUMENT_CATALOG } from '../../market/instrument.catalog';
import { getInstrumentSpecification } from '../../market/instrument-registry.service';
import { sharedStore } from '../../orderflow/trade-store';
import { research } from '../../orderflow/flow-research';
import { filters } from '../../orderflow/footprint-analytics';
import { authStore } from '../../auth/auth.store';
import { checkFeatureAccess } from '../../auth/entitlement.service';
import { getCandlesWithLiveFallback } from '../../market/market.service';
import { computeIndicatorSnapshot } from '../../analysis/quant-indicators.service';
import { detectMarketStructure } from '../../analysis/market-structure.service';
import { analyzeLiquidity } from '../../analysis/liquidity.service';
import { detectSmcZones } from '../../analysis/smc-zones.service';
import { detectMarketRegime } from '../../ai/regime-detector.service';
import { buildOrderFlowSnapshot, getInstrumentsForAssetClass } from '../../orderflow/orderflow-scanner.service';
import { AssetClassTab, OrderFlowTimeframe } from '../../orderflow/orderflow.types';
import { getCachedBreakoutScan, getStoredBreakoutSetup, runBreakoutScan } from '../../breakout/breakout-scanner.service';
import { BreakoutStrategyId } from '../../breakout/breakout.types';
import { AgentToolDefinition } from '../ascent-ai.types';

function tfOf(args: Record<string, unknown>, def = '15m'): string {
  const s = String(args.timeframe ?? def);
  return ['1m', '5m', '15m', '30m', '1h', '4h', '1D'].includes(s) ? s : def;
}

function assetClassOf(args: Record<string, unknown>): AssetClassTab {
  const raw = String(args.assetClass ?? 'indian').toLowerCase();
  if (raw === 'crypto') return 'crypto';
  if (raw === 'forex') return 'forex';
  return 'indian';
}

export const MARKET_AND_ANALYSIS_TOOLS: AgentToolDefinition[] = [
  {
    name: 'search_instruments',
    category: 'market',
    description: 'Search AscentView instrument catalog by query, exchange or asset type.',
    mode: 'READ',
    timeoutMs: 3000,
    parameters: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'Ticker or company keyword' },
        limit: { type: 'number', description: 'Max results (default 10)' }
      },
      required: ['query']
    },
    async execute(args) {
      const q = String(args.query ?? '').toLowerCase();
      const lim = Math.min(25, Math.max(1, Number(args.limit ?? 10)));
      const matches = INSTRUMENT_CATALOG.filter(
        i =>
          i.ticker.toLowerCase().includes(q) ||
          i.name.toLowerCase().includes(q) ||
          i.exchangeCode.toLowerCase().includes(q)
      ).slice(0, lim);
      return { count: matches.length, instruments: matches.map(m => ({ ticker: m.ticker, name: m.name, exchange: m.exchangeCode, assetType: m.assetType })) };
    }
  },
  {
    name: 'get_market_quote',
    category: 'market',
    description: 'Get latest verified OHLCV candle quote and data source for a symbol.',
    mode: 'READ',
    timeoutMs: 6000,
    parameters: {
      type: 'object',
      properties: {
        symbol: { type: 'string', description: 'Canonical symbol e.g. NSE:RELIANCE, BTCUSDT, FX:XAUUSD' },
        timeframe: { type: 'string', description: '1m|5m|15m|1h|4h|1D' }
      },
      required: ['symbol']
    },
    async execute(args) {
      const symbol = String(args.symbol ?? 'NSE:RELIANCE');
      const tf = tfOf(args, '15m');
      const res = await getCandlesWithLiveFallback(symbol, tf, 30);
      const last = res.candles[res.candles.length - 1];
      const prev = res.candles[res.candles.length - 2] ?? last;
      const chgPct = prev && prev.close > 0 ? ((last.close - prev.close) / prev.close) * 100 : 0;
      return {
        symbol,
        timeframe: tf,
        source: res.source,
        lastPrice: last?.close ?? null,
        open: last?.open ?? null,
        high: last?.high ?? null,
        low: last?.low ?? null,
        volume: last?.volume ?? null,
        changePct: Number(chgPct.toFixed(3)),
        timestamp: last?.timestamp ?? null
      };
    }
  },
  {
    name: 'get_historical_candles',
    category: 'market',
    description: 'Fetch historical closed OHLCV bars summary (never dumps raw multi-thousand bar arrays into LLM context).',
    mode: 'READ',
    timeoutMs: 6000,
    parameters: {
      type: 'object',
      properties: {
        symbol: { type: 'string' },
        timeframe: { type: 'string' },
        count: { type: 'number' }
      },
      required: ['symbol']
    },
    async execute(args) {
      const symbol = String(args.symbol ?? 'NSE:RELIANCE');
      const tf = tfOf(args, '15m');
      const cnt = Math.min(300, Math.max(20, Number(args.count ?? 120)));
      const res = await getCandlesWithLiveFallback(symbol, tf, cnt);
      const bars = res.candles;
      const tail = bars.slice(-10);
      return {
        symbol,
        timeframe: tf,
        source: res.source,
        barCount: bars.length,
        oldestTs: bars[0]?.timestamp ?? null,
        latestTs: bars[bars.length - 1]?.timestamp ?? null,
        recentBars: tail
      };
    }
  },
  {
    name: 'get_market_session',
    category: 'market',
    description: 'Determine active market session status for Indian equities, Crypto or Forex.',
    mode: 'READ',
    timeoutMs: 2000,
    parameters: {
      type: 'object',
      properties: { assetClass: { type: 'string', enum: ['indian', 'crypto', 'forex'] } }
    },
    async execute(args) {
      const ac = assetClassOf(args);
      const now = new Date();
      const utcMin = now.getUTCHours() * 60 + now.getUTCMinutes();
      const istMin = (utcMin + 330) % 1440;
      const day = now.getUTCDay();
      if (ac === 'crypto') return { assetClass: 'crypto', session: '24/7 Continuous Spot/Perp', isOpen: true };
      if (ac === 'forex') {
        const isWeekend = day === 0 || (day === 6 && utcMin > 0);
        const session = utcMin >= 420 && utcMin < 960 ? 'London' : utcMin >= 810 && utcMin < 1320 ? 'New York' : 'Asian';
        return { assetClass: 'forex', session, isOpen: !isWeekend };
      }
      const isWeekday = day >= 1 && day <= 5;
      const open = isWeekday && istMin >= 555 && istMin <= 930;
      return { assetClass: 'indian', session: 'NSE Cash/F&O (09:15-15:30 IST)', isOpen: open };
    }
  },
  {
    name: 'get_data_quality',
    category: 'market',
    description: 'Inspect live provider freshness, candle count, and feature availability for an instrument.',
    mode: 'READ',
    timeoutMs: 5000,
    parameters: {
      type: 'object',
      properties: { symbol: { type: 'string' }, timeframe: { type: 'string' } },
      required: ['symbol']
    },
    async execute(args) {
      const symbol = String(args.symbol ?? 'NSE:RELIANCE');
      const tf = tfOf(args, '15m');
      const res = await getCandlesWithLiveFallback(symbol, tf, 100);
      const lastTs = res.candles[res.candles.length - 1]?.timestamp ?? 0;
      const ageMs = lastTs > 0 ? Date.now() - lastTs : null;
      const isFx = symbol.startsWith('FX:') || symbol.endsWith('USD');
      return {
        symbol,
        timeframe: tf,
        provider: res.source,
        barCount: res.candles.length,
        ageMs,
        volumeType: isFx ? 'TICK_PROXY_DISCLOSED' : 'EXCHANGE_VOLUME',
        orderBookDepthAvailable: false
      };
    }
  },
  {
    name: 'get_market_universe',
    category: 'market',
    description: 'List instruments in an AscentView asset class universe.',
    mode: 'READ',
    timeoutMs: 3000,
    parameters: {
      type: 'object',
      properties: { assetClass: { type: 'string', enum: ['indian', 'crypto', 'forex'] } }
    },
    async execute(args) {
      const ac = assetClassOf(args);
      const list = getInstrumentsForAssetClass(ac, ac === 'indian' ? 'stock' : 'all');
      return { assetClass: ac, total: list.length, sample: list.slice(0, 20).map(i => i.ticker) };
    }
  },
  {
    name: 'calculate_indicators',
    category: 'analysis',
    description: 'Compute deterministic closed-candle indicators (EMA, SMA, RSI, MACD, ATR, ADX, Bollinger, VWAP, Supertrend).',
    mode: 'READ',
    timeoutMs: 6000,
    parameters: {
      type: 'object',
      properties: { symbol: { type: 'string' }, timeframe: { type: 'string' } },
      required: ['symbol']
    },
    async execute(args) {
      const sym = String(args.symbol ?? 'NSE:RELIANCE');
      const tf = tfOf(args, '15m');
      const { candles } = await getCandlesWithLiveFallback(sym, tf, 140);
      return computeIndicatorSnapshot(sym, tf, candles);
    }
  },
  {
    name: 'analyze_market_structure',
    category: 'analysis',
    description: 'Detect swing highs/lows, BOS, CHoCH and directional structure.',
    mode: 'READ',
    timeoutMs: 6000,
    parameters: {
      type: 'object',
      properties: { symbol: { type: 'string' }, timeframe: { type: 'string' } },
      required: ['symbol']
    },
    async execute(args) {
      const sym = String(args.symbol ?? 'NSE:RELIANCE');
      const tf = tfOf(args, '15m');
      const { candles } = await getCandlesWithLiveFallback(sym, tf, 140);
      return detectMarketStructure(sym, tf, candles);
    }
  },
  {
    name: 'detect_liquidity',
    category: 'analysis',
    description: 'Detect equal highs/lows and liquidity sweep levels.',
    mode: 'READ',
    timeoutMs: 6000,
    parameters: {
      type: 'object',
      properties: { symbol: { type: 'string' }, timeframe: { type: 'string' } },
      required: ['symbol']
    },
    async execute(args) {
      const sym = String(args.symbol ?? 'NSE:RELIANCE');
      const tf = tfOf(args, '15m');
      const { candles } = await getCandlesWithLiveFallback(sym, tf, 140);
      const structure = detectMarketStructure(sym, tf, candles);
      return analyzeLiquidity(sym, tf, candles, structure.swings);
    }
  },
  {
    name: 'detect_order_blocks',
    category: 'analysis',
    description: 'Detect bullish and bearish institutional order blocks using SMC zone logic.',
    mode: 'READ',
    timeoutMs: 6000,
    parameters: {
      type: 'object',
      properties: { symbol: { type: 'string' }, timeframe: { type: 'string' } },
      required: ['symbol']
    },
    async execute(args) {
      const sym = String(args.symbol ?? 'NSE:RELIANCE');
      const tf = tfOf(args, '15m');
      const { candles } = await getCandlesWithLiveFallback(sym, tf, 140);
      const snap = computeIndicatorSnapshot(sym, tf, candles);
      const zones = detectSmcZones(sym, tf, candles, Date.now());
      return { symbol: sym, timeframe: tf, orderBlocks: zones.orderBlocks.slice(-8) };
    }
  },
  {
    name: 'detect_fair_value_gaps',
    category: 'analysis',
    description: 'Detect unfilled Fair Value Gaps (FVG).',
    mode: 'READ',
    timeoutMs: 6000,
    parameters: {
      type: 'object',
      properties: { symbol: { type: 'string' }, timeframe: { type: 'string' } },
      required: ['symbol']
    },
    async execute(args) {
      const sym = String(args.symbol ?? 'NSE:RELIANCE');
      const tf = tfOf(args, '15m');
      const { candles } = await getCandlesWithLiveFallback(sym, tf, 140);
      const snap = computeIndicatorSnapshot(sym, tf, candles);
      const zones = detectSmcZones(sym, tf, candles, Date.now());
      return { symbol: sym, timeframe: tf, fvgs: zones.fvgs.slice(-8) };
    }
  },
  {
    name: 'analyze_market_regime',
    category: 'analysis',
    description: 'Classify current market regime (Bullish trend, Bearish trend, Range-bound, Volatility contraction/expansion).',
    mode: 'READ',
    timeoutMs: 6000,
    parameters: {
      type: 'object',
      properties: { symbol: { type: 'string' }, timeframe: { type: 'string' } },
      required: ['symbol']
    },
    async execute(args) {
      const sym = String(args.symbol ?? 'NSE:RELIANCE');
      const tf = tfOf(args, '15m');
      const { candles } = await getCandlesWithLiveFallback(sym, tf, 140);
      const ind = computeIndicatorSnapshot(sym, tf, candles);
      const str = detectMarketStructure(sym, tf, candles);
      const price = candles[candles.length - 1]?.close ?? 0;
      return detectMarketRegime(sym, tf, ind, str, price);
    }
  },
  {
    name: 'analyze_order_flow',
    category: 'analysis',
    description: 'Analyze Order Flow (buy/sell %, CVD proxy, VWAP, POC, order-block rankings) with explicit proxy disclosure.',
    mode: 'READ',
    timeoutMs: 8000,
    parameters: {
      type: 'object',
      properties: {
        assetClass: { type: 'string', enum: ['indian', 'crypto', 'forex'] },
        timeframe: { type: 'string', enum: ['1m', '5m', '15m', '30m', '1h', '4h'] },
        symbol: { type: 'string' }
      }
    },
    async execute(args,ctx) {
      const ac = assetClassOf(args);
      const rawTf = String(args.timeframe ?? '5m');
      const tf = (['1m', '5m', '15m', '30m', '1h', '4h'].includes(rawTf) ? rawTf : '5m') as OrderFlowTimeframe;
      const spec=typeof args.symbol==='string'?getInstrumentSpecification(args.symbol):null;
      if(spec?.orderFlow.footprint && process.env.ORDER_FLOW_DISTRIBUTION_ENABLED==='true'){
        const user=authStore.users.find(u=>u.id===ctx.userId);
        if(!user || user.accountStatus!=='active' || !checkFeatureAccess(user,'hasAIAnalysis').allowed)
          return {quality:'UNAVAILABLE',reason:'AI analysis entitlement required'};
        const store=sharedStore(spec.symbol);
        const status=store.feed.status();
        const snapshot=status==='LIVE' && store.feed.gap()===undefined?
          research(store.bars({timeframe:tf,ticks:10,reset:'continuous'}),filters,'BULLISH'):null;
        if(!snapshot) return {quality:'UNAVAILABLE',status,reason:'Insufficient continuous closed trades'};
        return {symbol:spec.symbol,timeframe:tf,status,asOf:snapshot.asOf,
          features:snapshot.features,missing:snapshot.missing,signals:snapshot.signals,
          quality:snapshot.quality,cvdPartial:snapshot.cvdPartial,
          dataDisclosure:'Binance Spot only. Base volume. CVD starts at available history. Signals are heuristic. Leave missing fields unknown.'};
      }
      const snap = await buildOrderFlowSnapshot({
        assetClass: ac,
        timeframe: tf,
        sortMode: 'MAX_GAINS',
        search: typeof args.symbol === 'string' ? args.symbol : undefined
      });
      return {
        assetClass: ac,
        timeframe: tf,
        breadth: snap.breadth,
        topBullish: snap.topBullish.slice(0, 5),
        topBearish: snap.topBearish.slice(0, 5),
        dataDisclosure: 'Candles provide aggressor/VWAP/POC approximations; true L2 order-book depth is unavailable on retail OHLC feeds.'
      };
    }
  },
  {
    name: 'scan_breakouts',
    category: 'breakout',
    description: 'Run AscentView Breakout Intelligence scanner across Indian Stocks, Crypto, or Forex.',
    mode: 'READ',
    timeoutMs: 12000,
    parameters: {
      type: 'object',
      properties: {
        assetClass: { type: 'string', enum: ['indian', 'crypto', 'forex'] },
        timeframe: { type: 'string', enum: ['1m', '5m', '15m', '30m', '1h', '4h'] },
        strategy: { type: 'string' },
        direction: { type: 'string', enum: ['ALL', 'BULLISH', 'BEARISH'] }
      }
    },
    async execute(args) {
      const ac = assetClassOf(args);
      const rawTf = String(args.timeframe ?? '15m');
      const tf = (['1m', '5m', '15m', '30m', '1h', '4h'].includes(rawTf) ? rawTf : '15m') as OrderFlowTimeframe;
      const res = await runBreakoutScan({
        assetClass: ac,
        timeframe: tf,
        strategy: (typeof args.strategy === 'string' ? args.strategy : 'ALL') as BreakoutStrategyId | 'ALL',
        direction: (typeof args.direction === 'string' ? args.direction : 'ALL') as any
      });
      return {
        coverage: res.coverage,
        summary: res.summary,
        topBullish: res.topBullish,
        topBearish: res.topBearish,
        topSetups: res.setups.slice(0, 8).map(s => ({
          id: s.id,
          symbol: s.symbol,
          strategy: s.strategyId,
          direction: s.direction,
          setupScore: s.setupScore,
          entryState: s.entryState,
          breakoutLevel: s.breakoutLevel,
          rvol: s.relativeVolume,
          exitPlan: s.exitPlan
        }))
      };
    }
  },
  {
    name: 'get_breakout_rankings',
    category: 'breakout',
    description: 'Get cached or latest ranked breakout opportunities.',
    mode: 'READ',
    timeoutMs: 6000,
    parameters: {
      type: 'object',
      properties: {
        assetClass: { type: 'string', enum: ['indian', 'crypto', 'forex'] },
        timeframe: { type: 'string' }
      }
    },
    async execute(args) {
      const ac = assetClassOf(args);
      const rawTf = String(args.timeframe ?? '15m');
      const tf = (['1m', '5m', '15m', '30m', '1h', '4h'].includes(rawTf) ? rawTf : '15m') as OrderFlowTimeframe;
      const cached = getCachedBreakoutScan(ac, tf) ?? (await runBreakoutScan({ assetClass: ac, timeframe: tf }));
      return {
        timestamp: cached.timestamp,
        summary: cached.summary,
        topSetups: cached.setups.slice(0, 8)
      };
    }
  },
  {
    name: 'get_breakout_setup',
    category: 'breakout',
    description: 'Get full rule conditions and evidence for a specific breakout setup ID.',
    mode: 'READ',
    timeoutMs: 3000,
    parameters: { type: 'object', properties: { setupId: { type: 'string' } }, required: ['setupId'] },
    async execute(args) {
      return getStoredBreakoutSetup(String(args.setupId)) ?? { error: 'Setup not found' };
    }
  },
  {
    name: 'get_entry_status',
    category: 'breakout',
    description: 'Inspect deterministic Entry Timer state (WAITING_BREAKOUT / CONFIRMED / INVALIDATED) for a setup ID.',
    mode: 'READ',
    timeoutMs: 3000,
    parameters: { type: 'object', properties: { setupId: { type: 'string' } }, required: ['setupId'] },
    async execute(args) {
      const s = getStoredBreakoutSetup(String(args.setupId));
      return s ? { setupId: s.id, symbol: s.symbol, entryState: s.entryState, conditions: s.conditions, rejectionReasons: s.rejectionReasons } : { error: 'Setup not found' };
    }
  },
  {
    name: 'get_exit_plan',
    category: 'breakout',
    description: 'Inspect structure-based Stop Loss, T1/T2/T3 targets, and R:R for a setup ID.',
    mode: 'READ',
    timeoutMs: 3000,
    parameters: { type: 'object', properties: { setupId: { type: 'string' } }, required: ['setupId'] },
    async execute(args) {
      const s = getStoredBreakoutSetup(String(args.setupId));
      return s ? { setupId: s.id, symbol: s.symbol, exitPlan: s.exitPlan } : { error: 'Setup not found' };
    }
  }
];
