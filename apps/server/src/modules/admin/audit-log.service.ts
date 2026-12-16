import crypto from 'crypto';
import fs from 'fs';
import path from 'path';

export interface AdminAuditLogEntry {
  id: string;
  actorId: string;
  actorEmail?: string;
  actorRole: string;
  action: string;
  targetType:
    | 'user'
    | 'workspace'
    | 'subscription'
    | 'indicator'
    | 'strategy'
    | 'role'
    | 'settings'
    | 'auth';
  targetId: string;
  previousState?: any;
  newState?: any;
  reason?: string;
  ipAddress?: string;
  timestamp: number;
}

const DATA_DIR = path.resolve(process.cwd(), 'data');
const AUDIT_PATH = path.join(DATA_DIR, 'admin-audit-logs.json');

let auditLogs: AdminAuditLogEntry[] = loadLogs();

function loadLogs(): AdminAuditLogEntry[] {
  if (process.env.NODE_ENV === 'test') return [];
  try {
    if (!fs.existsSync(AUDIT_PATH)) return [];
    const parsed = JSON.parse(fs.readFileSync(AUDIT_PATH, 'utf8'));
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function persistLogs(): void {
  if (process.env.NODE_ENV === 'test') return;
  try {
    if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
    fs.writeFileSync(AUDIT_PATH, JSON.stringify(auditLogs.slice(-5000), null, 2), 'utf8');
  } catch {
    // Non-fatal
  }
}

export function resetAuditLogsForTest(): void {
  auditLogs = [];
}

export function recordAuditLog(
  entry: Omit<AdminAuditLogEntry, 'id' | 'timestamp'>
): AdminAuditLogEntry {
  const full: AdminAuditLogEntry = {
    id: crypto.randomUUID(),
    ...entry,
    timestamp: Date.now(),
  };
  auditLogs.push(full);
  if (auditLogs.length > 5000) auditLogs.shift();
  persistLogs();
  return full;
}

export function queryAuditLogs(params: {
  actorId?: string;
  action?: string;
  targetType?: string;
  q?: string;
  from?: number;
  to?: number;
  limit?: number;
  offset?: number;
}): { items: AdminAuditLogEntry[]; total: number; limit: number; offset: number } {
  const q = (params.q || '').trim().toLowerCase();
  const limit = Math.min(200, Math.max(1, params.limit || 50));
  const offset = Math.max(0, params.offset || 0);

  const filtered = auditLogs
    .filter(log => {
      if (params.actorId && log.actorId !== params.actorId) return false;
      if (params.action && log.action !== params.action) return false;
      if (params.targetType && log.targetType !== params.targetType) return false;
      if (params.from && log.timestamp < params.from) return false;
      if (params.to && log.timestamp > params.to) return false;
      if (q) {
        const hay = `${log.action} ${log.targetType} ${log.targetId} ${log.actorId} ${log.actorEmail || ''} ${log.reason || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    })
    .sort((a, b) => b.timestamp - a.timestamp);

  return {
    items: filtered.slice(offset, offset + limit),
    total: filtered.length,
    limit,
    offset,
  };
}
