import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable } from 'rxjs';

const API_BASE = 'http://localhost:4000/api/v1/admin';

@Injectable({ providedIn: 'root' })
export class AdminApiService {
  private readonly http = inject(HttpClient);

  getOverview(range: string = '30d', from?: number, to?: number): Observable<any> {
    let url = `${API_BASE}/overview?range=${encodeURIComponent(range)}`;
    if (range === 'custom' && from && to) {
      url += `&from=${from}&to=${to}`;
    }
    return this.http.get<any>(url);
  }

  getMe(): Observable<any> {
    return this.http.get<any>(`${API_BASE}/me`);
  }

  getUsers(params: {
    q?: string;
    planId?: string;
    accountStatus?: string;
    subscriptionStatus?: string;
    limit?: number;
    offset?: number;
  }): Observable<any> {
    const qs = new URLSearchParams();
    if (params.q) qs.set('q', params.q);
    if (params.planId && params.planId !== 'all') qs.set('planId', params.planId);
    if (params.accountStatus && params.accountStatus !== 'all') qs.set('accountStatus', params.accountStatus);
    if (params.subscriptionStatus && params.subscriptionStatus !== 'all') qs.set('subscriptionStatus', params.subscriptionStatus);
    if (params.limit) qs.set('limit', String(params.limit));
    if (params.offset !== undefined) qs.set('offset', String(params.offset));
    return this.http.get<any>(`${API_BASE}/users?${qs.toString()}`);
  }

  getUserDetail(id: string): Observable<any> {
    return this.http.get<any>(`${API_BASE}/users/${encodeURIComponent(id)}`);
  }

  updateUserStatus(id: string, accountStatus: 'active' | 'suspended', reason: string): Observable<any> {
    return this.http.patch<any>(`${API_BASE}/users/${encodeURIComponent(id)}/status`, { accountStatus, reason });
  }

  updateUserRole(id: string, payload: any): Observable<any> {
    return this.http.patch<any>(`${API_BASE}/users/${encodeURIComponent(id)}/role`, payload);
  }

  getSubscriptions(): Observable<any> {
    return this.http.get<any>(`${API_BASE}/subscriptions`);
  }

  adjustUserSubscription(id: string, planId: string, billingCycle: string, reason: string): Observable<any> {
    return this.http.post<any>(`${API_BASE}/users/${encodeURIComponent(id)}/subscription`, {
      planId,
      billingCycle,
      reason,
    });
  }

  getWorkspaces(userId?: string): Observable<any[]> {
    const url = userId ? `${API_BASE}/workspaces?userId=${encodeURIComponent(userId)}` : `${API_BASE}/workspaces`;
    return this.http.get<any[]>(url);
  }

  inspectWorkspace(id: string): Observable<any> {
    return this.http.get<any>(`${API_BASE}/workspaces/${encodeURIComponent(id)}/inspect`);
  }

  getIndicators(params?: { creatorType?: string; visibility?: string; approvalStatus?: string; q?: string }): Observable<any[]> {
    const qs = new URLSearchParams();
    if (params?.creatorType && params.creatorType !== 'all') qs.set('creatorType', params.creatorType);
    if (params?.visibility && params.visibility !== 'all') qs.set('visibility', params.visibility);
    if (params?.approvalStatus && params.approvalStatus !== 'all') qs.set('approvalStatus', params.approvalStatus);
    if (params?.q) qs.set('q', params.q);
    return this.http.get<any[]>(`${API_BASE}/indicators?${qs.toString()}`);
  }

  createIndicator(payload: any): Observable<any> {
    return this.http.post<any>(`${API_BASE}/indicators`, payload);
  }

  reviewIndicator(id: string, action: 'approve' | 'reject' | 'request_changes' | 'unpublish' | 'archive', reason?: string): Observable<any> {
    return this.http.post<any>(`${API_BASE}/indicators/${encodeURIComponent(id)}/review`, { action, reason });
  }

  getPublicIndicators(q: string = '', category: string = 'all', sort: string = 'recent'): Observable<any[]> {
    return this.http.get<any[]>(
      `http://localhost:4000/api/v1/indicators/public?q=${encodeURIComponent(q)}&category=${encodeURIComponent(category)}&sort=${encodeURIComponent(sort)}`
    );
  }

  getStrategies(params?: { status?: string; strategyType?: string; creatorType?: string; q?: string }): Observable<any[]> {
    const qs = new URLSearchParams();
    if (params?.status && params.status !== 'all') qs.set('status', params.status);
    if (params?.strategyType && params.strategyType !== 'all') qs.set('strategyType', params.strategyType);
    if (params?.creatorType && params.creatorType !== 'all') qs.set('creatorType', params.creatorType);
    if (params?.q) qs.set('q', params.q);
    return this.http.get<any[]>(`${API_BASE}/strategies?${qs.toString()}`);
  }

  createStrategy(payload: any): Observable<any> {
    return this.http.post<any>(`${API_BASE}/strategies`, payload);
  }

  reviewStrategy(id: string, action: 'approve' | 'reject' | 'publish' | 'unpublish' | 'archive', reason?: string): Observable<any> {
    return this.http.post<any>(`${API_BASE}/strategies/${encodeURIComponent(id)}/review`, { action, reason });
  }

  getAuditLogs(params?: { targetType?: string; q?: string; limit?: number }): Observable<any> {
    const qs = new URLSearchParams();
    if (params?.targetType && params.targetType !== 'all') qs.set('targetType', params.targetType);
    if (params?.q) qs.set('q', params.q);
    if (params?.limit) qs.set('limit', String(params.limit));
    return this.http.get<any>(`${API_BASE}/audit-logs?${qs.toString()}`);
  }

  getSettings(): Observable<any> {
    return this.http.get<any>(`${API_BASE}/settings`);
  }

  updateSettings(payload: any): Observable<any> {
    return this.http.patch<any>(`${API_BASE}/settings`, payload);
  }

  getNseMcpOverview(): Observable<any> {
    return this.http.get<any>('/api/v1/market/nse-mcp/overview');
  }

  testNseMcp(): Observable<any> {
    return this.http.post<any>('/api/v1/market/nse-mcp/test', {});
  }

  discoverNseMcpTools(): Observable<any> {
    return this.http.get<any>('/api/v1/market/nse-mcp/tools');
  }

  syncNseMcpUniverse(): Observable<any> {
    return this.http.post<any>('/api/v1/market/nse-mcp/sync', {});
  }

  runNseMcpAudit(symbols?: string[], months = 60): Observable<any> {
    return this.http.post<any>('/api/v1/market/nse-mcp/audit', { symbols, months });
  }

  runNseMcpBackfill(universe = 'NIFTY50', months = 60): Observable<any> {
    return this.http.post<any>('/api/v1/market/nse-mcp/backfill', { universe, months });
  }

  getGlobalMarketsOverview(): Observable<any> {
    return this.http.get<any>('/api/v1/market/global/overview');
  }

  syncGlobalExchange(exchange = 'ALL'): Observable<any> {
    return this.http.post<any>('/api/v1/market/global/sync', { exchange });
  }
}
