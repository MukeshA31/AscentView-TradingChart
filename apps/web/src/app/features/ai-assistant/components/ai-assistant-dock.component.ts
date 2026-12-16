import { Component, inject, signal, ElementRef, ViewChild, AfterViewChecked } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { AIAssistantService } from '../services/ai-assistant.service';
import { WorkstationStateService } from '../../../core/state/workstation.state';
import { DrawingStateService } from '../../chart/drawing/services/drawing-state.service';
import { IndicatorStateService } from '../../chart/indicators/services/indicator-state.service';
import { ChartMarketDataService } from '../../chart/services/chart-market-data.service';
import { IAIPresetQuery } from '../models/ai-assistant.models';

@Component({
  selector: 'app-ai-assistant-dock',
  standalone: true,
  imports: [CommonModule, FormsModule],
  template: `
    <div class="ai-dock-container">
      <!-- Toolbar Header -->
      <div class="ai-toolbar">
        <div class="ai-badge">
          <span class="ai-sparkle">✨</span>
          <span class="ai-title">AscentView Copilot</span>
        </div>
        <button class="clear-btn" (click)="aiService.clearConversation()" title="Clear Conversation">
          🧹 Clear
        </button>
      </div>

      <!-- Quick Context Preset Chips -->
      <div class="preset-chips">
        @for (query of aiService.presetQueries(); track query.id) {
          <button 
            class="chip-btn" 
            [disabled]="aiService.isThinking()"
            (click)="triggerPreset(query)">
            <span>{{ query.icon }}</span>
            <span>{{ query.label }}</span>
          </button>
        }
      </div>

      <!-- Chat History Stream -->
      <div class="chat-stream" #scrollContainer>
        @for (msg of aiService.messages(); track msg.id) {
          <div class="msg-bubble" [class.user]="msg.role === 'user'" [class.assistant]="msg.role === 'assistant'">
            <div class="msg-meta">
              <span class="role-tag">{{ msg.role === 'user' ? 'You' : 'AscentView AI' }}</span>
              <span class="time">{{ msg.timestamp | date:'HH:mm:ss' }}</span>
            </div>
            <div class="msg-content" [innerHTML]="formatMessage(msg.content)"></div>
            @if (msg.provenance; as prov) {
              <div class="provenance-bar">
                <span>Ref: {{ prov.symbol }} · {{ prov.timeframe }} · ₹{{ prov.lastPrice | number:'1.2-2' }}</span>
              </div>
            }
          </div>
        }

        @if (aiService.isThinking()) {
          <div class="thinking-bubble">
            <span class="thinking-dot"></span>
            <span class="thinking-dot"></span>
            <span class="thinking-dot"></span>
            <span class="thinking-label">Synthesizing chart context...</span>
          </div>
        }
      </div>

      <!-- User Input Prompt Bar -->
      <div class="input-bar">
        <textarea 
          class="prompt-input" 
          rows="2" 
          placeholder="Ask about this chart, support levels, or indicators..."
          [(ngModel)]="userInput"
          (keydown.enter)="onEnterPress($event)"
          [disabled]="aiService.isThinking()">
        </textarea>
        <button 
          class="send-btn" 
          [disabled]="!userInput.trim() || aiService.isThinking()"
          (click)="sendUserMessage()">
          ➤
        </button>
      </div>
    </div>
  `,
  styles: [`
    :host {
      display: flex;
      flex-direction: column;
      height: 100%;
      overflow: hidden;
      background: var(--bg-secondary);
    }
    .ai-dock-container {
      display: flex;
      flex-direction: column;
      height: 100%;
      overflow: hidden;
      font-size: 11px;
    }
    .ai-toolbar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: 8px 10px;
      background: var(--bg-primary);
      border-bottom: 1px solid var(--border-primary);
      flex-shrink: 0;
    }
    .ai-badge {
      display: flex;
      align-items: center;
      gap: 6px;
      .ai-sparkle { font-size: 14px; }
      .ai-title { font-weight: 700; color: var(--text-primary); font-size: 11px; }
    }
    .clear-btn {
      background: transparent;
      border: 1px solid var(--border-primary);
      color: var(--text-muted);
      border-radius: var(--radius-sm);
      padding: 2px 6px;
      font-size: 10px;
      cursor: pointer;
      &:hover { color: var(--text-primary); border-color: var(--border-subtle); }
    }

    .preset-chips {
      display: flex;
      flex-wrap: wrap;
      gap: 4px;
      padding: 6px 10px;
      background: var(--bg-tertiary);
      border-bottom: 1px solid var(--border-primary);
      flex-shrink: 0;
    }
    .chip-btn {
      display: flex;
      align-items: center;
      gap: 4px;
      background: var(--bg-primary);
      border: 1px solid var(--border-primary);
      color: var(--text-secondary);
      border-radius: 12px;
      padding: 3px 8px;
      font-size: 10px;
      font-weight: 600;
      white-space: nowrap;
      cursor: pointer;
      &:hover { color: var(--text-primary); border-color: var(--ascent-brand); }
      &:disabled { opacity: 0.5; cursor: not-allowed; }
    }

    .chat-stream {
      flex: 1;
      overflow-y: auto;
      padding: 10px;
      display: flex;
      flex-direction: column;
      gap: 10px;
    }
    .msg-bubble {
      display: flex;
      flex-direction: column;
      gap: 4px;
      padding: 8px 10px;
      border-radius: var(--radius-sm);
      line-height: 1.45;
      &.user {
        background: rgba(41, 98, 255, 0.15);
        border: 1px solid rgba(41, 98, 255, 0.3);
        align-self: flex-end;
        max-width: 90%;
      }
      &.assistant {
        background: var(--bg-primary);
        border: 1px solid var(--border-primary);
        align-self: flex-start;
        width: 100%;
      }
    }
    .msg-meta {
      display: flex;
      justify-content: space-between;
      font-size: 9px;
      color: var(--text-muted);
      font-family: var(--font-mono);
      .role-tag { font-weight: 700; color: var(--text-secondary); }
    }
    .msg-content {
      color: var(--text-primary);
      word-break: break-word;
      h3 { font-size: 11px; margin: 4px 0; color: var(--ascent-brand); }
      p { margin: 4px 0; }
      ul { margin: 4px 0 4px 16px; padding: 0; }
      li { margin-bottom: 2px; }
      code { background: var(--bg-tertiary); padding: 1px 3px; border-radius: 2px; font-family: var(--font-mono); }
      blockquote {
        margin: 4px 0;
        padding: 4px 8px;
        background: rgba(30, 34, 45, 0.6);
        border-left: 2px solid var(--border-subtle);
        color: var(--text-secondary);
        font-size: 10px;
      }
    }
    .provenance-bar {
      font-size: 9px;
      color: var(--text-muted);
      font-family: var(--font-mono);
      border-top: 1px solid rgba(42, 46, 57, 0.4);
      padding-top: 4px;
      margin-top: 4px;
    }

    .thinking-bubble {
      display: flex;
      align-items: center;
      gap: 6px;
      padding: 8px 10px;
      background: var(--bg-primary);
      border: 1px solid var(--border-primary);
      border-radius: var(--radius-sm);
      color: var(--text-muted);
      font-size: 10px;
      .thinking-dot {
        width: 4px;
        height: 4px;
        border-radius: 50%;
        background: var(--ascent-brand);
        animation: pulse 1s infinite alternate;
      }
    }
    @keyframes pulse {
      0% { opacity: 0.2; transform: scale(0.8); }
      100% { opacity: 1; transform: scale(1.2); }
    }

    .input-bar {
      display: flex;
      gap: 6px;
      padding: 8px 10px;
      background: var(--bg-primary);
      border-top: 1px solid var(--border-primary);
      flex-shrink: 0;
    }
    .prompt-input {
      flex: 1;
      background: var(--bg-secondary);
      border: 1px solid var(--border-primary);
      border-radius: var(--radius-sm);
      color: var(--text-primary);
      padding: 6px 8px;
      font-size: 11px;
      font-family: var(--font-family);
      outline: none;
      resize: none;
      &:focus { border-color: var(--ascent-brand); }
    }
    .send-btn {
      background: var(--accent-primary);
      color: var(--accent-on-primary);
      border: none;
      border-radius: var(--radius-sm);
      padding: 0 12px;
      font-size: 12px;
      cursor: pointer;
      &:hover { filter: brightness(1.08); }
      &:disabled { opacity: 0.5; cursor: not-allowed; }
    }
  `]
})
export class AIAssistantDockComponent implements AfterViewChecked {
  @ViewChild('scrollContainer') private scrollContainer?: ElementRef;

  readonly aiService = inject(AIAssistantService);
  private readonly workstation = inject(WorkstationStateService);
  private readonly drawingState = inject(DrawingStateService);
  private readonly indicatorState = inject(IndicatorStateService);
  private readonly marketData = inject(ChartMarketDataService);

  userInput: string = '';

  ngAfterViewChecked(): void {
    this.scrollToBottom();
  }

  scrollToBottom(): void {
    if (this.scrollContainer) {
      this.scrollContainer.nativeElement.scrollTop = this.scrollContainer.nativeElement.scrollHeight;
    }
  }

  onEnterPress(event: Event): void {
    const ke = event as KeyboardEvent;
    if (!ke.shiftKey) {
      ke.preventDefault();
      this.sendUserMessage();
    }
  }

  sendUserMessage(): void {
    const text = this.userInput.trim();
    if (!text || this.aiService.isThinking()) return;
    this.userInput = '';
    this.dispatchWithContext(text);
  }

  triggerPreset(preset: IAIPresetQuery): void {
    if (this.aiService.isThinking()) return;
    this.dispatchWithContext(preset.prompt);
  }

  private dispatchWithContext(prompt: string): void {
    const symbol = this.workstation.activeSymbol();
    const timeframe = this.workstation.activeTimeframe();

    this.marketData.getHistoricalCandles(symbol, timeframe, 120).subscribe({
      next: (res) => {
        const context = this.aiService.buildContext(
          symbol,
          timeframe,
          res.candles,
          this.indicatorState.activeIndicators(),
          this.drawingState.drawings()
        );
        this.aiService.submitQuery(prompt, context);
      },
      error: () => {
        const fallbackContext = this.aiService.buildContext(
          symbol,
          timeframe,
          [],
          this.indicatorState.activeIndicators(),
          this.drawingState.drawings()
        );
        this.aiService.submitQuery(prompt, fallbackContext);
      }
    });
  }

  formatMessage(content: string): string {
    // Process markdown alerts and blockquotes cleanly
    let formatted = content
      .replace(/^### (.*$)/gim, '<h3>$1</h3>')
      .replace(/^>\s*\[!NOTE\]\s*(.*$)/gim, '<blockquote><strong>Note:</strong> $1</blockquote>')
      .replace(/^>\s*\[!TIP\]\s*(.*$)/gim, '<blockquote><strong>Tip:</strong> $1</blockquote>')
      .replace(/^>\s*(.*$)/gim, '<blockquote>$1</blockquote>')
      .replace(/\*\*(.*?)\*\*/gim, '<strong>$1</strong>')
      .replace(/\*(.*?)\*/gim, '<em>$1</em>')
      .replace(/`([^`]+)`/gim, '<code>$1</code>')
      .replace(/\n/gim, '<br>');

    // Clean up consecutive or nested blockquote artifacts
    formatted = formatted.replace(/<\/blockquote><br><blockquote>/gim, '<br>');
    return formatted;
  }
}
