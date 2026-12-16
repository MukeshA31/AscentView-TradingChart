import { Router, Request, Response, NextFunction } from 'express';
import { AuthenticatedRequest, requireAuth } from '../../middleware/auth.middleware';
import { getInstrumentRiskSpec } from './risk-manager.service';
import {
  activateKillSwitch,
  cancelPaperOrder,
  closeAllPaperPositions,
  closePaperPosition,
  computePaperAnalytics,
  createPaperAccount,
  deactivateKillSwitch,
  getLatestPaperQuote,
  getRiskConfig,
  getRiskDashboardSnapshot,
  listPaperAccounts,
  modifyPaperOrder,
  modifyPaperPosition,
  previewPaperOrder,
  resetPaperAccount,
  resolveLivePaperQuote,
  submitPaperOrder,
  submitPaperOrderWithLiveQuote,
  updateRiskConfig
} from './paper-trading.service';

export const riskPaperRouter = Router();

function requirePaperAuth(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
  if (process.env.NODE_ENV === 'test' && !req.headers.authorization) {
    next();
    return;
  }
  requireAuth(req, res, next);
}

riskPaperRouter.use(requirePaperAuth);

function getUserId(req: AuthenticatedRequest): string {
  return req.authUser?.id ?? 'local-admin';
}

function getAccountId(req: AuthenticatedRequest): string | undefined {
  const q = req.query?.accountId ?? req.body?.accountId;
  return typeof q === 'string' && q.trim().length > 0 ? q.trim() : undefined;
}

riskPaperRouter.get('/dashboard', (req: AuthenticatedRequest, res: Response) => {
  try {
    const dashboard = getRiskDashboardSnapshot(getAccountId(req), getUserId(req));
    res.json({ ok: true, dashboard });
  } catch (err: any) {
    const status = err?.message === 'FORBIDDEN_PAPER_ACCOUNT' ? 403 : 500;
    res.status(status).json({ ok: false, error: err?.message ?? 'Failed to load paper dashboard' });
  }
});

riskPaperRouter.get('/accounts', (req: AuthenticatedRequest, res: Response) => {
  res.json({ ok: true, accounts: listPaperAccounts(getUserId(req)) });
});

riskPaperRouter.post('/accounts', (req: AuthenticatedRequest, res: Response) => {
  const label = String(req.body?.label ?? 'Paper Account').slice(0, 64);
  const cap = typeof req.body?.startingCapital === 'number' && req.body.startingCapital > 0 ? req.body.startingCapital : 100_000;
  const currency = String(req.body?.currency ?? 'USD').slice(0, 8);
  const account = createPaperAccount(getUserId(req), label, cap, currency);
  res.status(201).json({ ok: true, account });
});

riskPaperRouter.get('/quote/:symbol', async (req: AuthenticatedRequest, res: Response) => {
  const symbol = decodeURIComponent(String(req.params.symbol));
  const spec = getInstrumentRiskSpec(symbol);
  const quote = await resolveLivePaperQuote(symbol);
  res.json({ ok: true, symbol, spec, quote });
});

riskPaperRouter.get('/config', (req: AuthenticatedRequest, res: Response) => {
  res.json({ ok: true, config: getRiskConfig(getAccountId(req), getUserId(req)) });
});

riskPaperRouter.put('/config', (req: AuthenticatedRequest, res: Response) => {
  const updated = updateRiskConfig(req.body ?? {}, getAccountId(req), getUserId(req));
  res.json({ ok: true, config: updated });
});

riskPaperRouter.post('/account/reset', (req: AuthenticatedRequest, res: Response) => {
  const cap = typeof req.body?.startingCapital === 'number' && req.body.startingCapital > 0 ? req.body.startingCapital : 100_000;
  const account = resetPaperAccount(cap, getAccountId(req), getUserId(req));
  res.json({ ok: true, account });
});

riskPaperRouter.post('/orders/preview', (req: AuthenticatedRequest, res: Response) => {
  const proposal = {
    ...req.body,
    userId: getUserId(req),
    accountId: getAccountId(req),
    priceTimestamp: typeof req.body?.priceTimestamp === 'number' ? req.body.priceTimestamp : Date.now()
  };
  const validation = previewPaperOrder(proposal);
  res.json({ ok: validation.status === 'APPROVED', validation });
});

riskPaperRouter.post('/orders', async (req: AuthenticatedRequest, res: Response) => {
  try {
    const proposal = {
      ...req.body,
      userId: getUserId(req),
      accountId: getAccountId(req),
      priceTimestamp: typeof req.body?.priceTimestamp === 'number' ? req.body.priceTimestamp : Date.now()
    };
    const result =
      process.env.NODE_ENV === 'test' && typeof req.body?.entryPrice === 'number' && req.body.entryPrice > 0
        ? submitPaperOrder(proposal)
        : await submitPaperOrderWithLiveQuote(proposal);
    const statusCode = result.validation.status === 'APPROVED' ? 200 : 422;
    res.status(statusCode).json({
      ok: result.validation.status === 'APPROVED',
      ...result
    });
  } catch (err: any) {
    res.status(400).json({ ok: false, error: err?.message ?? 'Order submission failed' });
  }
});

riskPaperRouter.get('/orders', (req: AuthenticatedRequest, res: Response) => {
  const snap = getRiskDashboardSnapshot(getAccountId(req), getUserId(req));
  res.json({ ok: true, orders: snap.pendingOrders });
});

riskPaperRouter.get('/orders/history', (req: AuthenticatedRequest, res: Response) => {
  const snap = getRiskDashboardSnapshot(getAccountId(req), getUserId(req));
  res.json({ ok: true, orders: snap.orderHistory });
});

riskPaperRouter.patch('/orders/:id', (req: AuthenticatedRequest, res: Response) => {
  const order = modifyPaperOrder(
    String(req.params.id),
    {
      price: req.body?.price != null ? Number(req.body.price) : undefined,
      stopPrice: req.body?.stopPrice != null ? Number(req.body.stopPrice) : undefined,
      limitPrice: req.body?.limitPrice != null ? Number(req.body.limitPrice) : undefined,
      stopLoss: req.body?.stopLoss != null ? Number(req.body.stopLoss) : undefined,
      takeProfit: req.body?.takeProfit != null ? Number(req.body.takeProfit) : undefined,
      quantity: req.body?.quantity != null ? Number(req.body.quantity) : undefined
    },
    getAccountId(req),
    getUserId(req)
  );
  if (!order) {
    res.status(404).json({ ok: false, error: 'Working paper order not found' });
    return;
  }
  res.json({ ok: true, order });
});

riskPaperRouter.post('/orders/:id/cancel', (req: AuthenticatedRequest, res: Response) => {
  const order = cancelPaperOrder(String(req.params.id), getAccountId(req), getUserId(req));
  if (!order) {
    res.status(404).json({ ok: false, error: 'Working paper order not found' });
    return;
  }
  res.json({ ok: true, order });
});

riskPaperRouter.delete('/orders/:id', (req: AuthenticatedRequest, res: Response) => {
  const order = cancelPaperOrder(String(req.params.id), getAccountId(req), getUserId(req));
  if (!order) {
    res.status(404).json({ ok: false, error: 'Working paper order not found' });
    return;
  }
  res.json({ ok: true, order });
});

riskPaperRouter.get('/positions', (req: AuthenticatedRequest, res: Response) => {
  const snap = getRiskDashboardSnapshot(getAccountId(req), getUserId(req));
  res.json({ ok: true, positions: snap.openPositions });
});

riskPaperRouter.patch('/positions/:id', (req: AuthenticatedRequest, res: Response) => {
  const { position, error } = modifyPaperPosition(
    String(req.params.id),
    {
      stopLoss: req.body?.stopLoss !== undefined ? Number(req.body.stopLoss) : undefined,
      takeProfit: req.body?.takeProfit !== undefined ? Number(req.body.takeProfit) : undefined
    },
    getAccountId(req),
    getUserId(req)
  );
  if (!position) {
    res.status(error === 'Paper position not found' ? 404 : 422).json({ ok: false, error: error ?? 'Failed to modify position' });
    return;
  }
  res.json({ ok: true, position });
});

riskPaperRouter.post('/positions/:id/close', async (req: AuthenticatedRequest, res: Response) => {
  const snap = getRiskDashboardSnapshot(getAccountId(req), getUserId(req));
  const pos = snap.openPositions.find(p => p.id === String(req.params.id));
  if (!pos) {
    res.status(404).json({ ok: false, error: 'Paper position not found' });
    return;
  }
  let exitPrice = Number(req.body?.exitPrice);
  if (!Number.isFinite(exitPrice) || exitPrice <= 0) {
    const live = await resolveLivePaperQuote(pos.instrument);
    exitPrice = live ? (pos.direction === 'LONG' ? live.bid : live.ask) : pos.currentExecutablePrice || pos.entryPrice;
  }
  const partialQty = req.body?.quantity != null ? Number(req.body.quantity) : undefined;
  const record = closePaperPosition(pos.id, exitPrice, 'MANUAL', 5, getAccountId(req), getUserId(req), partialQty);
  if (!record) {
    res.status(404).json({ ok: false, error: 'Paper position not found' });
    return;
  }
  res.json({ ok: true, trade: record });
});

riskPaperRouter.post('/positions/:id/reverse', async (req: AuthenticatedRequest, res: Response) => {
  const accountId = getAccountId(req);
  const userId = getUserId(req);
  const snap = getRiskDashboardSnapshot(accountId, userId);
  const pos = snap.openPositions.find(p => p.id === String(req.params.id));
  if (!pos) {
    res.status(404).json({ ok: false, error: 'Paper position not found' });
    return;
  }
  const live = await resolveLivePaperQuote(pos.instrument);
  const exitPrice = live ? (pos.direction === 'LONG' ? live.bid : live.ask) : pos.currentExecutablePrice || pos.entryPrice;
  const closed = closePaperPosition(pos.id, exitPrice, 'REVERSE', 5, accountId, userId);
  const reversed = await submitPaperOrderWithLiveQuote({
    accountId,
    userId,
    instrument: pos.instrument,
    direction: pos.direction === 'LONG' ? 'SHORT' : 'LONG',
    orderType: 'MARKET',
    entryPrice: exitPrice,
    sizingMode: 'FIXED_QTY',
    fixedQuantity: pos.quantity,
    leverage: pos.leverage,
    priceTimestamp: Date.now(),
    source: 'MANUAL'
  });
  res.json({ ok: reversed.validation.status === 'APPROVED', closed, ...reversed });
});

riskPaperRouter.post('/positions/close-all', async (req: AuthenticatedRequest, res: Response) => {
  const accountId = getAccountId(req);
  const userId = getUserId(req);
  const snap = getRiskDashboardSnapshot(accountId, userId);
  const priceMap: Record<string, number> = {};
  for (const pos of snap.openPositions) {
    const q = getLatestPaperQuote(pos.instrument) ?? (await resolveLivePaperQuote(pos.instrument));
    if (q) {
      priceMap[pos.instrument] = pos.direction === 'LONG' ? q.bid : q.ask;
    }
  }
  const trades = closeAllPaperPositions(priceMap, accountId, userId);
  res.json({ ok: true, closedCount: trades.length, trades });
});

riskPaperRouter.get('/trades', (req: AuthenticatedRequest, res: Response) => {
  const snap = getRiskDashboardSnapshot(getAccountId(req), getUserId(req));
  res.json({ ok: true, trades: snap.tradeHistory });
});

riskPaperRouter.get('/ledger', (req: AuthenticatedRequest, res: Response) => {
  const snap = getRiskDashboardSnapshot(getAccountId(req), getUserId(req));
  res.json({ ok: true, ledger: snap.balanceHistory });
});

riskPaperRouter.get('/activity', (req: AuthenticatedRequest, res: Response) => {
  const snap = getRiskDashboardSnapshot(getAccountId(req), getUserId(req));
  res.json({ ok: true, activityLog: snap.activityLog });
});

riskPaperRouter.get('/analytics', (req: AuthenticatedRequest, res: Response) => {
  res.json({ ok: true, analytics: computePaperAnalytics(getAccountId(req), getUserId(req)) });
});

riskPaperRouter.post('/kill-switch', (req: AuthenticatedRequest, res: Response) => {
  const active = Boolean(req.body?.active);
  const reason = String(req.body?.reason ?? (active ? 'Manual kill switch activation' : 'Manual resume'));
  const state = active
    ? activateKillSwitch(reason, getUserId(req), getAccountId(req), getUserId(req))
    : deactivateKillSwitch(reason, getUserId(req), getAccountId(req), getUserId(req));
  res.json({ ok: true, killSwitch: state });
});
