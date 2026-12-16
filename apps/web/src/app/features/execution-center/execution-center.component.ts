import { Component, OnInit, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { HttpClient } from '@angular/common/http';

@Component({
  selector: 'app-execution-center-page',
  standalone: true,
  imports: [CommonModule, FormsModule],
  template: `
    <div class="min-h-screen bg-[#0c0e14] text-slate-200 p-6">
      <div class="max-w-7xl mx-auto space-y-6">
        @if (state(); as s) {
          <div class="flex flex-wrap items-center justify-between gap-4 border-b border-slate-800 pb-4">
            <div>
              <div class="flex items-center gap-2">
                <h1 class="text-2xl font-semibold text-white">Execution Control Center</h1>
                <span class="text-xs px-2 py-0.5 rounded bg-amber-500/20 text-amber-300 font-semibold">MODE: {{ s.mode }}</span>
              </div>
              <p class="text-sm text-slate-400">
                Broker adapters, manual approval queue, reconciliation, and emergency kill switches (live trading disabled by default).
              </p>
            </div>
            <div class="flex gap-2">
              <button (click)="emergency(s.emergency.globalKillSwitch ? 'GLOBAL_RESUME' : 'GLOBAL_KILL')"
                      [class]="s.emergency.globalKillSwitch ? 'bg-emerald-600' : 'bg-rose-600'"
                      class="px-4 py-2 rounded text-sm font-semibold text-white">
                {{ s.emergency.globalKillSwitch ? 'Resume Orders' : 'Global Kill Switch' }}
              </button>
              <button (click)="connectSandbox()" class="px-4 py-2 rounded bg-amber-500 text-slate-950 font-semibold text-sm">
                Connect Sandbox Broker
              </button>
            </div>
          </div>

          <!-- Broker Accounts -->
          <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div class="bg-[#131722] border border-slate-800 rounded-lg p-4 space-y-2">
              <h2 class="text-sm font-semibold text-white">Connected Broker Accounts ({{ s.accounts.length }})</h2>
              @for (acct of s.accounts; track acct.id) {
                <div class="bg-slate-900/70 p-3 rounded text-xs flex items-center justify-between">
                  <div>
                    <div class="font-semibold text-white">{{ acct.brokerName }} ({{ acct.accountType }})</div>
                    <div class="text-slate-400">Balance: \${{ acct.balance }} · Equity: \${{ acct.equity }} · Key: {{ acct.credentialsMasked }}</div>
                  </div>
                  <button (click)="reconcile(acct.id)" class="px-3 py-1 rounded bg-slate-800 hover:bg-slate-700 text-amber-300">
                    Reconcile
                  </button>
                </div>
              }
            </div>

            <div class="bg-[#131722] border border-slate-800 rounded-lg p-4 space-y-2">
              <h2 class="text-sm font-semibold text-white">Pending Manual Approvals ({{ s.pendingApprovals.length }})</h2>
              @for (p of s.pendingApprovals; track p.clientOrderId) {
                <div class="bg-slate-900/70 p-3 rounded text-xs flex items-center justify-between">
                  <span>{{ p.direction }} {{ p.instrument }} ({{ p.orderType }})</span>
                  <button (click)="approve(p.clientOrderId)" class="px-3 py-1 rounded bg-emerald-600 text-white">Approve</button>
                </div>
              }
            </div>
          </div>

          <!-- Orders & Audit -->
          <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div class="bg-[#131722] border border-slate-800 rounded-lg p-4 space-y-2">
              <h2 class="text-sm font-semibold text-white">Broker Orders ({{ s.orders.length }})</h2>
              @for (o of s.orders; track o.clientOrderId) {
                <div class="text-xs bg-slate-900/70 p-2.5 rounded flex justify-between">
                  <span>{{ o.direction }} {{ o.instrument }} ({{ o.quantity }})</span>
                  <span class="text-amber-300">{{ o.status }}</span>
                </div>
              }
            </div>

            <div class="bg-[#131722] border border-slate-800 rounded-lg p-4 space-y-2">
              <h2 class="text-sm font-semibold text-white">Execution Audit Trail</h2>
              @for (a of s.auditLogs.slice(0, 8); track a.id) {
                <div class="text-xs bg-slate-900/70 p-2 rounded">
                  <span class="text-amber-400">[{{ a.step }}]</span> {{ a.detail }}
                </div>
              }
            </div>
          </div>
        }
      </div>
    </div>
  `
})
export class ExecutionCenterPageComponent implements OnInit {
  private readonly http = inject(HttpClient);
  state = signal<any>(null);

  ngOnInit(): void {
    this.refresh();
  }

  refresh(): void {
    this.http.get<any>('/api/v1/execution/state').subscribe({
      next: res => { if (res.ok) this.state.set(res.state); }
    });
  }

  connectSandbox(): void {
    this.http.post<any>('/api/v1/execution/accounts', {
      apiKey: 'sbx-demo-key-1234',
      apiSecret: 'sbx-demo-secret-5678'
    }).subscribe({ next: () => this.refresh() });
  }

  reconcile(accountId: string): void {
    this.http.post<any>('/api/v1/execution/reconcile', { accountId }).subscribe({ next: () => this.refresh() });
  }

  approve(clientOrderId: string): void {
    this.http.post<any>(`/api/v1/execution/orders/${clientOrderId}/approve`, {}).subscribe({ next: () => this.refresh() });
  }

  emergency(action: string): void {
    this.http.post<any>('/api/v1/execution/emergency', { action }).subscribe({ next: () => this.refresh() });
  }
}
