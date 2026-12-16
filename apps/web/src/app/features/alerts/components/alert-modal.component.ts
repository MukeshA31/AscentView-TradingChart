import { Component, inject, signal, input, output } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { AlertStateService } from '../services/alert-state.service';
import { WorkstationStateService } from '../../../core/state/workstation.state';
import { AlertConditionType, AlertFrequency, IAlertConfig } from '../models/alert.models';

@Component({
  selector: 'app-alert-modal',
  standalone: true,
  imports: [CommonModule, FormsModule],
  template: `
    <div class="modal-backdrop" (click)="closeModal()">
      <div class="modal-panel" (click)="$event.stopPropagation()">
        <!-- Header -->
        <div class="modal-header">
          <div class="title-wrap">
            <span class="icon">⏰</span>
            <h3>{{ editAlert() ? 'Edit Alert' : 'Create Alert' }}</h3>
          </div>
          <button class="close-btn" (click)="closeModal()">✕</button>
        </div>

        <div class="modal-body">
          <!-- Symbol & Timeframe Display -->
          <div class="field-row">
            <label>Instrument</label>
            <div class="instrument-badge">
              <span class="sym">{{ symbol }}</span>
              <span class="tf">{{ timeframe }}</span>
            </div>
          </div>

          <!-- Alert Name -->
          <div class="field-row">
            <label>Alert Name</label>
            <input 
              type="text" 
              class="input-control" 
              [(ngModel)]="name" 
              placeholder="e.g. Resistance Breakout">
          </div>

          <!-- Condition Type -->
          <div class="field-row">
            <label>Condition</label>
            <select class="select-control" [(ngModel)]="conditionType">
              <option value="price_above">Price Above (&gt;)</option>
              <option value="price_below">Price Below (&lt;)</option>
              <option value="price_crossing">Price Crossing</option>
              <option value="price_crossing_up">Price Crossing Up</option>
              <option value="price_crossing_down">Price Crossing Down</option>
              <option value="percent_change_up">Change (%) Above (+X%)</option>
              <option value="percent_change_down">Change (%) Below (-X%)</option>
              <option value="volume_spike">Volume Spike (shares)</option>
            </select>
          </div>

          <!-- Threshold Input -->
          <div class="field-row">
            <label>Threshold Value</label>
            <div class="input-with-addon">
              <input 
                type="number" 
                class="input-control" 
                [(ngModel)]="threshold" 
                placeholder="0.00" 
                step="any">
              <span class="addon">{{ conditionType.includes('percent') ? '%' : 'pts' }}</span>
            </div>
          </div>

          <!-- Trigger Frequency -->
          <div class="field-row">
            <label>Frequency</label>
            <div class="radio-group">
              <label class="radio-label">
                <input type="radio" value="once" [(ngModel)]="frequency">
                <span>Only Once (auto-triggers)</span>
              </label>
              <label class="radio-label">
                <input type="radio" value="every_time" [(ngModel)]="frequency">
                <span>Every Time condition is met</span>
              </label>
            </div>
          </div>

          <!-- Notification Channels -->
          <div class="field-row">
            <label>Notifications</label>
            <div class="checkbox-group">
              <label class="check-label">
                <input type="checkbox" [(ngModel)]="inAppPopup">
                <span>In-App Pop-up Message</span>
              </label>
              <label class="check-label">
                <input type="checkbox" [(ngModel)]="soundAlert">
                <span>Sound Alarm</span>
              </label>
            </div>
          </div>

          <!-- Custom Message -->
          <div class="field-row">
            <label>Message (Optional)</label>
            <textarea 
              class="textarea-control" 
              [(ngModel)]="customMessage" 
              rows="2" 
              placeholder="Custom notification message..."></textarea>
          </div>
        </div>

        <!-- Footer -->
        <div class="modal-footer">
          <button class="btn secondary" (click)="closeModal()">Cancel</button>
          <button class="btn primary" (click)="saveAlert()">
            {{ editAlert() ? 'Update Alert' : 'Create Alert' }}
          </button>
        </div>
      </div>
    </div>
  `,
  styles: [`
    .modal-backdrop {
      position: fixed;
      top: 0;
      left: 0;
      width: 100vw;
      height: 100vh;
      background: rgba(0, 0, 0, 0.65);
      backdrop-filter: blur(4px);
      z-index: 1200;
      display: flex;
      align-items: center;
      justify-content: center;
    }
    .modal-panel {
      width: 480px;
      background: var(--bg-secondary);
      border: 1px solid var(--border-primary);
      border-radius: var(--radius-md);
      box-shadow: 0 16px 40px rgba(0, 0, 0, 0.7);
      display: flex;
      flex-direction: column;
      overflow: hidden;
      animation: modalSlide 0.15s ease-out;
    }
    @keyframes modalSlide {
      from { transform: scale(0.96); opacity: 0; }
      to { transform: scale(1); opacity: 1; }
    }
    .modal-header {
      padding: 12px 16px;
      border-bottom: 1px solid var(--border-primary);
      display: flex;
      justify-content: space-between;
      align-items: center;
      background: var(--bg-primary);
      .title-wrap {
        display: flex;
        align-items: center;
        gap: 8px;
        .icon { font-size: 16px; }
        h3 { margin: 0; font-size: 14px; font-weight: 700; color: var(--text-primary); }
      }
      .close-btn {
        background: transparent;
        border: none;
        color: var(--text-muted);
        font-size: 14px;
        cursor: pointer;
        &:hover { color: var(--text-primary); }
      }
    }
    .modal-body {
      padding: 16px;
      display: flex;
      flex-direction: column;
      gap: 14px;
    }
    .field-row {
      display: flex;
      flex-direction: column;
      gap: 5px;
      label {
        font-size: 11px;
        font-weight: 600;
        color: var(--text-secondary);
      }
    }
    .instrument-badge {
      display: flex;
      align-items: center;
      gap: 6px;
      background: var(--bg-primary);
      border: 1px solid var(--border-primary);
      padding: 6px 10px;
      border-radius: var(--radius-sm);
      .sym { font-weight: 700; font-size: 12px; color: var(--text-primary); }
      .tf { font-size: 10px; background: var(--bg-tertiary); padding: 1px 4px; border-radius: 2px; color: var(--text-secondary); }
    }
    .input-control, .select-control, .textarea-control {
      background: var(--bg-primary);
      border: 1px solid var(--border-primary);
      border-radius: var(--radius-sm);
      padding: 6px 10px;
      color: var(--text-primary);
      font-size: 12px;
      outline: none;
      &:focus { border-color: var(--ascent-brand); }
    }
    .input-with-addon {
      display: flex;
      align-items: center;
      position: relative;
      .input-control { width: 100%; padding-right: 32px; font-family: var(--font-mono); }
      .addon {
        position: absolute;
        right: 10px;
        font-size: 11px;
        color: var(--text-muted);
        font-family: var(--font-mono);
      }
    }
    .radio-group, .checkbox-group {
      display: flex;
      flex-direction: column;
      gap: 6px;
      .radio-label, .check-label {
        display: flex;
        align-items: center;
        gap: 8px;
        font-size: 12px;
        color: var(--text-primary);
        cursor: pointer;
        input { cursor: pointer; }
      }
    }
    .modal-footer {
      padding: 10px 16px;
      border-top: 1px solid var(--border-primary);
      display: flex;
      justify-content: flex-end;
      gap: 8px;
      background: var(--bg-primary);
      .btn {
        padding: 6px 14px;
        font-size: 12px;
        font-weight: 600;
        border-radius: var(--radius-sm);
        cursor: pointer;
        &.secondary {
          background: var(--bg-tertiary);
          border: 1px solid var(--border-primary);
          color: var(--text-primary);
          &:hover { background: var(--bg-active); }
        }
        &.primary {
          background: var(--accent-primary);
          border: 1px solid var(--accent-primary);
          color: var(--accent-on-primary);
          &:hover { filter: brightness(1.08); }
        }
      }
    }
  `]
})
export class AlertModalComponent {
  private readonly alertState = inject(AlertStateService);
  private readonly workstation = inject(WorkstationStateService);

  readonly editAlert = input<IAlertConfig | null>(null);
  readonly close = output<void>();

  symbol = this.workstation.activeSymbol();
  timeframe: string = this.workstation.activeTimeframe();
  name = 'Price Alert';
  conditionType: AlertConditionType = 'price_above';
  threshold = 3000;
  frequency: AlertFrequency = 'once';
  inAppPopup = true;
  soundAlert = true;
  customMessage = '';

  ngOnInit(): void {
    const existing = this.editAlert();
    if (existing) {
      this.symbol = existing.symbol;
      this.timeframe = existing.timeframe;
      this.name = existing.name;
      this.conditionType = existing.condition.type;
      this.threshold = existing.condition.threshold;
      this.frequency = existing.frequency;
      this.inAppPopup = existing.notification.inAppPopup;
      this.soundAlert = existing.notification.soundAlert;
      this.customMessage = existing.message || '';
    } else {
      this.symbol = this.workstation.activeSymbol();
      this.timeframe = this.workstation.activeTimeframe();
      this.name = `${this.symbol} Target`;
    }
  }

  saveAlert(): void {
    const existing = this.editAlert();
    if (existing) {
      this.alertState.updateAlert(existing.id, {
        name: this.name,
        condition: {
          type: this.conditionType,
          threshold: Number(this.threshold)
        },
        frequency: this.frequency,
        notification: {
          inAppPopup: this.inAppPopup,
          soundAlert: this.soundAlert,
          browserNotification: false,
          emailNotification: false
        },
        message: this.customMessage
      });
    } else {
      this.alertState.createAlert({
        name: this.name,
        symbol: this.symbol,
        timeframe: this.timeframe,
        condition: {
          type: this.conditionType,
          threshold: Number(this.threshold)
        },
        frequency: this.frequency,
        notification: {
          inAppPopup: this.inAppPopup,
          soundAlert: this.soundAlert,
          browserNotification: false,
          emailNotification: false
        },
        message: this.customMessage,
        expiresAt: null,
        status: 'active'
      });
    }

    this.closeModal();
  }

  closeModal(): void {
    this.close.emit();
  }
}
