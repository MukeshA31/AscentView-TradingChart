import { Component, OnInit, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { HttpClient } from '@angular/common/http';

@Component({
  selector: 'app-saas-portal-page',
  standalone: true,
  imports: [CommonModule],
  template: `
    <div class="min-h-screen bg-[#0c0e14] text-slate-200 p-6">
      <div class="max-w-7xl mx-auto space-y-6">
        @if (overview(); as o) {
          <div class="flex flex-wrap items-center justify-between gap-4 border-b border-slate-800 pb-4">
            <div>
              <h1 class="text-2xl font-semibold text-white">AscentView SaaS Organization, Billing &amp; Compliance</h1>
              <p class="text-sm text-slate-400">
                Tenant: {{ o.activeTenantId }} · Plan: <span class="text-amber-400 uppercase">{{ o.subscription.planId }}</span> ({{ o.subscription.status }})
              </p>
            </div>
            <button (click)="acceptConsent()" class="px-4 py-2 rounded bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold">
              Accept Disclosures &amp; Consent
            </button>
          </div>

          <!-- Configurable Plans -->
          <div class="grid grid-cols-1 md:grid-cols-4 gap-4">
            @for (plan of o.plans; track plan.id) {
              <div class="bg-[#131722] border border-slate-800 rounded-lg p-4 space-y-3">
                <div class="flex justify-between items-center">
                  <h2 class="text-base font-semibold text-white">{{ plan.name }}</h2>
                  <span class="text-sm font-semibold text-amber-400">\${{ plan.monthlyPriceUsd }}/mo</span>
                </div>
                <div class="text-xs text-slate-400 space-y-1">
                  <div>AI Requests: {{ plan.quotas.aiRequestsPerMonth }}/mo</div>
                  <div>Backtests: {{ plan.quotas.backtestsPerMonth }}/mo</div>
                  <div>Max Alerts: {{ plan.quotas.maxAlerts }}</div>
                  <div>Max Brokers: {{ plan.quotas.maxBrokers }}</div>
                </div>
                <button
                  (click)="switchPlan(plan.id)"
                  [disabled]="o.subscription.planId === plan.id && o.subscription.status === 'ACTIVE'"
                  class="w-full py-1.5 rounded bg-amber-500 hover:bg-amber-400 disabled:opacity-40 text-slate-950 font-semibold text-xs">
                  {{ o.subscription.planId === plan.id ? 'Current Plan' : 'Select Plan' }}
                </button>
              </div>
            }
          </div>

          <!-- Usage Metering & Platform Health -->
          <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div class="bg-[#131722] border border-slate-800 rounded-lg p-4 space-y-2">
              <h3 class="text-sm font-semibold text-white">Tenant Usage Metering</h3>
              <div class="text-xs text-slate-300 space-y-1">
                <div>AI Requests: {{ o.usage.aiRequests }}</div>
                <div>AI Tokens: {{ o.usage.aiTokens }}</div>
                <div>Backtests Executed: {{ o.usage.backtestExecutions }}</div>
                <div>API Calls: {{ o.usage.apiCalls }}</div>
              </div>
            </div>

            <div class="bg-[#131722] border border-slate-800 rounded-lg p-4 space-y-2">
              <h3 class="text-sm font-semibold text-white">Compliance &amp; Risk Disclosures</h3>
              <p class="text-xs text-slate-400">{{ o.compliance.riskDisclosure }}</p>
              <p class="text-xs text-amber-300/80">{{ o.compliance.jurisdictionNote }}</p>
              <div class="text-[11px] text-slate-500">
                ToS v{{ o.compliance.termsOfServiceVersion }} · Privacy v{{ o.compliance.privacyPolicyVersion }} · Retention: {{ o.compliance.dataRetentionDays }} days
              </div>
            </div>
          </div>
        }
      </div>
    </div>
  `
})
export class SaasPortalPageComponent implements OnInit {
  private readonly http = inject(HttpClient);
  overview = signal<any>(null);

  ngOnInit(): void {
    this.loadOverview();
  }

  loadOverview(): void {
    this.http.get<any>('/api/v1/saas/overview').subscribe({
      next: res => { if (res.ok) this.overview.set(res.overview ?? res); }
    });
  }

  switchPlan(planId: string): void {
    this.http.post<any>('/api/v1/saas/subscription/change', { planId, billingCycle: 'monthly' }).subscribe({
      next: () => this.loadOverview()
    });
  }

  acceptConsent(): void {
    this.http.post<any>('/api/v1/saas/compliance/consent', {}).subscribe({
      next: () => this.loadOverview()
    });
  }
}
