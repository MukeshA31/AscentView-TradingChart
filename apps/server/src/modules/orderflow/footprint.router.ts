import { Router } from 'express';
import { requireAuth, requireEntitlement } from '../../middleware/auth.middleware';
import { getInstrumentSpecification } from '../market/instrument-registry.service';
import { aggregate, minutes, Options } from './footprint';
import { asOfTape, sharedStore } from './trade-store';
import { research } from './flow-research';
import { depth } from './spot-depth';
import { defaultMlHttpClient } from '../ml/ml-client.service';
import { filters as defaults } from './footprint-analytics';
import { diagonals, observations, profile } from './footprint-analytics';

export const footprintRouter = Router();
export const permitted = () => process.env.ORDER_FLOW_DISTRIBUTION_ENABLED === 'true';
footprintRouter.use(
  requireAuth,
  requireEntitlement('maxChartsPerWorkspace', () => 0),
);

footprintRouter.get('/replay', requireEntitlement('hasReplayMode'), async (req, res) => {
  res.set('Cache-Control', 'private, no-store');
  if (!permitted()) return res.sendStatus(403);
  const { symbol, timeframe = '1m', ticks = '10', at } = req.query;
  const end = Number(at);
  if (
    typeof symbol !== 'string' ||
    symbol.length > 64 ||
    typeof timeframe !== 'string' ||
    !minutes.has(timeframe) ||
    typeof at !== 'string' ||
    typeof ticks !== 'string' ||
    !Number.isSafeInteger(end) ||
    end > Date.now() ||
    end < Date.now() - 30 * 86400000 ||
    !Number.isInteger(Number(ticks)) ||
    Number(ticks) < 1 ||
    Number(ticks) > 100000
  )
    return res.sendStatus(400);
  const spec = getInstrumentSpecification(symbol);
  if (spec?.symbol !== symbol || !spec.orderFlow.footprint) return res.sendStatus(422);
  try {
    const tape = await asOfTape(symbol, end);
    const bars = aggregate(tape, { timeframe, ticks: Number(ticks), reset: 'continuous' }, end).slice(-150);
    if (bars.reduce((n, b) => n + b.levels.length, 0) > 5000) return res.sendStatus(422);
    return res.json({
      symbol,
      provider: 'binance',
      venue: 'BINANCE',
      status: 'HISTORICAL',
      asOf: end,
      first: tape.snapshot()[0]?.tradeTimestamp,
      last: tape.snapshot().at(-1)?.tradeTimestamp,
      coverage: bars.length ? 'PARTIAL' : 'MISSING',
      bars,
    });
  } catch {
    return res.sendStatus(503);
  }
});

footprintRouter.get('/ml-features', requireEntitlement('hasAIAnalysis'), async (req, res) => {
  res.set('Cache-Control', 'private, no-store');
  if (!permitted()) return res.sendStatus(403);
  const { symbol } = req.query;
  if (typeof symbol !== 'string' || symbol.length > 64) return res.sendStatus(400);
  const spec = getInstrumentSpecification(symbol);
  if (!spec?.orderFlow.footprint || spec.symbol !== symbol) return res.sendStatus(422);
  const store = sharedStore(symbol);
  const now = Date.now();
  if (store.feed.status(now) !== 'LIVE' || store.feed.gap() !== undefined)
    return res.status(409).json({ error: 'No complete live feed' });
  try {
    const rows = ['1m', '5m', '15m', '1h', '4h', 'D']
      .map((timeframe) =>
        research(
          aggregate(store.feed, { timeframe, ticks: 10, reset: 'continuous' }, now),
          defaults,
          'BULLISH',
          now,
        ),
      )
      .filter(Boolean);
    if (!rows.length) return res.status(409).json({ error: 'Need six complete consecutive bars' });
    return res.json(await defaultMlHttpClient.alignSpotFeatures(rows, now));
  } catch {
    return res.status(503).json({ error: 'Feature alignment unavailable' });
  }
});

footprintRouter.get('/:resource', (req, res) => {
  res.set('Cache-Control', 'private, no-store');
  const { resource } = req.params;
  const { symbol, timeframe = '1m', reset = 'continuous', ticks = '10', count = '150', anchor } = req.query;
  if (typeof symbol !== 'string' || symbol.length > 64) return res.sendStatus(400);
  const spec = getInstrumentSpecification(symbol);
  if (resource === 'capabilities')
    return res.json({
      symbol,
      enabled: permitted(),
      ...(spec?.orderFlow ?? { quality: 'UNAVAILABLE', footprint: false }),
    });
  if (!spec?.orderFlow.footprint || symbol !== spec.symbol)
    return res
      .status(422)
      .json({ quality: 'UNAVAILABLE', error: 'No verified executed trades for this instrument' });
  if (!permitted()) return res.status(403).json({ error: 'Binance trade distribution disabled' });
  if (resource === 'order-book')
    return res.json({ symbol, venue: 'BINANCE', provider: 'binance', ...depth(symbol) });
  if (
    ![
      'footprint',
      'delta',
      'cvd',
      'trades',
      'coverage',
      'health',
      'signals',
      'imbalances',
      'volume-profile',
      'research',
    ].includes(resource)
  )
    return res.sendStatus(404);
  const { direction = 'BULLISH' } = req.query;
  if (direction !== 'BULLISH' && direction !== 'BEARISH') return res.sendStatus(400);
  const {
    percent = '300',
    stack = '3',
    dominant = '0',
    opposing = '0',
    lookback = '5',
    area = '70',
  } = req.query;
  const bounded = (v: unknown, min: number, max: number) =>
    Number.isInteger(Number(v)) && Number(v) >= min && Number(v) <= max;
  if (
    Object.keys(req.query).some(
      (k) =>
        ![
          'direction',
          'symbol',
          'timeframe',
          'reset',
          'ticks',
          'count',
          'anchor',
          'percent',
          'stack',
          'dominant',
          'opposing',
          'lookback',
          'area',
        ].includes(k),
    ) ||
    !bounded(percent, 101, 10000) ||
    !bounded(stack, 2, 100) ||
    !bounded(lookback, 2, 100) ||
    !bounded(area, 1, 100) ||
    ![dominant, opposing].every((v) => typeof v === 'string' && /^\d{1,12}(\.\d{1,8})?$/.test(v)) ||
    Object.values(req.query).some((v) => typeof v !== 'string' || v.length > 64) ||
    typeof timeframe !== 'string' ||
    !minutes.has(timeframe) ||
    typeof reset !== 'string' ||
    !['continuous', 'daily', 'weekly', 'session', 'anchor'].includes(reset) ||
    (timeframe === 'W' && ['daily', 'session'].includes(reset)) ||
    (reset === 'anchor' &&
      (!Number.isSafeInteger(Number(anchor)) || Number(anchor) <= 0 || Number(anchor) > Date.now())) ||
    !Number.isInteger(Number(ticks)) ||
    Number(ticks) < 1 ||
    Number(ticks) > 100000 ||
    !Number.isInteger(Number(count)) ||
    Number(count) < 1 ||
    Number(count) > 500
  )
    return res.sendStatus(400);
  const store = sharedStore(symbol);
  const feed = store.feed;
  const trades = feed.snapshot();
  const meta = {
    symbol,
    provider: spec.orderFlow.provider,
    venue: spec.exchange,
    quality: spec.orderFlow.quality,
    status: feed.status(),
    first: trades[0]?.tradeTimestamp,
    last: trades.at(-1)?.tradeTimestamp,
    gap: feed.gap(),
    duplicates: feed.duplicates,
    reconnects: feed.reconnects,
    persistence: store.persistence,
  };
  if (resource === 'health' || resource === 'coverage') return res.json(meta);
  if (resource === 'trades') return res.json({ ...meta, trades: trades.slice(-Number(count)) });
  try {
    const options: Options = {
      timeframe,
      ticks: Number(ticks),
      reset: reset as Options['reset'],
      anchor: reset === 'anchor' ? Number(anchor) : undefined,
    };
    const bars = store.bars(options).slice(-Number(count));
    if (
      bars.reduce((sum, b) => sum + b.levels.length, 0) > 5000 &&
      ['footprint', 'imbalances', 'volume-profile'].includes(resource)
    )
      return res.status(422).json({ error: 'Increase ticks per level or reduce candle count' });
    const filters = {
      percent: Number(percent),
      stack: Number(stack),
      dominant: String(dominant),
      opposing: String(opposing),
      lookback: Number(lookback),
    };
    const info = { ...meta, options, filters };
    if (resource === 'research')
      return res.json({
        ...info,
        research:
          meta.status === 'LIVE' && meta.gap === undefined ? research(bars, filters, direction) : null,
      });
    if (resource === 'volume-profile') return res.json({ ...info, profile: profile(bars, Number(area)) });
    if (resource === 'signals') return res.json({ ...info, signals: observations(bars, filters) });
    if (resource === 'imbalances')
      return res.json({
        ...info,
        imbalances: bars.filter((b) => b.coverage === 'CLOSED').flatMap((b) => diagonals(b, filters)),
      });
    return res.json({
      ...info,
      bars: bars.map(({ levels, ...bar }) =>
        resource === 'footprint'
          ? {
              ...bar,
              levels,
              imbalances: bar.coverage === 'CLOSED' ? diagonals({ ...bar, levels }, filters) : [],
            }
          : bar,
      ),
    });
  } catch {
    return res.status(503).json({ error: 'Trade aggregation unavailable' });
  }
});
