import crypto from 'crypto';
import { Router, Response } from 'express';
import { AuthenticatedRequest, requireAuth, requireEntitlement } from '../../middleware/auth.middleware';
import { checkFeatureAccess } from '../auth/entitlement.service';

interface UserResourceItem {
  id: string;
  userId: string;
  name: string;
  payload: any;
  createdAt: number;
}

const userWatchlists: UserResourceItem[] = [];
const userAlerts: UserResourceItem[] = [];
const userWorkspaces: UserResourceItem[] = [];
const userChartIndicators: UserResourceItem[] = [];

export function resetProtectedResourcesForTest(): void {
  userWatchlists.length = 0;
  userAlerts.length = 0;
  userWorkspaces.length = 0;
  userChartIndicators.length = 0;
}

export function getResourceCountsForUser(userId: string): {
  workspaces: number;
  watchlists: number;
  alerts: number;
  chartIndicators: number;
} {
  return {
    workspaces: userWorkspaces.filter(w => w.userId === userId).length,
    watchlists: userWatchlists.filter(w => w.userId === userId).length,
    alerts: userAlerts.filter(a => a.userId === userId).length,
    chartIndicators: userChartIndicators.filter(i => i.userId === userId).length,
  };
}

export function listWorkspacesForAdmin(userId?: string): UserResourceItem[] {
  return userId ? userWorkspaces.filter(w => w.userId === userId) : [...userWorkspaces];
}

export function getWorkspaceByIdForAdmin(workspaceId: string): UserResourceItem | undefined {
  return userWorkspaces.find(w => w.id === workspaceId);
}

const router = Router();
router.use(requireAuth);

// --- CHART INDICATORS (enforces maxActiveIndicatorsPerChart) ---
router.get('/chart-indicators', (req: AuthenticatedRequest, res: Response) => {
  return res.json(userChartIndicators.filter(i => i.userId === req.authUser!.id));
});

router.post('/chart-indicators', (req: AuthenticatedRequest, res: Response) => {
  const userId = req.authUser!.id;
  const chartId = String(req.body?.chartId || 'pane-0');
  const existingOnChart = userChartIndicators.filter(
    i => i.userId === userId && i.payload?.chartId === chartId
  ).length;
  const decision = checkFeatureAccess(req.authUser!, 'maxActiveIndicatorsPerChart', existingOnChart);
  if (!decision.allowed) {
    return res.status(403).json(decision);
  }
  const item: UserResourceItem = {
    id: crypto.randomUUID(),
    userId,
    name: String(req.body?.type || 'ema'),
    payload: { ...req.body, chartId },
    createdAt: Date.now(),
  };
  userChartIndicators.push(item);
  return res.status(201).json(item);
});

// --- WATCHLISTS (enforces maxWatchlists) ---
router.get('/watchlists', (req: AuthenticatedRequest, res: Response) => {
  return res.json(userWatchlists.filter(w => w.userId === req.authUser!.id));
});

router.post('/watchlists', (req: AuthenticatedRequest, res: Response) => {
  const userId = req.authUser!.id;
  const count = userWatchlists.filter(w => w.userId === userId).length;
  const decision = checkFeatureAccess(req.authUser!, 'maxWatchlists', count);
  if (!decision.allowed) {
    return res.status(403).json(decision);
  }
  const item: UserResourceItem = {
    id: crypto.randomUUID(),
    userId,
    name: String(req.body?.name || 'Watchlist'),
    payload: req.body || {},
    createdAt: Date.now(),
  };
  userWatchlists.push(item);
  return res.status(201).json(item);
});

// --- ALERTS (enforces maxAlerts) ---
router.get('/alerts', (req: AuthenticatedRequest, res: Response) => {
  return res.json(userAlerts.filter(a => a.userId === req.authUser!.id));
});

router.post('/alerts', (req: AuthenticatedRequest, res: Response) => {
  const userId = req.authUser!.id;
  const count = userAlerts.filter(a => a.userId === userId).length;
  const decision = checkFeatureAccess(req.authUser!, 'maxAlerts', count);
  if (!decision.allowed) {
    return res.status(403).json(decision);
  }
  const item: UserResourceItem = {
    id: crypto.randomUUID(),
    userId,
    name: String(req.body?.symbol || 'ALERT'),
    payload: req.body || {},
    createdAt: Date.now(),
  };
  userAlerts.push(item);
  return res.status(201).json(item);
});

// --- WORKSPACES (enforces maxChartsPerWorkspace) ---
router.get('/workspaces', (req: AuthenticatedRequest, res: Response) => {
  return res.json(userWorkspaces.filter(w => w.userId === req.authUser!.id));
});

router.post('/workspaces', (req: AuthenticatedRequest, res: Response) => {
  const chartCount = Math.max(1, Number(req.body?.chartCount || 1));
  const decision = checkFeatureAccess(req.authUser!, 'maxChartsPerWorkspace', chartCount - 1);
  if (!decision.allowed) {
    return res.status(403).json(decision);
  }
  const item: UserResourceItem = {
    id: crypto.randomUUID(),
    userId: req.authUser!.id,
    name: String(req.body?.name || 'Workspace'),
    payload: req.body || {},
    createdAt: Date.now(),
  };
  userWorkspaces.push(item);
  return res.status(201).json(item);
});

// --- FEATURE-GATED ENDPOINTS ---
router.post('/replay/start', requireEntitlement('hasReplayMode'), (req: AuthenticatedRequest, res: Response) => {
  return res.json({ allowed: true, symbol: req.body?.symbol || 'NSE:RELIANCE' });
});

router.post('/strategy/backtest', requireEntitlement('hasBacktestingLab'), (req: AuthenticatedRequest, res: Response) => {
  return res.json({ allowed: true, strategy: req.body?.name || 'Backtest' });
});

router.post('/ai/analyze', requireEntitlement('hasAIAnalysis'), (req: AuthenticatedRequest, res: Response) => {
  return res.json({ allowed: true, symbol: req.body?.symbol || 'NSE:RELIANCE' });
});

router.get('/export/csv', requireEntitlement('exportDataPermitted'), (_req: AuthenticatedRequest, res: Response) => {
  res.setHeader('Content-Type', 'text/csv');
  return res.send('timestamp,open,high,low,close,volume\n');
});

export const protectedRouter = router;
