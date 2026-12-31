import { Component, OnInit, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { AdminApiService } from './services/admin-api.service';

type AdminSection =
  | 'overview'
  | 'account'
  | 'users'
  | 'subscriptions'
  | 'workspaces'
  | 'indicators'
  | 'indicator-approvals'
  | 'public-library'
  | 'strategies'
  | 'strategy-reviews'
  | 'audit-logs'
  | 'settings'
  | 'providers';

@Component({
  selector: 'app-admin-dashboard',
  standalone: true,
  imports: [CommonModule, FormsModule],
  template: `
    <div class="admin-shell">
      <aside class="admin-sidebar">
        <div class="sidebar-brand">
          <span class="brand-badge">ADMIN</span>
          <span class="brand-title">AscentView Control</span>
        </div>

        <nav class="sidebar-nav">
          @for (item of navItems; track item.id) {
            <button
              type="button"
              class="nav-item"
              [class.active]="activeSection() === item.id"
              (click)="selectSection(item.id)">
              <span>{{ item.label }}</span>
            </button>
          }
        </nav>

        <div class="sidebar-footer">
          <button type="button" class="back-btn" (click)="goToChart()">← Back to Chart</button>
        </div>
      </aside>

      <main class="admin-main">
        @if (toastMsg(); as msg) {
          <div class="toast-banner" [class.error]="toastIsError()">{{ msg }}</div>
        }

        @if (loading()) {
          <div class="state-box">Loading {{ activeSection() }}...</div>
        } @else if (errorMsg()) {
          <div class="state-box error">
            <span>{{ errorMsg() }}</span>
            <button type="button" class="btn-sm" (click)="loadSectionData()">Retry</button>
          </div>
        } @else {
          <!-- 1. OVERVIEW -->
          @if (activeSection() === 'overview' && overview(); as ov) {
            <div class="section-header">
              <h2>Platform Overview</h2>
              <div class="filter-row">
                <select [ngModel]="overviewRange()" (ngModelChange)="overviewRange.set($event); loadSectionData()">
                  <option value="today">Today</option>
                  <option value="7d">Last 7 days</option>
                  <option value="30d">Last 30 days</option>
                  <option value="90d">Last 90 days</option>
                </select>
              </div>
            </div>

            <div class="kpi-grid">
              <div class="kpi-card"><span>Total Users</span><strong>{{ ov.stats.totalUsers }}</strong></div>
              <div class="kpi-card"><span>Active / Inactive</span><strong>{{ ov.stats.activeUsers }} / {{ ov.stats.inactiveUsers }}</strong></div>
              <div class="kpi-card"><span>New Registrations</span><strong>{{ ov.stats.newRegistrations }}</strong></div>
              <div class="kpi-card"><span>Basic / Pro / Elite</span><strong>{{ ov.stats.basicSubscribers }} / {{ ov.stats.proSubscribers }} / {{ ov.stats.eliteSubscribers }}</strong></div>
              <div class="kpi-card"><span>Active Paid / Expired</span><strong>{{ ov.stats.activePaidSubscriptions }} / {{ ov.stats.expiredSubscriptions }}</strong></div>
              <div class="kpi-card"><span>Pending Payments / Revenue</span><strong>{{ ov.stats.pendingPayments }} / ₹{{ ov.stats.totalRevenueInr | number }}</strong></div>
              <div class="kpi-card"><span>Indicators (Admin / User)</span><strong>{{ ov.stats.totalIndicators }} ({{ ov.stats.adminIndicators }} / {{ ov.stats.userIndicators }})</strong></div>
              <div class="kpi-card"><span>Pending / Published / Rejected</span><strong>{{ ov.stats.pendingApprovalIndicators }} / {{ ov.stats.publishedIndicators }} / {{ ov.stats.rejectedIndicators }}</strong></div>
              <div class="kpi-card"><span>AI Strategies (Active / Backtests)</span><strong>{{ ov.stats.totalStrategies }} ({{ ov.stats.activeStrategies }} / {{ ov.stats.backtestCount }})</strong></div>
            </div>

            @if(ov.orderFlow;as flow){
              <section class="panel-card">
                <h3>Order flow · Binance Spot</h3>
                <p>Distribution {{flow.enabled?'enabled':'disabled'}} · {{flow.retentionDays}} day retention</p>
                @for(stream of flow.streams;track stream.symbol){
                  <p>{{stream.symbol}} · {{stream.status}} · {{stream.events}} events ·
                    {{stream.duplicates}} duplicates · {{stream.reconnects}} reconnects ·
                    first gap {{stream.gap ?? 'none'}} · {{stream.persistence}} · {{stream.last|date:'medium'}}</p>
                } @empty { <p>No active execution streams</p> }
              </section>
            }
            <div class="viz-grid">
              <div class="panel-card">
                <h3>Subscription Distribution</h3>
                @for (b of ov.charts.subscriptionDistribution; track b.label) {
                  <div class="bar-row">
                    <span>{{ b.label }}</span>
                    <div class="bar-track"><div class="bar-fill" [style.width.%]="barPct(b.count, ov.stats.totalUsers)"></div></div>
                    <strong>{{ b.count }}</strong>
                  </div>
                }
              </div>
              <div class="panel-card">
                <h3>Indicator Approval Activity</h3>
                @for (b of ov.charts.indicatorStatusBreakdown; track b.label) {
                  <div class="bar-row">
                    <span>{{ b.label }}</span>
                    <div class="bar-track"><div class="bar-fill accent" [style.width.%]="barPct(b.count, ov.stats.totalIndicators)"></div></div>
                    <strong>{{ b.count }}</strong>
                  </div>
                }
              </div>
            </div>
          }

          <!-- 2. MY ADMIN ACCOUNT -->
          @if (activeSection() === 'account' && adminMe(); as me) {
            <div class="section-header"><h2>My Admin Account & Subscription</h2></div>
            <div class="viz-grid">
              <div class="panel-card">
                <h3>Administrator Profile</h3>
                <div class="kv"><span>Name</span><strong>{{ me.account.fullName }}</strong></div>
                <div class="kv"><span>Email</span><strong>{{ me.account.email }}</strong></div>
                <div class="kv"><span>Account Status</span><strong>{{ me.account.accountStatus }}</strong></div>
                <div class="kv"><span>Admin Role</span><strong>{{ me.account.adminRole }}</strong></div>
                <div class="kv"><span>Entitlement Override</span><strong>{{ me.account.adminEntitlementOverride ? 'Explicitly Enabled' : 'Disabled (Enforces Own Plan)' }}</strong></div>
                <div class="kv"><span>Created</span><strong>{{ fmtDate(me.account.createdAt) }}</strong></div>
                <div class="kv"><span>Last Login</span><strong>{{ fmtDate(me.account.lastLoginAt) }}</strong></div>
                <div class="perm-list">
                  @for (p of me.account.permissions; track p) {
                    <span class="perm-chip">{{ p }}</span>
                  }
                </div>
              </div>
              <div class="panel-card">
                <h3>Own Subscription & Limits</h3>
                <div class="kv"><span>Plan</span><strong>{{ me.subscription.planDetails?.name || me.subscription.planId }}</strong></div>
                <div class="kv"><span>Status</span><strong>{{ me.subscription.status }}</strong></div>
                <div class="kv"><span>Started</span><strong>{{ fmtDate(me.subscription.startedAt) }}</strong></div>
                <div class="kv"><span>Expiry</span><strong>{{ me.subscription.expiresAt ? fmtDate(me.subscription.expiresAt) : 'No Expiry' }}</strong></div>
                <div class="kv"><span>Max Charts / Indicators</span><strong>{{ me.entitlements.maxChartsPerWorkspace }} / {{ me.entitlements.maxActiveIndicatorsPerChart }}</strong></div>
                <div class="kv"><span>Watchlists / Alerts</span><strong>{{ me.entitlements.maxWatchlists }} / {{ me.entitlements.maxAlerts }}</strong></div>
                <div class="kv"><span>Strategy Lab / AI Copilot</span><strong>{{ me.entitlements.hasBacktestingLab ? 'Enabled' : 'Disabled' }} / {{ me.entitlements.hasAIAnalysis ? 'Enabled' : 'Disabled' }}</strong></div>
              </div>
            </div>
          }

          <!-- 3. USERS -->
          @if (activeSection() === 'users') {
            <div class="section-header">
              <h2>User Management</h2>
              <div class="filter-row">
                <input type="text" [(ngModel)]="userSearch" (ngModelChange)="loadSectionData()" placeholder="Search name, email, or ID..." />
                <select [(ngModel)]="userPlanFilter" (ngModelChange)="loadSectionData()">
                  <option value="all">All Plans</option>
                  <option value="free">Basic</option>
                  <option value="pro">Pro Trader</option>
                  <option value="elite">Institutional Elite</option>
                </select>
                <select [(ngModel)]="userStatusFilter" (ngModelChange)="loadSectionData()">
                  <option value="all">All Statuses</option>
                  <option value="active">Active</option>
                  <option value="suspended">Suspended</option>
                </select>
              </div>
            </div>

            <div class="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Name</th><th>Email</th><th>Status</th><th>Plan</th><th>Sub Status</th><th>Workspaces</th><th>Indicators</th><th>Strategies</th><th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  @for (u of users(); track u.id) {
                    <tr>
                      <td>{{ u.fullName }}</td>
                      <td>{{ u.email }}</td>
                      <td><span class="badge" [class.ok]="u.accountStatus === 'active'" [class.warn]="u.accountStatus !== 'active'">{{ u.accountStatus }}</span></td>
                      <td>{{ u.planId }}</td>
                      <td>{{ u.subscriptionStatus }}</td>
                      <td>{{ u.workspacesCount }}</td>
                      <td>{{ u.indicatorsCount }}</td>
                      <td>{{ u.strategiesCount }}</td>
                      <td class="actions">
                        <button type="button" class="btn-sm" (click)="openUserDetail(u.id)">Inspect</button>
                        <button type="button" class="btn-sm" (click)="toggleUserStatus(u)">{{ u.accountStatus === 'active' ? 'Suspend' : 'Restore' }}</button>
                      </td>
                    </tr>
                  } @empty {
                    <tr><td colspan="9" class="empty-cell">No users match filters.</td></tr>
                  }
                </tbody>
              </table>
            </div>

            @if (selectedUser(); as detail) {
              <div class="panel-card detail-box">
                <div class="section-header">
                  <h3>User Detail: {{ detail.account.fullName }} ({{ detail.account.email }})</h3>
                  <button type="button" class="btn-sm" (click)="selectedUser.set(null)">Close</button>
                </div>
                <div class="viz-grid">
                  <div>
                    <div class="kv"><span>ID</span><strong>{{ detail.account.id }}</strong></div>
                    <div class="kv"><span>Verified</span><strong>{{ detail.account.emailVerified }}</strong></div>
                    <div class="kv"><span>Role</span><strong>{{ detail.account.role }} ({{ detail.account.adminRole || 'user' }})</strong></div>
                    <div class="kv"><span>Plan</span><strong>{{ detail.subscription.planId }} ({{ detail.subscription.status }})</strong></div>
                  </div>
                  <div class="adjust-box">
                    <h4>Manual Subscription Adjustment</h4>
                    <div class="filter-row">
                      <select [(ngModel)]="adjustPlanId">
                        <option value="free">Basic (Free)</option>
                        <option value="pro">Pro Trader</option>
                        <option value="elite">Institutional Elite</option>
                      </select>
                      <input type="text" [(ngModel)]="adjustReason" placeholder="Mandatory audit reason..." />
                      <button type="button" class="btn-primary" (click)="applyManualSubscription(detail.account.id)">Apply</button>
                    </div>
                  </div>
                </div>
              </div>
            }
          }

          <!-- 4. SUBSCRIPTIONS -->
          @if (activeSection() === 'subscriptions' && subscriptionsData(); as subData) {
            <div class="section-header"><h2>Subscriptions & Payments</h2></div>
            <div class="table-wrap">
              <table>
                <thead><tr><th>User</th><th>Email</th><th>Plan</th><th>Status</th><th>Cycle</th><th>Expires</th></tr></thead>
                <tbody>
                  @for (s of subData.items; track s.userId) {
                    <tr>
                      <td>{{ s.fullName }}</td><td>{{ s.email }}</td><td>{{ s.planId }}</td><td>{{ s.status }}</td><td>{{ s.billingCycle }}</td>
                      <td>{{ s.expiresAt ? fmtDate(s.expiresAt) : '—' }}</td>
                    </tr>
                  }
                </tbody>
              </table>
            </div>
          }

          <!-- 5. USER WORKSPACES -->
          @if (activeSection() === 'workspaces') {
            <div class="section-header"><h2>User Dashboards / Workspaces (Read-Only Inspection)</h2></div>
            <div class="table-wrap">
              <table>
                <thead><tr><th>Name</th><th>Owner</th><th>Charts</th><th>Created</th><th>Action</th></tr></thead>
                <tbody>
                  @for (w of workspaces(); track w.id) {
                    <tr>
                      <td>{{ w.name }}</td><td>{{ w.ownerName }} ({{ w.ownerEmail }})</td><td>{{ w.chartCount }}</td><td>{{ fmtDate(w.createdAt) }}</td>
                      <td><button type="button" class="btn-sm" (click)="inspectWorkspace(w.id)">Inspect (Read-Only)</button></td>
                    </tr>
                  } @empty {
                    <tr><td colspan="5" class="empty-cell">No saved user workspaces found.</td></tr>
                  }
                </tbody>
              </table>
            </div>
            @if (inspectedWorkspace(); as ws) {
              <div class="panel-card detail-box">
                <div class="section-header">
                  <h3>Read-Only Inspection: {{ ws.workspace.name }}</h3>
                  <button type="button" class="btn-sm" (click)="inspectedWorkspace.set(null)">Close</button>
                </div>
                <pre class="code-pre">{{ ws.workspace.payload | json }}</pre>
              </div>
            }
          }

          <!-- 6. INDICATORS -->
          @if (activeSection() === 'indicators') {
            <div class="section-header">
              <h2>Indicator Management</h2>
              <div class="filter-row">
                <select [(ngModel)]="indCreatorFilter" (ngModelChange)="loadSectionData()">
                  <option value="all">All Creators</option><option value="admin">Admin</option><option value="user">User</option>
                </select>
                <select [(ngModel)]="indVisibilityFilter" (ngModelChange)="loadSectionData()">
                  <option value="all">All Visibilities</option><option value="PRIVATE">Private</option><option value="PENDING_APPROVAL">Pending Approval</option><option value="PUBLIC">Public</option><option value="REJECTED">Rejected</option><option value="UNPUBLISHED">Unpublished</option>
                </select>
                <button type="button" class="btn-primary" (click)="showNewIndForm.set(!showNewIndForm())">+ Create Admin Indicator</button>
              </div>
            </div>

            @if (showNewIndForm()) {
              <div class="panel-card detail-box">
                <h3>New Admin Indicator</h3>
                <div class="filter-row">
                  <input type="text" [(ngModel)]="newIndName" placeholder="Indicator Name" />
                  <input type="text" [(ngModel)]="newIndFormula" placeholder="Formula (e.g. sma(close, 20))" />
                  <label><input type="checkbox" [(ngModel)]="newIndPublish" /> Publish Immediately</label>
                  <button type="button" class="btn-primary" (click)="createAdminIndicator()">Save</button>
                </div>
              </div>
            }

            <div class="table-wrap">
              <table>
                <thead><tr><th>Name</th><th>Creator</th><th>Type</th><th>Visibility</th><th>Approval</th><th>Version</th><th>Usage</th></tr></thead>
                <tbody>
                  @for (ind of indicators(); track ind.id) {
                    <tr>
                      <td>{{ ind.name }}</td><td>{{ ind.creatorName }}</td><td>{{ ind.creatorType }}</td>
                      <td>{{ ind.visibility }}</td><td>{{ ind.approvalStatus }}</td><td>v{{ ind.version }}</td><td>{{ ind.usageCount }}</td>
                    </tr>
                  } @empty {
                    <tr><td colspan="7" class="empty-cell">No indicators found.</td></tr>
                  }
                </tbody>
              </table>
            </div>
          }

          <!-- 7. INDICATOR APPROVALS -->
          @if (activeSection() === 'indicator-approvals') {
            <div class="section-header"><h2>Pending Indicator Approvals</h2></div>
            @for (ind of pendingIndicators(); track ind.id) {
              <div class="panel-card detail-box">
                <div class="section-header">
                  <div>
                    <strong>{{ ind.name }}</strong> ({{ ind.shortName }} · v{{ ind.version }}) by {{ ind.creatorName }}
                    <div class="sub-text">{{ ind.description || 'No description' }}</div>
                  </div>
                  <div class="actions">
                    <button type="button" class="btn-primary" (click)="reviewIndicator(ind.id, 'approve')">Approve & Publish</button>
                    <button type="button" class="btn-sm warn" (click)="reviewIndicatorPrompt(ind.id, 'reject')">Reject</button>
                    <button type="button" class="btn-sm" (click)="reviewIndicatorPrompt(ind.id, 'request_changes')">Request Changes</button>
                  </div>
                </div>
                <pre class="code-pre">{{ ind.plots | json }}</pre>
              </div>
            } @empty {
              <div class="state-box">No indicators pending approval.</div>
            }
          }

          <!-- 8. PUBLIC INDICATOR LIBRARY -->
          @if (activeSection() === 'public-library') {
            <div class="section-header">
              <h2>Public Indicator Library</h2>
              <div class="filter-row">
                <input type="text" [(ngModel)]="pubSearch" (ngModelChange)="loadSectionData()" placeholder="Search public indicators..." />
                <select [(ngModel)]="pubSort" (ngModelChange)="loadSectionData()">
                  <option value="recent">Recently Published</option><option value="popular">Most Popular</option>
                </select>
              </div>
            </div>
            <div class="kpi-grid">
              @for (ind of publicIndicators(); track ind.id) {
                <div class="panel-card">
                  <strong>{{ ind.name }} ({{ ind.shortName }})</strong>
                  <div class="sub-text">By {{ ind.creatorName }} · v{{ ind.version }} · Uses: {{ ind.usageCount }}</div>
                  <p class="sub-text">{{ ind.description }}</p>
                </div>
              } @empty {
                <div class="state-box">No published public indicators yet.</div>
              }
            </div>
          }

          <!-- 9. AI STRATEGIES & 10. STRATEGY REVIEWS -->
          @if (activeSection() === 'strategies' || activeSection() === 'strategy-reviews') {
            <div class="section-header">
              <h2>{{ activeSection() === 'strategy-reviews' ? 'Strategy Reviews' : 'AI Strategy Management' }}</h2>
              <span class="badge ok">Execution Safety: Live Trading Disabled</span>
            </div>
            @for (s of strategies(); track s.id) {
              <div class="panel-card detail-box">
                <div class="section-header">
                  <div>
                    <strong>{{ s.name }}</strong> ({{ s.strategyType }} · {{ s.status }} · v{{ s.version }})
                    <div class="sub-text">Creator: {{ s.creatorName }} · SL: {{ s.stopLossConfig || 'None' }} · R:R {{ s.riskRewardRatio }}</div>
                  </div>
                  <div class="actions">
                    <button type="button" class="btn-primary" (click)="reviewStrategy(s.id, 'approve')">Approve</button>
                    <button type="button" class="btn-sm" (click)="reviewStrategy(s.id, 'publish')">Publish</button>
                    <button type="button" class="btn-sm warn" (click)="reviewStrategyPrompt(s.id, 'reject')">Reject</button>
                  </div>
                </div>
                @if (s.evaluationFlags?.length) {
                  <div class="flag-row">
                    @for (f of s.evaluationFlags; track f.code) {
                      <span class="badge warn">{{ f.code }}: {{ f.message }}</span>
                    }
                  </div>
                }
                @if (s.backtestSummary; as bt) {
                  <div class="sub-text">Backtest ({{ bt.instrument }} {{ bt.timeframe }}): Trades {{ bt.totalTrades }} · Win Rate {{ bt.winRate }}% · Net {{ bt.netProfitLoss }} · Max DD {{ bt.maxDrawdownPct }}%</div>
                }
              </div>
            } @empty {
              <div class="state-box">No strategies recorded yet.</div>
            }
          }

          <!-- 11. AUDIT LOGS -->
          @if (activeSection() === 'audit-logs') {
            <div class="section-header">
              <h2>Audit Logs (Append-Only)</h2>
              <input type="text" [(ngModel)]="auditSearch" (ngModelChange)="loadSectionData()" placeholder="Filter by action, actor, target..." />
            </div>
            <div class="table-wrap">
              <table>
                <thead><tr><th>Time</th><th>Actor</th><th>Role</th><th>Action</th><th>Target</th><th>Reason</th></tr></thead>
                <tbody>
                  @for (log of auditLogs(); track log.id) {
                    <tr>
                      <td>{{ fmtDate(log.timestamp) }}</td><td>{{ log.actorEmail || log.actorId }}</td><td>{{ log.actorRole }}</td>
                      <td>{{ log.action }}</td><td>{{ log.targetType }}:{{ log.targetId }}</td><td>{{ log.reason || '—' }}</td>
                    </tr>
                  } @empty {
                    <tr><td colspan="6" class="empty-cell">No audit logs recorded yet.</td></tr>
                  }
                </tbody>
              </table>
            </div>
          }

          <!-- 12. ADMIN SETTINGS -->
          @if (activeSection() === 'settings' && adminSettings(); as cfg) {
            <div class="section-header"><h2>Platform Admin Settings</h2></div>
            <div class="panel-card">
              <label class="toggle-row"><input type="checkbox" [(ngModel)]="cfg.requireIndicatorApproval" /> Require Admin Approval Before Indicator Publishing</label>
              <label class="toggle-row"><input type="checkbox" [(ngModel)]="cfg.requireStrategyApproval" /> Require Admin Review Before Strategy Publishing</label>
              <label class="toggle-row"><input type="checkbox" [(ngModel)]="cfg.allowPublicStrategyLibrary" /> Enable Public Strategy Library</label>
              <label class="toggle-row"><input type="checkbox" [(ngModel)]="cfg.defaultAdminEntitlementOverride" /> Default Admin Entitlement Override</label>
              <button type="button" class="btn-primary" (click)="saveSettings()">Save Settings</button>
            </div>
          }

          <!-- 13. MARKET DATA PROVIDERS (NSE MCP & MULTI-PROVIDER ROUTING) -->
          @if (activeSection() === 'providers' && nseOverview(); as ov) {
            <div class="section-header">
              <h2>13. Market Data Providers &amp; NSE MCP</h2>
              <div class="actions">
                <button type="button" class="btn-sm" [disabled]="nseActionBusy()" (click)="testNseMcp()">Test MCP Connection</button>
                <button type="button" class="btn-sm" [disabled]="nseActionBusy()" (click)="discoverNseTools()">Discover Tools</button>
                <button type="button" class="btn-sm" [disabled]="nseActionBusy()" (click)="syncNseUniverse()">Sync Instrument Registry</button>
                <button type="button" class="btn-sm" [disabled]="nseActionBusy()" (click)="runNseAudit()">Run Nifty 50 Audit</button>
                <button type="button" class="btn-primary" [disabled]="nseActionBusy()" (click)="startNseBackfill()">Start 5Y Backfill</button>
              </div>
            </div>

            <div class="kpi-grid">
              <div class="kpi-card">
                <span>NSE MCP Latency (Avg / P95)</span>
                <strong>{{ ov.mcpMetrics?.avgLatencyMs ?? 0 }} ms</strong>
                <span class="sub-text">p95: {{ ov.mcpMetrics?.p95LatencyMs ?? 0 }} ms · Requests: {{ ov.mcpMetrics?.totalRequests ?? 0 }} · Errors: {{ ov.mcpMetrics?.errorRatePct ?? 0 }}%</span>
              </div>
              <div class="kpi-card">
                <span>Synced NSE Instruments</span>
                <strong>{{ ov.syncedMasterCount ?? 0 }}</strong>
                <span class="sub-text">Quote Verified: {{ ov.verifiedQuoteCount ?? 0 }} · History Verified: {{ ov.verifiedHistoryCount ?? 0 }}</span>
              </div>
              <div class="kpi-card">
                <span>Bhavcopy MCP Universe</span>
                <strong>{{ ov.providers?.[0]?.discoveredCount ?? 0 }}</strong>
                <span class="sub-text">{{ ov.providers?.[0]?.earliestDate ?? '—' }} to {{ ov.providers?.[0]?.latestDate ?? '—' }}</span>
              </div>
              <div class="kpi-card">
                <span>CM Market MCP Universe</span>
                <strong>{{ ov.providers?.[1]?.discoveredCount ?? 0 }}</strong>
                <span class="sub-text">EQ: {{ ov.providers?.[1]?.segmentCounts?.EQUITY ?? 0 }} · SME: {{ ov.providers?.[1]?.segmentCounts?.SME ?? 0 }} · Bonds: {{ ov.providers?.[1]?.segmentCounts?.BONDS ?? 0 }}</span>
              </div>
            </div>

            <div class="panel-card">
              <h3>Provider Routing Matrix</h3>
              <div class="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Asset Class / Scope</th>
                      <th>Primary Provider</th>
                      <th>Fallback Provider</th>
                      <th>Execution Mode</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr><td>NSE Daily / Weekly / Monthly (1D/1W/1M)</td><td>NSE Bhavcopy MCP</td><td>Yahoo Finance</td><td><span class="badge ok">EOD Research &amp; ML</span></td></tr>
                    <tr><td>NSE Intraday (1m, 5m, 15m, 1h, 4h)</td><td>Yahoo Finance</td><td>Simulated / Cached</td><td><span class="badge">Intraday Chart &amp; Paper</span></td></tr>
                    <tr><td>NSE Delayed Snapshot Quotes</td><td>NSE CM Market MCP</td><td>Yahoo Finance</td><td><span class="badge warn">Delayed (~1m) · No SL/TP</span></td></tr>
                    <tr><td>Crypto (BTCUSDT, ETHUSDT, ...)</td><td>Binance Spot API</td><td>Simulated</td><td><span class="badge ok">Real-Time Execution</span></td></tr>
                    <tr><td>Metals &amp; Forex (XAUUSD, EURUSD, ...)</td><td>Biquote / Swissquote BBO</td><td>Yahoo Finance</td><td><span class="badge ok">Real-Time Execution</span></td></tr>
                  </tbody>
                </table>
              </div>
            </div>

            @if (ov.backfillJobs?.length) {
              <div class="panel-card">
                <h3>Recent Backfill Jobs</h3>
                <div class="table-wrap">
                  <table>
                    <thead>
                      <tr><th>ID</th><th>Universe</th><th>Status</th><th>Progress</th><th>Candles</th><th>Errors</th></tr>
                    </thead>
                    <tbody>
                      @for (job of ov.backfillJobs; track job.id) {
                        <tr>
                          <td>{{ job.id }}</td>
                          <td>{{ job.universe }}</td>
                          <td><span class="badge" [class.ok]="job.status === 'COMPLETED'" [class.warn]="job.status === 'FAILED'">{{ job.status }}</span></td>
                          <td>{{ job.processedSymbols }} / {{ job.totalSymbols }}</td>
                          <td>{{ job.insertedCandles }}</td>
                          <td>{{ job.failedSymbols }}</td>
                        </tr>
                      }
                    </tbody>
                  </table>
                </div>
              </div>
            }

            @if (nseLastAction(); as act) {
              <div class="panel-card">
                <h3>Last Provider Diagnostic Output</h3>
                <pre class="code-pre">{{ act | json }}</pre>
              </div>
            }
          }
        }
      </main>
    </div>
  `,
  styles: [`
    .admin-shell { display: flex; height: 100vh; background: var(--bg-primary); color: var(--text-primary); font-family: var(--font-family); }
    .admin-sidebar { width: 230px; flex-shrink: 0; background: var(--bg-secondary); border-right: 1px solid var(--border-primary); display: flex; flex-direction: column; padding: 12px; gap: 10px; }
    .sidebar-brand { display: flex; align-items: center; gap: 8px; padding-bottom: 10px; border-bottom: 1px solid var(--border-subtle); }
    .brand-badge { background: var(--accent-primary); color: var(--accent-on-primary); font-size: 10px; font-weight: 700; padding: 2px 6px; border-radius: 4px; }
    .brand-title { font-weight: 700; font-size: 13px; }
    .sidebar-nav { display: flex; flex-direction: column; gap: 3px; flex: 1; overflow-y: auto; }
    .nav-item { text-align: left; padding: 7px 10px; border-radius: 6px; font-size: 12px; color: var(--text-secondary); background: transparent; border: none; cursor: pointer; }
    .nav-item:hover { background: var(--bg-tertiary); color: var(--text-primary); }
    .nav-item.active { background: var(--accent-primary); color: var(--accent-on-primary); font-weight: 600; }
    .back-btn { width: 100%; padding: 7px; border-radius: 6px; border: 1px solid var(--border-primary); background: var(--bg-tertiary); color: var(--text-primary); cursor: pointer; font-size: 12px; }
    .admin-main { flex: 1; overflow-y: auto; padding: 20px; display: flex; flex-direction: column; gap: 14px; }
    .section-header { display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; }
    .section-header h2, .section-header h3 { margin: 0; font-size: 16px; }
    .filter-row { display: flex; gap: 8px; flex-wrap: wrap; align-items: center; }
    .filter-row input, .filter-row select { padding: 5px 8px; border-radius: 5px; border: 1px solid var(--border-primary); background: var(--bg-secondary); color: var(--text-primary); font-size: 12px; }
    .kpi-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(210px, 1fr)); gap: 10px; }
    .kpi-card, .panel-card { background: var(--bg-secondary); border: 1px solid var(--border-primary); border-radius: 8px; padding: 12px; display: flex; flex-direction: column; gap: 6px; }
    .kpi-card span { font-size: 11px; color: var(--text-secondary); }
    .kpi-card strong { font-size: 18px; }
    .viz-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(300px, 1fr)); gap: 12px; }
    .bar-row { display: grid; grid-template-columns: 120px 1fr 40px; gap: 8px; align-items: center; font-size: 12px; }
    .bar-track { height: 8px; background: var(--bg-tertiary); border-radius: 99px; overflow: hidden; }
    .bar-fill { height: 100%; background: #089981; }
    .bar-fill.accent { background: var(--accent-primary); }
    .kv { display: flex; justify-content: space-between; font-size: 12px; padding: 3px 0; border-bottom: 1px dashed var(--border-subtle); }
    .perm-list, .flag-row { display: flex; flex-wrap: wrap; gap: 4px; margin-top: 6px; }
    .perm-chip { font-size: 10px; padding: 2px 6px; border-radius: 4px; background: var(--bg-tertiary); border: 1px solid var(--border-primary); }
    .table-wrap { overflow-x: auto; background: var(--bg-secondary); border: 1px solid var(--border-primary); border-radius: 8px; }
    table { width: 100%; border-collapse: collapse; font-size: 12px; }
    th, td { text-align: left; padding: 8px 10px; border-bottom: 1px solid var(--border-subtle); }
    th { color: var(--text-secondary); font-weight: 600; }
    .actions { display: flex; gap: 6px; }
    .btn-sm, .btn-primary { padding: 4px 9px; border-radius: 4px; font-size: 11px; cursor: pointer; border: 1px solid var(--border-primary); background: var(--bg-tertiary); color: var(--text-primary); }
    .btn-primary { background: var(--accent-primary); color: var(--accent-on-primary); border-color: transparent; font-weight: 600; }
    .btn-sm.warn { color: #f23645; }
    .badge { font-size: 10px; padding: 2px 6px; border-radius: 4px; background: var(--bg-tertiary); }
    .badge.ok { background: rgba(8,153,129,0.16); color: #089981; }
    .badge.warn { background: rgba(242,54,69,0.14); color: #f23645; }
    .state-box { padding: 24px; text-align: center; background: var(--bg-secondary); border-radius: 8px; border: 1px solid var(--border-primary); font-size: 13px; }
    .state-box.error, .toast-banner.error { color: #f23645; }
    .toast-banner { padding: 8px 12px; border-radius: 6px; background: rgba(8,153,129,0.15); color: #089981; font-size: 12px; font-weight: 600; }
    .code-pre { background: var(--bg-primary); padding: 8px; border-radius: 6px; font-size: 11px; overflow-x: auto; margin: 6px 0 0; }
    .sub-text { font-size: 11px; color: var(--text-secondary); }
    .empty-cell { text-align: center; color: var(--text-secondary); padding: 18px; }
    .toggle-row { display: flex; align-items: center; gap: 8px; font-size: 12px; padding: 4px 0; }
  `],
})
export class AdminDashboardComponent implements OnInit {
  private readonly api = inject(AdminApiService);
  private readonly router = inject(Router);

  readonly navItems: { id: AdminSection; label: string }[] = [
    { id: 'overview', label: '1. Overview' },
    { id: 'account', label: '2. My Admin Account' },
    { id: 'users', label: '3. Users' },
    { id: 'subscriptions', label: '4. Subscriptions' },
    { id: 'workspaces', label: '5. User Dashboards' },
    { id: 'indicators', label: '6. Indicators' },
    { id: 'indicator-approvals', label: '7. Indicator Approvals' },
    { id: 'public-library', label: '8. Public Library' },
    { id: 'strategies', label: '9. AI Strategies' },
    { id: 'strategy-reviews', label: '10. Strategy Reviews' },
    { id: 'audit-logs', label: '11. Audit Logs' },
    { id: 'settings', label: '12. Admin Settings' },
    { id: 'providers', label: '13. Market Data Providers' },
  ];

  readonly activeSection = signal<AdminSection>('overview');
  readonly loading = signal<boolean>(false);
  readonly errorMsg = signal<string | null>(null);
  readonly toastMsg = signal<string | null>(null);
  readonly toastIsError = signal<boolean>(false);

  readonly overview = signal<any>(null);
  readonly overviewRange = signal<string>('30d');
  readonly adminMe = signal<any>(null);
  readonly users = signal<any[]>([]);
  readonly selectedUser = signal<any>(null);
  readonly subscriptionsData = signal<any>(null);
  readonly workspaces = signal<any[]>([]);
  readonly inspectedWorkspace = signal<any>(null);
  readonly indicators = signal<any[]>([]);
  readonly pendingIndicators = signal<any[]>([]);
  readonly publicIndicators = signal<any[]>([]);
  readonly strategies = signal<any[]>([]);
  readonly auditLogs = signal<any[]>([]);
  readonly adminSettings = signal<any>(null);
  readonly showNewIndForm = signal<boolean>(false);
  readonly nseOverview = signal<any>(null);
  readonly nseActionBusy = signal<boolean>(false);
  readonly nseLastAction = signal<any>(null);

  userSearch = '';
  userPlanFilter = 'all';
  userStatusFilter = 'all';
  adjustPlanId = 'pro';
  adjustReason = '';
  indCreatorFilter = 'all';
  indVisibilityFilter = 'all';
  newIndName = '';
  newIndFormula = 'sma(close, 20)';
  newIndPublish = true;
  pubSearch = '';
  pubSort = 'recent';
  auditSearch = '';

  ngOnInit(): void {
    this.loadSectionData();
  }

  selectSection(sec: AdminSection): void {
    this.activeSection.set(sec);
    this.loadSectionData();
  }

  goToChart(): void {
    this.router.navigate(['/']);
  }

  private notify(msg: string, isError = false): void {
    this.toastMsg.set(msg);
    this.toastIsError.set(isError);
    setTimeout(() => this.toastMsg.set(null), 3500);
  }

  loadSectionData(): void {
    const sec = this.activeSection();
    this.loading.set(true);
    this.errorMsg.set(null);

    const done = () => this.loading.set(false);
    const fail = (err: any) => {
      this.errorMsg.set(err?.error?.error || 'Failed to load admin data');
      this.loading.set(false);
    };

    if (sec === 'overview') {
      this.api.getOverview(this.overviewRange()).subscribe({ next: r => { this.overview.set(r); done(); }, error: fail });
    } else if (sec === 'account') {
      this.api.getMe().subscribe({ next: r => { this.adminMe.set(r); done(); }, error: fail });
    } else if (sec === 'users') {
      this.api.getUsers({ q: this.userSearch, planId: this.userPlanFilter, accountStatus: this.userStatusFilter }).subscribe({
        next: r => { this.users.set(r.items || []); done(); }, error: fail,
      });
    } else if (sec === 'subscriptions') {
      this.api.getSubscriptions().subscribe({ next: r => { this.subscriptionsData.set(r); done(); }, error: fail });
    } else if (sec === 'workspaces') {
      this.api.getWorkspaces().subscribe({ next: r => { this.workspaces.set(r || []); done(); }, error: fail });
    } else if (sec === 'indicators') {
      this.api.getIndicators({ creatorType: this.indCreatorFilter, visibility: this.indVisibilityFilter }).subscribe({
        next: r => { this.indicators.set(r || []); done(); }, error: fail,
      });
    } else if (sec === 'indicator-approvals') {
      this.api.getIndicators({ approvalStatus: 'PENDING_APPROVAL' }).subscribe({
        next: r => { this.pendingIndicators.set(r || []); done(); }, error: fail,
      });
    } else if (sec === 'public-library') {
      this.api.getPublicIndicators(this.pubSearch, 'all', this.pubSort).subscribe({
        next: r => { this.publicIndicators.set(r || []); done(); }, error: fail,
      });
    } else if (sec === 'strategies' || sec === 'strategy-reviews') {
      const status = sec === 'strategy-reviews' ? 'PENDING_REVIEW' : undefined;
      this.api.getStrategies({ status }).subscribe({ next: r => { this.strategies.set(r || []); done(); }, error: fail });
    } else if (sec === 'audit-logs') {
      this.api.getAuditLogs({ q: this.auditSearch }).subscribe({ next: r => { this.auditLogs.set(r.items || []); done(); }, error: fail });
    } else if (sec === 'settings') {
      this.api.getSettings().subscribe({ next: r => { this.adminSettings.set(r); done(); }, error: fail });
    } else if (sec === 'providers') {
      this.api.getNseMcpOverview().subscribe({ next: r => { this.nseOverview.set(r.overview); done(); }, error: fail });
    }
  }

  openUserDetail(id: string): void {
    this.api.getUserDetail(id).subscribe({ next: d => this.selectedUser.set(d), error: e => this.notify(e?.error?.error || 'Failed', true) });
  }

  toggleUserStatus(u: any): void {
    const next = u.accountStatus === 'active' ? 'suspended' : 'active';
    this.api.updateUserStatus(u.id, next, `Admin toggled status to ${next}`).subscribe({
      next: () => { this.notify(`User ${next}`); this.loadSectionData(); },
      error: e => this.notify(e?.error?.error || 'Failed', true),
    });
  }

  applyManualSubscription(userId: string): void {
    if (!this.adjustReason.trim()) {
      this.notify('Reason is required', true);
      return;
    }
    this.api.adjustUserSubscription(userId, this.adjustPlanId, 'monthly', this.adjustReason).subscribe({
      next: () => { this.notify('Subscription updated'); this.adjustReason = ''; this.openUserDetail(userId); },
      error: e => this.notify(e?.error?.error || 'Failed', true),
    });
  }

  inspectWorkspace(id: string): void {
    this.api.inspectWorkspace(id).subscribe({ next: r => this.inspectedWorkspace.set(r), error: e => this.notify(e?.error?.error || 'Failed', true) });
  }

  createAdminIndicator(): void {
    if (!this.newIndName.trim()) return;
    this.api.createIndicator({
      name: this.newIndName.trim(),
      isOverlay: true,
      plots: [{ id: 'p1', label: 'Plot', formula: this.newIndFormula, color: '#089981', lineWidth: 2, plotType: 'line' }],
      publishImmediately: this.newIndPublish,
    }).subscribe({
      next: () => { this.notify('Admin indicator saved'); this.newIndName = ''; this.showNewIndForm.set(false); this.loadSectionData(); },
      error: e => this.notify(e?.error?.error || 'Failed', true),
    });
  }

  reviewIndicator(id: string, action: 'approve' | 'reject' | 'request_changes' | 'unpublish' | 'archive', reason?: string): void {
    this.api.reviewIndicator(id, action, reason).subscribe({
      next: () => { this.notify(`Indicator ${action}d`); this.loadSectionData(); },
      error: e => this.notify(e?.error?.error || 'Failed', true),
    });
  }

  reviewIndicatorPrompt(id: string, action: 'reject' | 'request_changes'): void {
    const reason = prompt(`Enter mandatory reason for ${action}:`);
    if (reason && reason.trim()) this.reviewIndicator(id, action, reason.trim());
  }

  reviewStrategy(id: string, action: 'approve' | 'reject' | 'publish' | 'unpublish' | 'archive', reason?: string): void {
    this.api.reviewStrategy(id, action, reason).subscribe({
      next: () => { this.notify(`Strategy ${action}d`); this.loadSectionData(); },
      error: e => this.notify(e?.error?.error || 'Failed', true),
    });
  }

  reviewStrategyPrompt(id: string, action: 'reject'): void {
    const reason = prompt('Enter mandatory rejection reason:');
    if (reason && reason.trim()) this.reviewStrategy(id, action, reason.trim());
  }

  saveSettings(): void {
    this.api.updateSettings(this.adminSettings()).subscribe({
      next: r => { this.adminSettings.set(r); this.notify('Settings saved'); },
      error: e => this.notify(e?.error?.error || 'Failed', true),
    });
  }

  testNseMcp(): void {
    this.nseActionBusy.set(true);
    this.api.testNseMcp().subscribe({
      next: r => { this.nseLastAction.set(r); this.nseActionBusy.set(false); this.notify('NSE MCP connectivity verified'); this.loadSectionData(); },
      error: e => { this.nseActionBusy.set(false); this.notify(e?.error?.error || 'MCP test failed', true); },
    });
  }

  discoverNseTools(): void {
    this.nseActionBusy.set(true);
    this.api.discoverNseMcpTools().subscribe({
      next: r => { this.nseLastAction.set(r); this.nseActionBusy.set(false); this.notify(`Discovered ${r.bhavcopyTools?.length ?? 0} + ${r.cmmktTools?.length ?? 0} MCP tools`); },
      error: e => { this.nseActionBusy.set(false); this.notify(e?.error?.error || 'Tool discovery failed', true); },
    });
  }

  syncNseUniverse(): void {
    this.nseActionBusy.set(true);
    this.api.syncNseMcpUniverse().subscribe({
      next: r => { this.nseLastAction.set(r); this.nseActionBusy.set(false); this.notify(`Synced ${r.upserted ?? 0} NSE instruments`); this.loadSectionData(); },
      error: e => { this.nseActionBusy.set(false); this.notify(e?.error?.error || 'Universe sync failed', true); },
    });
  }

  runNseAudit(): void {
    this.nseActionBusy.set(true);
    this.api.runNseMcpAudit(undefined, 60).subscribe({
      next: r => { this.nseLastAction.set(r); this.nseActionBusy.set(false); this.notify(`Audited ${r.auditedCount ?? 0} Nifty 50 symbols`); this.loadSectionData(); },
      error: e => { this.nseActionBusy.set(false); this.notify(e?.error?.error || 'Audit failed', true); },
    });
  }

  startNseBackfill(): void {
    this.nseActionBusy.set(true);
    this.api.runNseMcpBackfill('NIFTY50', 60).subscribe({
      next: r => { this.nseLastAction.set(r); this.nseActionBusy.set(false); this.notify('Backfill job started'); this.loadSectionData(); },
      error: e => { this.nseActionBusy.set(false); this.notify(e?.error?.error || 'Backfill start failed', true); },
    });
  }

  barPct(val: number, total: number): number {
    if (!total || total <= 0) return 0;
    return Math.min(100, Math.round((val / total) * 100));
  }

  fmtDate(ts?: number | null): string {
    if (!ts) return '—';
    return new Date(ts).toISOString().slice(0, 16).replace('T', ' ') + 'Z';
  }
}
