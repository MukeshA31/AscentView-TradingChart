import { Router, Request, Response } from 'express';
import {
  DEFAULT_ORDERFLOW_RULES,
  OrderFlowRuleConfig,
  rankOrderFlowSymbols
} from '../analysis/orderflow-engine.service';
import {
  buildOrderFlowSnapshot,
  getInstrumentsForAssetClass
} from './orderflow-scanner.service';
import { AssetClassTab, OrderFlowSortMode, OrderFlowTimeframe } from './orderflow.types';
import { dispatchNotification } from '../saas/notifications-compliance.service';
import { isDatabasePersistenceEnabled, withDbTransaction } from '../persistence/pg-repository.service';

export const orderflowRouter = Router();

const userRulesStore = new Map<string, OrderFlowRuleConfig>();
let rulesTableEnsured = false;

function resolveUserId(req: Request): string {
  const authReq = req as Request & { user?: { id?: string; sub?: string } };
  return authReq.user?.id ?? authReq.user?.sub ?? 'default';
}

function parseSnapshotQuery(req: Request): {
  assetClass: AssetClassTab;
  timeframe: OrderFlowTimeframe;
  sortMode: OrderFlowSortMode;
  sector?: string;
  search?: string;
  topN: number;
} {
  const rawAsset = String(req.query.assetClass ?? 'indian').toLowerCase();
  const assetClass: AssetClassTab =
    rawAsset === 'crypto' ? 'crypto' : rawAsset === 'forex' ? 'forex' : 'indian';

  const rawTf = String(req.query.timeframe ?? '5m');
  const validTfs: OrderFlowTimeframe[] = ['1m', '5m', '15m', '30m', '1h', '4h'];
  const timeframe: OrderFlowTimeframe = validTfs.includes(rawTf as OrderFlowTimeframe)
    ? (rawTf as OrderFlowTimeframe)
    : '5m';

  const rawSort = String(req.query.sortMode ?? 'MAX_GAINS').toUpperCase();
  const validSorts: OrderFlowSortMode[] = [
    'MAX_GAINS', 'SETUP_SCORE', 'FLOW_SCORE', 'TOP_GAINERS', 'TOP_LOSERS', 'CVD_STRENGTH', 'SYMBOL_AZ'
  ];
  const sortMode: OrderFlowSortMode = validSorts.includes(rawSort as OrderFlowSortMode)
    ? (rawSort as OrderFlowSortMode)
    : 'MAX_GAINS';

  return {
    assetClass,
    timeframe,
    sortMode,
    sector: typeof req.query.sector === 'string' ? req.query.sector : undefined,
    search: typeof req.query.search === 'string' ? req.query.search : undefined,
    topN: Math.min(10, Math.max(1, Number(req.query.topN ?? 3)))
  };
}

async function ensureRulesTable(): Promise<void> {
  if (rulesTableEnsured || !isDatabasePersistenceEnabled()) return;
  await withDbTransaction(async client => {
    await client.query(`
      CREATE TABLE IF NOT EXISTS orderflow_rules (
        user_id VARCHAR(128) PRIMARY KEY,
        rules_json JSONB NOT NULL,
        updated_at BIGINT NOT NULL
      );
    `);
  });
  rulesTableEnsured = true;
}

orderflowRouter.get('/universes', (_req: Request, res: Response) => {
  res.json({
    ok: true,
    universes: [
      { id: 'indian', label: 'Indian Stocks (NSE/BSE)', count: getInstrumentsForAssetClass('indian').length },
      { id: 'crypto', label: 'Crypto', count: getInstrumentsForAssetClass('crypto').length },
      { id: 'forex', label: 'Forex & Metals', count: getInstrumentsForAssetClass('forex').length }
    ]
  });
});

orderflowRouter.get('/snapshot', async (req: Request, res: Response) => {
  try {
    const q = parseSnapshotQuery(req);
    const snapshot = await buildOrderFlowSnapshot(q);
    res.json(snapshot);
  } catch (err) {
    res.status(500).json({ ok: false, error: (err as Error).message });
  }
});

orderflowRouter.get('/breadth', async (req: Request, res: Response) => {
  try {
    const snapshot = await buildOrderFlowSnapshot(parseSnapshotQuery(req));
    res.json({ ok: true, timestamp: snapshot.timestamp, breadth: snapshot.breadth });
  } catch (err) {
    res.status(500).json({ ok: false, error: (err as Error).message });
  }
});

orderflowRouter.get('/sectors', async (req: Request, res: Response) => {
  try {
    const snapshot = await buildOrderFlowSnapshot(parseSnapshotQuery(req));
    res.json({ ok: true, timestamp: snapshot.timestamp, sectors: snapshot.sectors });
  } catch (err) {
    res.status(500).json({ ok: false, error: (err as Error).message });
  }
});

orderflowRouter.get('/rankings', async (req: Request, res: Response) => {
  try {
    const snapshot = await buildOrderFlowSnapshot(parseSnapshotQuery(req));
    res.json({ ok: true, timestamp: snapshot.timestamp, instruments: snapshot.instruments });
  } catch (err) {
    res.status(500).json({ ok: false, error: (err as Error).message });
  }
});

orderflowRouter.get('/setups', async (req: Request, res: Response) => {
  try {
    const snapshot = await buildOrderFlowSnapshot(parseSnapshotQuery(req));
    res.json({
      ok: true,
      timestamp: snapshot.timestamp,
      topBullish: snapshot.topBullish,
      topBearish: snapshot.topBearish
    });
  } catch (err) {
    res.status(500).json({ ok: false, error: (err as Error).message });
  }
});

orderflowRouter.get('/provider-status', (_req: Request, res: Response) => {
  res.json({
    ok: true,
    providers: {
      indian: { name: 'Yahoo Finance / NSE Fallback', depthAvailable: false, openInterestAvailable: false },
      crypto: { name: 'Binance Public Spot API', depthAvailable: false, openInterestAvailable: false },
      forex: { name: 'Swissquote / Biquote / Yahoo', depthAvailable: false, openInterestAvailable: false }
    },
    timestamp: Date.now()
  });
});

// Legacy / lightweight endpoints preserved for backward compatibility
orderflowRouter.get('/ranking', async (req: Request, res: Response) => {
  try {
    const userId = resolveUserId(req);
    const rules = userRulesStore.get(userId) ?? DEFAULT_ORDERFLOW_RULES;
    const timeframe = typeof req.query.timeframe === 'string' ? req.query.timeframe : '15m';
    const mode = req.query.mode === 'demo' ? 'demo' : 'live';
    const symbolsParam = typeof req.query.symbols === 'string'
      ? req.query.symbols.split(',').map(s => s.trim()).filter(Boolean)
      : rules.watchlist;

    const { rankings, signals } = await rankOrderFlowSymbols(symbolsParam, timeframe, rules, mode);
    res.json({ ok: true, timeframe, mode, rankings, signalsCount: signals.length });
  } catch (err) {
    res.status(500).json({ ok: false, error: (err as Error).message });
  }
});

orderflowRouter.get('/signals', async (req: Request, res: Response) => {
  try {
    const userId = resolveUserId(req);
    const q = parseSnapshotQuery(req);
    const snapshot = await buildOrderFlowSnapshot(q);

    for (const sig of snapshot.signals) {
      dispatchNotification({
        tenantId: 'default',
        userId,
        category: 'STRATEGY_SIGNAL',
        title: `Order Block ${sig.signalType}: ${sig.symbol}`,
        message: sig.message
      });
    }

    res.json({ ok: true, timeframe: q.timeframe, signals: snapshot.signals });
  } catch (err) {
    res.status(500).json({ ok: false, error: (err as Error).message });
  }
});

orderflowRouter.get('/rules', (req: Request, res: Response) => {
  const userId = resolveUserId(req);
  res.json({ ok: true, rules: userRulesStore.get(userId) ?? DEFAULT_ORDERFLOW_RULES });
});

async function saveRulesHandler(req: Request, res: Response): Promise<void> {
  try {
    const userId = resolveUserId(req);
    const body = req.body ?? {};
    const prev = userRulesStore.get(userId) ?? DEFAULT_ORDERFLOW_RULES;
    const nextRules: OrderFlowRuleConfig = {
      userId,
      topN: Number(body.topN ?? prev.topN),
      minAgree: Number(body.minAgree ?? prev.minAgree),
      obProximityPct: Number(body.obProximityPct ?? prev.obProximityPct),
      cooldownMinutes: Number(body.cooldownMinutes ?? prev.cooldownMinutes),
      minPrice: Number(body.minPrice ?? prev.minPrice),
      watchlist: Array.isArray(body.watchlist) && body.watchlist.length > 0
        ? body.watchlist.map((s: unknown) => String(s).trim()).filter(Boolean)
        : prev.watchlist,
      updatedAt: Date.now()
    };

    userRulesStore.set(userId, nextRules);

    if (isDatabasePersistenceEnabled()) {
      await ensureRulesTable();
      await withDbTransaction(async client => {
        await client.query(
          `INSERT INTO orderflow_rules (user_id, rules_json, updated_at)
           VALUES ($1, $2, $3)
           ON CONFLICT (user_id) DO UPDATE SET
             rules_json = EXCLUDED.rules_json,
             updated_at = EXCLUDED.updated_at`,
          [userId, JSON.stringify(nextRules), nextRules.updatedAt]
        );
      });
    }

    res.status(200).json({ ok: true, rules: nextRules });
  } catch (err) {
    res.status(400).json({ ok: false, error: (err as Error).message });
  }
}

orderflowRouter.post('/rules', saveRulesHandler);
orderflowRouter.patch('/rules', saveRulesHandler);
