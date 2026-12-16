import { Component, OnInit, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { HttpClient } from '@angular/common/http';

@Component({
  selector: 'app-ai-intelligence-page',
  standalone: true,
  imports: [CommonModule, FormsModule],
  template: `
    <div class="min-h-screen bg-[#0c0e14] text-slate-200 p-6">
      <div class="max-w-7xl mx-auto space-y-6">
        <div class="flex flex-wrap items-center justify-between gap-4 border-b border-slate-800 pb-4">
          <div>
            <h1 class="text-2xl font-semibold text-white">AI Market Intelligence &amp; Copilot</h1>
            <p class="text-sm text-slate-400">
              Grounded market regime detection, multi-timeframe confluence, and cited Copilot analysis.
            </p>
          </div>
          <div class="flex items-center gap-2">
            <input [(ngModel)]="instrument" class="bg-slate-900 border border-slate-700 rounded px-3 py-1.5 text-sm text-white w-32" />
            <select [(ngModel)]="timeframe" class="bg-slate-900 border border-slate-700 rounded px-3 py-1.5 text-sm text-white">
              <option value="5m">5m</option>
              <option value="15m">15m</option>
              <option value="1h">1h</option>
              <option value="4h">4h</option>
              <option value="1d">1d</option>
            </select>
            <button (click)="loadSummary()" class="bg-amber-500 hover:bg-amber-400 text-slate-950 font-semibold px-4 py-1.5 rounded text-sm">
              Analyze
            </button>
          </div>
        </div>

        @if (summary(); as s) {
          <div class="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div class="bg-[#131722] border border-slate-800 rounded-lg p-4 space-y-2">
              <div class="text-xs text-slate-400">Market Regime</div>
              <div class="text-lg font-semibold text-amber-400">{{ s.regime.regime }}</div>
              <div class="text-xs text-slate-300">Alignment Score: {{ s.regime.confidenceScore }}/100</div>
              <div class="text-[11px] text-slate-500">{{ s.regime.disclaimer }}</div>
            </div>

            <div class="bg-[#131722] border border-slate-800 rounded-lg p-4 space-y-2">
              <div class="text-xs text-slate-400">Multi-Timeframe Confluence</div>
              <div class="text-lg font-semibold text-white">{{ s.confluence.totalScore }}/100 ({{ s.confluence.directionalBias }})</div>
              <div class="text-xs text-slate-300">HTF: {{ s.higherTimeframeTrend }}</div>
              <div class="text-[11px] text-slate-500">{{ s.confluence.disclaimer }}</div>
            </div>

            <div class="bg-[#131722] border border-slate-800 rounded-lg p-4 space-y-2">
              <div class="text-xs text-slate-400">Scenarios</div>
              <div class="text-xs text-emerald-400">Bullish: {{ s.scenarios.bullish.summary }}</div>
              <div class="text-xs text-rose-400">Bearish: {{ s.scenarios.bearish.summary }}</div>
            </div>
          </div>
        }

        <!-- AI Copilot Chat -->
        <div class="bg-[#131722] border border-slate-800 rounded-lg p-5 space-y-4">
          <h2 class="text-lg font-medium text-white">AI Copilot</h2>
          <div class="flex flex-wrap gap-2">
            @for (q of suggestedQuestions; track q) {
              <button (click)="ask(q)" class="px-3 py-1 rounded bg-slate-800 hover:bg-slate-700 text-xs text-slate-300">
                {{ q }}
              </button>
            }
          </div>
          <div class="flex gap-2">
            <input
              [(ngModel)]="question"
              (keyup.enter)="ask(question)"
              placeholder="Ask about market structure, liquidity, regime, or signals..."
              class="flex-1 bg-slate-900 border border-slate-700 rounded px-3 py-2 text-sm text-white" />
            <button (click)="ask(question)" class="bg-amber-500 hover:bg-amber-400 text-slate-950 font-semibold px-4 py-2 rounded text-sm">
              Ask
            </button>
          </div>

          @if (copilotReply(); as reply) {
            <div class="bg-slate-900/70 border border-slate-800 rounded p-4 space-y-2">
              <p class="text-sm text-slate-200">{{ reply.answer }}</p>
              <div class="text-xs text-slate-400">
                Citations:
                @for (c of reply.citations; track c.event) {
                  <span class="inline-block mr-3 text-amber-300">[{{ c.instrument }} {{ c.timeframe }}] {{ c.event }}</span>
                }
              </div>
            </div>
          }
        </div>
      </div>
    </div>
  `
})
export class AiIntelligencePageComponent implements OnInit {
  private readonly http = inject(HttpClient);

  instrument = 'XAUUSD';
  timeframe = '15m';
  question = '';
  summary = signal<any>(null);
  copilotReply = signal<any>(null);

  suggestedQuestions = [
    'What is the current market regime?',
    'What are the important liquidity levels?',
    'What is the current market structure?',
    'Why did this strategy generate a signal?'
  ];

  ngOnInit(): void {
    this.loadSummary();
  }

  loadSummary(): void {
    this.http.get<any>(`/api/v1/ai/summary?instrument=${encodeURIComponent(this.instrument)}&timeframe=${encodeURIComponent(this.timeframe)}`)
      .subscribe({ next: res => { if (res.ok) this.summary.set(res.summary); } });
  }

  ask(q: string): void {
    const text = q.trim();
    if (!text) return;
    this.question = text;
    this.http.post<any>('/api/v1/ai/copilot', {
      instrument: this.instrument,
      timeframe: this.timeframe,
      question: text
    }).subscribe({ next: res => { if (res.ok) this.copilotReply.set(res.response); } });
  }
}
