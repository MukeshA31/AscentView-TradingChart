import crypto from 'crypto';
import {
  Organization,
  SaasPermission,
  TenantMembership,
  TenantRole,
  TenantScopedResource,
  Workspace
} from './saas.types';
import { DomainPersistence } from '../persistence/domain-persistence.service';

const ROLE_PERMISSIONS: Record<TenantRole, SaasPermission[]> = {
  SUPER_ADMIN: [
    'MARKET_ANALYSIS',
    'STRATEGY_CONFIG',
    'BACKTESTING',
    'AI_COPILOT',
    'PAPER_TRADING',
    'BROKER_CONNECTIONS',
    'LIVE_EXECUTION',
    'BILLING',
    'ORG_MANAGEMENT'
  ],
  ORG_ADMIN: [
    'MARKET_ANALYSIS',
    'STRATEGY_CONFIG',
    'BACKTESTING',
    'AI_COPILOT',
    'PAPER_TRADING',
    'BROKER_CONNECTIONS',
    'LIVE_EXECUTION',
    'BILLING',
    'ORG_MANAGEMENT'
  ],
  TRADER: [
    'MARKET_ANALYSIS',
    'STRATEGY_CONFIG',
    'BACKTESTING',
    'AI_COPILOT',
    'PAPER_TRADING',
    'BROKER_CONNECTIONS',
    'LIVE_EXECUTION'
  ],
  ANALYST: ['MARKET_ANALYSIS', 'STRATEGY_CONFIG', 'BACKTESTING', 'AI_COPILOT', 'PAPER_TRADING'],
  READ_ONLY: ['MARKET_ANALYSIS'] // Least-privilege default
};

const organizations = new Map<string, Organization>();
const workspaces = new Map<string, Workspace>();
const memberships: TenantMembership[] = [];

export function createOrganization(name: string, ownerUserId: string): Organization {
  const org: Organization = {
    id: `org_${crypto.randomUUID().slice(0, 8)}`,
    name,
    ownerUserId,
    createdAt: Date.now()
  };
  const membership: TenantMembership = { tenantId: org.id, userId: ownerUserId, role: 'ORG_ADMIN', addedAt: Date.now() };
  organizations.set(org.id, org);
  memberships.push(membership);
  DomainPersistence.saveOrganizationAndOwner(org, membership);
  return org;
}

export function createWorkspace(tenantId: string, actorUserId: string, name: string): Workspace {
  requireTenantPermission(tenantId, actorUserId, 'ORG_MANAGEMENT');
  const ws: Workspace = {
    id: `ws_${crypto.randomUUID().slice(0, 8)}`,
    tenantId,
    name,
    createdAt: Date.now()
  };
  workspaces.set(ws.id, ws);
  return ws;
}

export function assignTenantRole(
  tenantId: string,
  actorUserId: string,
  targetUserId: string,
  role: TenantRole = 'READ_ONLY'
): TenantMembership {
  requireTenantPermission(tenantId, actorUserId, 'ORG_MANAGEMENT');
  const existing = memberships.find(m => m.tenantId === tenantId && m.userId === targetUserId);
  if (existing) {
    existing.role = role;
    return existing;
  }
  const m: TenantMembership = { tenantId, userId: targetUserId, role, addedAt: Date.now() };
  memberships.push(m);
  return m;
}

export function getUserRoleInTenant(tenantId: string, userId: string): TenantRole | null {
  return memberships.find(m => m.tenantId === tenantId && m.userId === userId)?.role ?? null;
}

export function hasTenantPermission(tenantId: string, userId: string, permission: SaasPermission): boolean {
  const role = getUserRoleInTenant(tenantId, userId);
  if (!role) return false;
  return ROLE_PERMISSIONS[role].includes(permission);
}

export function requireTenantAccess(tenantId: string, userId: string): TenantRole {
  const role = getUserRoleInTenant(tenantId, userId);
  if (!role) {
    throw new Error(`Tenant isolation violation: user ${userId} has no access to tenant ${tenantId}`);
  }
  return role;
}

export function requireTenantPermission(tenantId: string, userId: string, permission: SaasPermission): void {
  requireTenantAccess(tenantId, userId);
  if (!hasTenantPermission(tenantId, userId, permission)) {
    throw new Error(`Permission denied: ${permission} required in tenant ${tenantId}`);
  }
}

export function scopeResourcesByTenant<T extends TenantScopedResource>(
  resources: T[],
  tenantId: string,
  userId: string
): T[] {
  requireTenantAccess(tenantId, userId);
  return resources.filter(r => r.tenantId === tenantId);
}

export function listUserOrganizations(userId: string): Organization[] {
  const tenantIds = new Set(memberships.filter(m => m.userId === userId).map(m => m.tenantId));
  return Array.from(organizations.values()).filter(o => tenantIds.has(o.id));
}

export function listTenantWorkspaces(tenantId: string, userId: string): Workspace[] {
  requireTenantAccess(tenantId, userId);
  return Array.from(workspaces.values()).filter(w => w.tenantId === tenantId);
}

export function resetTenantRbacForTests(): void {
  organizations.clear();
  workspaces.clear();
  memberships.length = 0;
}
