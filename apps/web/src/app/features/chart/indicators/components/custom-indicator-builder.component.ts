import { Component, OnInit, computed, inject, input, output, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { HttpClient } from '@angular/common/http';
import { ICustomIndicatorDefinition } from '../models/indicator-models';
import { IndicatorStateService } from '../services/indicator-state.service';
import { compilePineScript } from '../engine/pine-script-compiler';

const DEFAULT_PINE_SCRIPT = `// This Pine Script® code is subject to the terms of the Mozilla Public License 2.0
//@version=6
indicator("My script", overlay=true)
plot(close, title="Close", color=color.blue, linewidth=2)
`;

@Component({
  selector: 'app-custom-indicator-builder',
  standalone: true,
  imports: [CommonModule, FormsModule],
  template: `
    <div class="pine-shell">
      <!-- Top Window Title Bar -->
      <div class="pine-win-bar">
        <div class="win-left">
          <span class="pine-badge-icon">⌘</span>
          <span class="win-title">Pine Editor</span>
        </div>
        <button type="button" class="win-close" (click)="cancel.emit()" aria-label="Close Pine Editor">✕</button>
      </div>

      <!-- Script Action Toolbar -->
      <div class="pine-toolbar">
        <div class="tb-left">
          <span class="script-wave">∿</span>
          <input
            type="text"
            class="script-title-input"
            [(ngModel)]="scriptTitle"
            placeholder="Untitled script"
            aria-label="Script name" />
        </div>

        <div class="tb-actions">
          <button type="button" class="pine-btn" (click)="handleSave(true)">
            <span class="play-tri">▷</span> Add to chart
          </button>
          <button type="button" class="pine-btn save-btn" (click)="handleSave(false)">
            ☁ Save
          </button>
          <button type="button" class="pine-btn publish-btn" [disabled]="publishing()" (click)="handlePublish()">
            {{ publishing() ? 'Publishing...' : 'Publish script' }}
          </button>
        </div>
      </div>

      <!-- Quick Snippets Strip -->
      <div class="pine-snippets">
        <span class="snip-lbl">Pine v6:</span>
        <button type="button" class="snip-chip" (click)="insertLine('len = input.int(14, &quot;Length&quot;)')">input.int</button>
        <button type="button" class="snip-chip" (click)="insertLine('plot(ta.sma(close, 20), title=&quot;SMA 20&quot;, color=color.blue)')">ta.sma</button>
        <button type="button" class="snip-chip" (click)="insertLine('plot(ta.ema(close, 9), title=&quot;EMA 9&quot;, color=color.orange)')">ta.ema</button>
        <button type="button" class="snip-chip" (click)="insertLine('plot(ta.rsi(close, 14), title=&quot;RSI&quot;, color=color.purple)')">ta.rsi</button>
      </div>

      <!-- Code Editor Area with Line Numbers -->
      <div class="pine-editor-body">
        <div class="line-gutter" aria-hidden="true">
          @for (num of lineNumbers(); track num) {
            <div class="line-num">{{ num }}</div>
          }
        </div>
        <textarea
          class="pine-textarea"
          [(ngModel)]="code"
          (keyup)="updateCursor($event)"
          (click)="updateCursor($event)"
          (ngModelChange)="onCodeChange()"
          spellcheck="false"
          aria-label="Pine Script code editor"></textarea>
      </div>

      <!-- Bottom Status Bar -->
      <div class="pine-status-bar">
        <div class="status-left">
          @if (statusMsg(); as msg) {
            <span [class.status-err]="isError()" [class.status-ok]="!isError()">{{ msg }}</span>
          } @else {
            <span class="status-muted">Ready</span>
          }
        </div>
        <div class="status-right">
          <span>Line {{ cursorLine() }}, Col {{ cursorCol() }}</span>
          <span class="pine-ver">Pine Script® v6</span>
        </div>
      </div>
    </div>
  `,
  styles: [`
    .pine-shell {
      display: flex;
      flex-direction: column;
      height: 540px;
      background: #ffffff;
      color: #131722;
      border-radius: 10px;
      overflow: hidden;
      border: 1px solid #e0e3eb;
      font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
    }
    .pine-win-bar {
      display: flex;
      justify-content: space-between;
      align-items: center;
      padding: 8px 14px;
      border-bottom: 1px solid #e0e3eb;
      background: #ffffff;
    }
    .win-left { display: flex; align-items: center; gap: 8px; font-size: 13px; font-weight: 600; }
    .pine-badge-icon { font-size: 14px; color: #434651; }
    .win-close { border: none; background: transparent; font-size: 15px; cursor: pointer; color: #787b86; padding: 2px 6px; border-radius: 4px; }
    .win-close:hover { background: #f0f3fa; color: #131722; }

    .pine-toolbar {
      display: flex;
      justify-content: space-between;
      align-items: center;
      flex-wrap: wrap;
      gap: 8px;
      padding: 8px 14px;
      border-bottom: 1px solid #e0e3eb;
      background: #ffffff;
    }
    .tb-left { display: flex; align-items: center; gap: 6px; }
    .script-wave { font-size: 18px; color: #131722; }
    .script-title-input {
      border: 1px solid transparent;
      border-radius: 6px;
      padding: 4px 8px;
      font-size: 15px;
      font-weight: 600;
      color: #131722;
      background: transparent;
      width: 190px;
    }
    .script-title-input:focus { outline: none; border-color: #2962ff; background: #f8f9fd; }

    .tb-actions { display: flex; align-items: center; gap: 8px; }
    .pine-btn {
      display: inline-flex;
      align-items: center;
      gap: 5px;
      padding: 6px 12px;
      border-radius: 6px;
      border: 1px solid #d1d4dc;
      background: #ffffff;
      color: #131722;
      font-size: 12.5px;
      font-weight: 500;
      cursor: pointer;
    }
    .pine-btn:hover { background: #f0f3fa; }
    .save-btn { border-color: transparent; color: #2962ff; }
    .publish-btn { border-color: #131722; font-weight: 600; }
    .play-tri { font-size: 11px; }

    .pine-snippets {
      display: flex;
      align-items: center;
      gap: 6px;
      padding: 5px 14px;
      background: #f8f9fd;
      border-bottom: 1px solid #e0e3eb;
      font-size: 11px;
    }
    .snip-lbl { color: #787b86; font-weight: 600; }
    .snip-chip {
      border: 1px solid #e0e3eb;
      background: #ffffff;
      color: #2962ff;
      border-radius: 4px;
      padding: 2px 7px;
      font-size: 11px;
      font-family: 'JetBrains Mono', monospace;
      cursor: pointer;
    }
    .snip-chip:hover { background: #eef2ff; }

    .pine-editor-body {
      flex: 1;
      display: flex;
      min-height: 0;
      background: #ffffff;
      overflow: hidden;
    }
    .line-gutter {
      width: 44px;
      padding: 12px 8px 12px 0;
      text-align: right;
      background: #ffffff;
      color: #9598a1;
      font-family: 'JetBrains Mono', 'Chivo Mono', monospace;
      font-size: 13px;
      line-height: 20px;
      user-select: none;
      overflow: hidden;
    }
    .pine-textarea {
      flex: 1;
      border: none;
      outline: none;
      resize: none;
      padding: 12px 14px 12px 6px;
      font-family: 'JetBrains Mono', 'Chivo Mono', monospace;
      font-size: 13px;
      line-height: 20px;
      color: #131722;
      background: #ffffff;
      tab-size: 4;
    }

    .pine-status-bar {
      display: flex;
      justify-content: space-between;
      align-items: center;
      padding: 6px 14px;
      border-top: 1px solid #e0e3eb;
      background: #ffffff;
      font-size: 11.5px;
      color: #787b86;
    }
    .status-right { display: flex; align-items: center; gap: 14px; }
    .pine-ver { font-weight: 500; color: #131722; }
    .status-ok { color: #089981; font-weight: 500; }
    .status-err { color: #f23645; font-weight: 500; }
    .status-muted { color: #787b86; }
  `]
})
export class CustomIndicatorBuilderComponent implements OnInit {
  private readonly indicatorState = inject(IndicatorStateService);
  private readonly http = inject(HttpClient);

  editDefinition = input<ICustomIndicatorDefinition | null>(null);
  cancel = output<void>();
  saved = output<{ definition: ICustomIndicatorDefinition; addedToChart: boolean }>();

  scriptTitle = 'Untitled script';
  code = DEFAULT_PINE_SCRIPT;
  savedId = signal<string | null>(null);
  publishing = signal(false);
  statusMsg = signal<string | null>(null);
  isError = signal(false);
  cursorLine = signal(1);
  cursorCol = signal(1);

  readonly lineNumbers = computed(() => {
    const count = Math.max(12, this.code.split(/\r?\n/).length);
    return Array.from({ length: count }, (_, i) => i + 1);
  });

  ngOnInit(): void {
    const existing = this.editDefinition();
    if (existing) {
      this.savedId.set(existing.id);
      this.scriptTitle = existing.name;
      if (existing.pineScript) {
        this.code = existing.pineScript;
      } else {
        const plotLines = existing.plots
          .map(p => `plot(${p.formula}, title="${p.label}", color=${p.color}, linewidth=${p.lineWidth})`)
          .join('\n');
        this.code = `//@version=6\nindicator("${existing.name}", overlay=${existing.isOverlay})\n${plotLines}\n`;
      }
    }
  }

  onCodeChange(): void {
    const compiled = compilePineScript(this.code, this.scriptTitle);
    if (compiled.name && compiled.name !== 'My script') {
      this.scriptTitle = compiled.name;
    }
  }

  updateCursor(ev: Event): void {
    const ta = ev.target as HTMLTextAreaElement;
    const pos = ta.selectionStart ?? 0;
    const before = this.code.slice(0, pos).split(/\r?\n/);
    this.cursorLine.set(before.length);
    this.cursorCol.set((before[before.length - 1]?.length ?? 0) + 1);
  }

  insertLine(snippet: string): void {
    this.code = `${this.code.trimEnd()}\n${snippet}\n`;
  }

  handleSave(addToChart: boolean): ICustomIndicatorDefinition | null {
    const compiled = compilePineScript(this.code, this.scriptTitle);
    if (!compiled.ok) {
      this.isError.set(true);
      this.statusMsg.set(compiled.error || 'Pine Script compile error.');
      return null;
    }

    const payload = {
      name: this.scriptTitle.trim() || compiled.name,
      shortName: compiled.shortName,
      description:
        compiled.engineType === 'luxalgo-smc'
          ? `LuxAlgo Smart Money Concepts (${compiled.inputs.length} inputs)`
          : `Pine Script v6 (${compiled.plots.length} plot${compiled.plots.length > 1 ? 's' : ''})`,
      category: 'custom' as const,
      isOverlay: compiled.isOverlay,
      inputs: compiled.inputs,
      plots: compiled.plots,
      referenceLevels: [] as number[],
      engineType: compiled.engineType ?? 'formula',
      pineScript: this.code
    };

    const existingId = this.savedId();
    const def = existingId
      ? this.indicatorState.updateCustomIndicator(existingId, payload)
      : this.indicatorState.saveCustomIndicator(payload);

    if (def) {
      this.savedId.set(def.id);
      this.isError.set(false);
      this.statusMsg.set(addToChart ? `Added "${def.name}" to chart.` : `Saved "${def.name}" to your indicators.`);
      if (addToChart) {
        this.saved.emit({ definition: def, addedToChart: true });
      }
      return def;
    }
    return null;
  }

  handlePublish(): void {
    const def = this.handleSave(false);
    if (!def) return;
    this.publishing.set(true);
    this.http.post(`/api/v1/indicators/custom/${encodeURIComponent(def.id)}/publish`, {}).subscribe({
      next: () => {
        this.publishing.set(false);
        this.isError.set(false);
        this.statusMsg.set(`Published "${def.name}" to Public Indicator Library for all users.`);
      },
      error: err => {
        this.publishing.set(false);
        this.isError.set(true);
        this.statusMsg.set(err?.error?.error || 'Sign in required to publish scripts.');
      }
    });
  }
}
