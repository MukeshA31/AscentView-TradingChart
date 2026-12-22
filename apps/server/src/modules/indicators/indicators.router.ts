import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { Router, Request, Response } from 'express';
import { AuthenticatedRequest, requireAuth } from '../../middleware/auth.middleware';
import { hasAdminPermission } from '../admin/admin-rbac.service';

export type IndicatorVisibility =
  | 'PRIVATE'
  | 'PENDING_APPROVAL'
  | 'PUBLIC'
  | 'REJECTED'
  | 'UNPUBLISHED'
  | 'ARCHIVED';

export type IndicatorApprovalStatus =
  | 'DRAFT'
  | 'PENDING_APPROVAL'
  | 'APPROVED'
  | 'REJECTED'
  | 'UNPUBLISHED'
  | 'ARCHIVED';

export interface IndicatorApprovalRecord {
  id: string;
  adminId?: string;
  previousStatus: IndicatorApprovalStatus;
  newStatus: IndicatorApprovalStatus;
  reason?: string;
  versionReviewed: number;
  timestamp: number;
}

export interface StoredCustomIndicator {
  id: string;
  version: number;
  userId: string;
  creatorType: 'admin' | 'user';
  creatorName: string;
  name: string;
  shortName: string;
  description: string;
  category: string;
  isOverlay: boolean;
  visibility: IndicatorVisibility;
  approvalStatus: IndicatorApprovalStatus;
  supportedTimeframes: string[];
  supportedAssetClasses: string[];
  inputs: {
    id: string;
    label: string;
    type?: 'number' | 'bool' | 'select' | 'color' | 'string';
    defaultValue: any;
    options?: { label: string; value: any }[];
    min?: number;
    max?: number;
    step?: number;
    group?: string;
    tooltip?: string;
  }[];
  plots: { id: string; label: string; formula: string; color: string; lineWidth: number; plotType: 'line' | 'histogram' }[];
  referenceLevels: number[];
  engineType?: 'formula' | 'luxalgo-smc';
  pineScript?: string;
  approvedByAdminId?: string;
  publishedAt?: number;
  rejectionReason?: string;
  usageCount: number;
  approvalHistory: IndicatorApprovalRecord[];
  versionHistory: { version: number; updatedAt: number; summary?: string }[];
  createdAt: number;
  updatedAt: number;
}

const DATA_DIR = path.resolve(process.cwd(), 'data');
const STORE_PATH = path.join(DATA_DIR, 'custom-indicators.json');

function loadStore(): StoredCustomIndicator[] {
  if (process.env.NODE_ENV === 'test') return [];
  try {
    if (!fs.existsSync(STORE_PATH)) return [];
    const raw = fs.readFileSync(STORE_PATH, 'utf8');
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.map(migrateDefinition) : [];
  } catch {
    return [];
  }
}

function saveStore(items: StoredCustomIndicator[]): void {
  if (process.env.NODE_ENV === 'test') return;
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    fs.writeFileSync(STORE_PATH, JSON.stringify(items, null, 2), 'utf8');
  } catch (err) {
    console.warn('[IndicatorsRouter] Failed to persist custom indicators:', err);
  }
}

function migrateDefinition(raw: any): StoredCustomIndicator {
  const version = Number(raw.version) || 1;
  const updatedAt = Number(raw.updatedAt) || Date.now();
  return {
    id: String(raw.id || `cust_${Date.now()}`),
    version,
    userId: String(raw.userId || '00000000-0000-0000-0000-000000000001'),
    creatorType: raw.creatorType === 'admin' ? 'admin' : 'user',
    creatorName: String(raw.creatorName || 'Trader'),
    name: String(raw.name || 'Custom Indicator'),
    shortName: String(raw.shortName || 'CUST'),
    description: String(raw.description || ''),
    category: String(raw.category || 'custom'),
    isOverlay: Boolean(raw.isOverlay),
    visibility: raw.visibility || 'PRIVATE',
    approvalStatus: raw.approvalStatus || 'DRAFT',
    supportedTimeframes: Array.isArray(raw.supportedTimeframes) ? raw.supportedTimeframes : ['1m', '5m', '15m', '1h', '4h', 'D'],
    supportedAssetClasses: Array.isArray(raw.supportedAssetClasses) ? raw.supportedAssetClasses : ['stock', 'forex', 'crypto'],
    inputs: Array.isArray(raw.inputs) ? raw.inputs : [],
    plots: Array.isArray(raw.plots) ? raw.plots : [],
    referenceLevels: Array.isArray(raw.referenceLevels) ? raw.referenceLevels : [],
    engineType: raw.engineType === 'luxalgo-smc' ? 'luxalgo-smc' : 'formula',
    pineScript: typeof raw.pineScript === 'string' ? raw.pineScript : undefined,
    approvedByAdminId: raw.approvedByAdminId,
    publishedAt: raw.publishedAt,
    rejectionReason: raw.rejectionReason,
    usageCount: Number(raw.usageCount) || 0,
    approvalHistory: Array.isArray(raw.approvalHistory) ? raw.approvalHistory : [],
    versionHistory: Array.isArray(raw.versionHistory) ? raw.versionHistory : [{ version, updatedAt }],
    createdAt: Number(raw.createdAt) || Date.now(),
    updatedAt,
  };
}

const router = Router();
let memoryStore: StoredCustomIndicator[] = loadStore();

export function resetIndicatorsStoreForTest(): void {
  memoryStore = [];
}

export function getIndicatorCountForUser(userId: string): number {
  return memoryStore.filter(i => i.userId === userId).length;
}

export function listAllIndicatorsForAdmin(filters?: {
  creatorType?: string;
  visibility?: string;
  approvalStatus?: string;
  q?: string;
}): StoredCustomIndicator[] {
  const q = (filters?.q || '').trim().toLowerCase();
  return memoryStore
    .filter(ind => {
      if (filters?.creatorType && ind.creatorType !== filters.creatorType) return false;
      if (filters?.visibility && ind.visibility !== filters.visibility) return false;
      if (filters?.approvalStatus && ind.approvalStatus !== filters.approvalStatus) return false;
      if (q) {
        const hay = `${ind.name} ${ind.shortName} ${ind.description} ${ind.creatorName} ${ind.id}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    })
    .sort((a, b) => b.updatedAt - a.updatedAt);
}

export function getIndicatorByIdForAdmin(id: string): StoredCustomIndicator | undefined {
  return memoryStore.find(i => i.id === id);
}

export function createAdminIndicator(
  adminId: string,
  adminName: string,
  body: any,
  publishImmediately: boolean = false
): StoredCustomIndicator {
  const now = Date.now();
  const created = migrateDefinition({
    ...body,
    id: body.id && typeof body.id === 'string' ? body.id : `adm_ind_${now}_${Math.random().toString(36).slice(2, 6)}`,
    version: 1,
    userId: adminId,
    creatorType: 'admin',
    creatorName: adminName,
    shortName: String(body.shortName || String(body.name || 'IND').slice(0, 8).toUpperCase()),
    visibility: publishImmediately ? 'PUBLIC' : 'PRIVATE',
    approvalStatus: publishImmediately ? 'APPROVED' : 'DRAFT',
    approvedByAdminId: publishImmediately ? adminId : undefined,
    publishedAt: publishImmediately ? now : undefined,
    createdAt: now,
    updatedAt: now,
  });
  memoryStore = [created, ...memoryStore];
  saveStore(memoryStore);
  return created;
}

export function reviewIndicatorForAdmin(params: {
  id: string;
  adminId: string;
  action: 'approve' | 'reject' | 'request_changes' | 'unpublish' | 'archive';
  reason?: string;
}): StoredCustomIndicator | null {
  const idx = memoryStore.findIndex(i => i.id === params.id);
  if (idx === -1) return null;
  const ind = memoryStore[idx];
  const prevStatus = ind.approvalStatus;
  const now = Date.now();

  if (params.action === 'approve') {
    ind.visibility = 'PUBLIC';
    ind.approvalStatus = 'APPROVED';
    ind.approvedByAdminId = params.adminId;
    ind.publishedAt = now;
    ind.rejectionReason = undefined;
  } else if (params.action === 'reject' || params.action === 'request_changes') {
    ind.visibility = 'REJECTED';
    ind.approvalStatus = 'REJECTED';
    ind.rejectionReason = params.reason || 'Changes requested by administrator';
  } else if (params.action === 'unpublish') {
    ind.visibility = 'UNPUBLISHED';
    ind.approvalStatus = 'UNPUBLISHED';
    ind.rejectionReason = params.reason;
  } else if (params.action === 'archive') {
    ind.visibility = 'ARCHIVED';
    ind.approvalStatus = 'ARCHIVED';
    ind.rejectionReason = params.reason;
  }

  ind.updatedAt = now;
  ind.approvalHistory.push({
    id: crypto.randomUUID(),
    adminId: params.adminId,
    previousStatus: prevStatus,
    newStatus: ind.approvalStatus,
    reason: params.reason,
    versionReviewed: ind.version,
    timestamp: now,
  });
  saveStore(memoryStore);
  return ind;
}

// GET /api/v1/indicators/public (Public Indicator Library — approved & published only)
router.get('/public', (req: Request, res: Response) => {
  const q = String(req.query.q || '').trim().toLowerCase();
  const category = String(req.query.category || '').trim().toLowerCase();
  const creator = String(req.query.creator || '').trim().toLowerCase();
  const sort = String(req.query.sort || 'recent');

  let list = memoryStore.filter(
    i => i.visibility === 'PUBLIC' && i.approvalStatus === 'APPROVED'
  );

  if (q) {
    list = list.filter(i =>
      `${i.name} ${i.shortName} ${i.description} ${i.creatorName}`.toLowerCase().includes(q)
    );
  }
  if (category && category !== 'all') {
    list = list.filter(i => i.category.toLowerCase() === category);
  }
  if (creator) {
    list = list.filter(i => i.creatorName.toLowerCase().includes(creator));
  }

  if (sort === 'popular') {
    list = [...list].sort((a, b) => b.usageCount - a.usageCount);
  } else {
    list = [...list].sort((a, b) => (b.publishedAt || b.updatedAt) - (a.publishedAt || a.updatedAt));
  }

  return res.json(list);
});

router.use(requireAuth);

// GET /api/v1/indicators/custom
router.get('/custom', (req: AuthenticatedRequest, res: Response) => {
  const userId = req.authUser!.id;
  const list = memoryStore.filter(item => item.userId === userId);
  return res.json(list);
});

// GET /api/v1/indicators/custom/:id (strict ownership/visibility check)
router.get('/custom/:id', (req: AuthenticatedRequest, res: Response) => {
  const ind = memoryStore.find(i => i.id === req.params.id);
  if (!ind) return res.status(404).json({ error: 'Custom indicator not found' });

  const isOwner = ind.userId === req.authUser!.id;
  const isPublic = ind.visibility === 'PUBLIC' && ind.approvalStatus === 'APPROVED';
  const isAdminReader = hasAdminPermission(req.authUser!, 'admin:indicators:read');

  if (!isOwner && !isPublic && !isAdminReader) {
    return res.status(403).json({ error: 'Forbidden: private indicator' });
  }
  return res.json(ind);
});

// POST /api/v1/indicators/custom/:id/publish (direct publish by owner for public community use)
router.post('/custom/:id/publish', (req: AuthenticatedRequest, res: Response) => {
  const ind = memoryStore.find(i => i.id === req.params.id);
  if (!ind) return res.status(404).json({ error: 'Custom indicator not found' });
  if (ind.userId !== req.authUser!.id) {
    return res.status(403).json({ error: 'Forbidden: only the creator can publish this script' });
  }
  const now = Date.now();
  ind.visibility = 'PUBLIC';
  ind.approvalStatus = 'APPROVED';
  ind.publishedAt = now;
  ind.updatedAt = now;
  saveStore(memoryStore);
  return res.json(ind);
});

// POST /api/v1/indicators/custom
router.post('/custom', (req: AuthenticatedRequest, res: Response) => {
  const userId = req.authUser!.id;
  const body = req.body || {};
  const name = String(body.name || '').trim();
  if (!name) {
    return res.status(400).json({ error: 'Indicator name is required' });
  }
  if (!Array.isArray(body.plots) || body.plots.length === 0 || !body.plots[0]?.formula) {
    return res.status(400).json({ error: 'At least one plot with a formula is required' });
  }

  const now = Date.now();
  const created: StoredCustomIndicator = migrateDefinition({
    ...body,
    id: body.id && typeof body.id === 'string' ? body.id : `cust_${now}_${Math.random().toString(36).slice(2, 7)}`,
    version: Number(body.version) || 1,
    userId,
    creatorType: 'user',
    creatorName: req.authUser!.fullName || req.authUser!.email,
    visibility: 'PRIVATE',
    approvalStatus: 'DRAFT',
    name,
    shortName: String(body.shortName || name.slice(0, 8).toUpperCase()),
    createdAt: now,
    updatedAt: now,
  });

  memoryStore = [created, ...memoryStore.filter(i => i.id !== created.id)];
  saveStore(memoryStore);
  return res.status(201).json(created);
});

// PUT /api/v1/indicators/custom/:id
router.put('/custom/:id', (req: AuthenticatedRequest, res: Response) => {
  const userId = req.authUser!.id;
  const idx = memoryStore.findIndex(i => i.id === req.params.id);
  if (idx === -1) return res.status(404).json({ error: 'Custom indicator not found' });
  if (memoryStore[idx].userId !== userId) return res.status(403).json({ error: 'Forbidden' });

  const existing = memoryStore[idx];
  const body = req.body || {};
  const codeChanged =
    (body.plots && JSON.stringify(body.plots) !== JSON.stringify(existing.plots)) ||
    (body.inputs && JSON.stringify(body.inputs) !== JSON.stringify(existing.inputs));

  const nextVersion = (existing.version || 1) + 1;
  const now = Date.now();
  const updated: StoredCustomIndicator = migrateDefinition({
    ...existing,
    ...body,
    id: existing.id,
    userId,
    creatorType: existing.creatorType,
    creatorName: existing.creatorName,
    version: nextVersion,
    // Material code changes require reapproval
    visibility: codeChanged ? 'PRIVATE' : existing.visibility,
    approvalStatus: codeChanged ? 'DRAFT' : existing.approvalStatus,
    versionHistory: [
      ...(existing.versionHistory || []),
      { version: nextVersion, updatedAt: now, summary: codeChanged ? 'Code updated (reapproval required)' : 'Metadata updated' },
    ],
    createdAt: existing.createdAt,
    updatedAt: now,
  });

  memoryStore[idx] = updated;
  saveStore(memoryStore);
  return res.json(updated);
});

// POST /api/v1/indicators/custom/:id/submit (Submit private/rejected indicator for admin publishing approval)
router.post('/custom/:id/submit', (req: AuthenticatedRequest, res: Response) => {
  const userId = req.authUser!.id;
  const idx = memoryStore.findIndex(i => i.id === req.params.id);
  if (idx === -1) return res.status(404).json({ error: 'Custom indicator not found' });

  const ind = memoryStore[idx];
  if (ind.userId !== userId) return res.status(403).json({ error: 'Forbidden' });
  if (ind.approvalStatus === 'PENDING_APPROVAL') {
    return res.status(409).json({ error: 'Indicator version is already pending approval' });
  }
  if (!ind.name || !ind.plots?.length || !ind.plots[0]?.formula) {
    return res.status(400).json({ error: 'Valid name and plot formula are required before submission' });
  }

  const prevStatus = ind.approvalStatus;
  ind.visibility = 'PENDING_APPROVAL';
  ind.approvalStatus = 'PENDING_APPROVAL';
  ind.rejectionReason = undefined;
  ind.updatedAt = Date.now();
  ind.approvalHistory.push({
    id: crypto.randomUUID(),
    previousStatus: prevStatus,
    newStatus: 'PENDING_APPROVAL',
    reason: 'Submitted by creator for public publishing',
    versionReviewed: ind.version,
    timestamp: ind.updatedAt,
  });

  saveStore(memoryStore);
  return res.json(ind);
});

// POST /api/v1/indicators/custom/:id/duplicate
router.post('/custom/:id/duplicate', (req: AuthenticatedRequest, res: Response) => {
  const userId = req.authUser!.id;
  const src = memoryStore.find(i => i.id === req.params.id);
  if (!src) return res.status(404).json({ error: 'Custom indicator not found' });
  if (src.userId !== userId && src.visibility !== 'PUBLIC') return res.status(403).json({ error: 'Forbidden' });

  const now = Date.now();
  const copy: StoredCustomIndicator = {
    ...src,
    id: `cust_${now}_${Math.random().toString(36).slice(2, 7)}`,
    userId,
    creatorType: 'user',
    creatorName: req.authUser!.fullName || req.authUser!.email,
    visibility: 'PRIVATE',
    approvalStatus: 'DRAFT',
    name: `${src.name} (Copy)`,
    shortName: `${src.shortName}_2`,
    version: 1,
    usageCount: 0,
    approvalHistory: [],
    versionHistory: [{ version: 1, updatedAt: now }],
    createdAt: now,
    updatedAt: now,
  };
  memoryStore = [copy, ...memoryStore];
  saveStore(memoryStore);
  return res.status(201).json(copy);
});

// DELETE /api/v1/indicators/custom/:id
router.delete('/custom/:id', (req: AuthenticatedRequest, res: Response) => {
  const userId = req.authUser!.id;
  const src = memoryStore.find(i => i.id === req.params.id);
  if (!src) return res.status(404).json({ error: 'Custom indicator not found' });
  if (src.userId !== userId) return res.status(403).json({ error: 'Forbidden' });

  memoryStore = memoryStore.filter(i => i.id !== req.params.id);
  saveStore(memoryStore);
  return res.json({ deleted: true, id: req.params.id });
});

export const indicatorsRouter = router;
