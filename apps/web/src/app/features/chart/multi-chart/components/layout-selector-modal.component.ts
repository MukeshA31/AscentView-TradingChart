import { Component, inject, output } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { MultiChartWorkspaceService } from '../services/multi-chart-workspace.service';
import { LayoutGridType, ISyncSettings } from '../models/multi-chart.models';

interface ILayoutOption {
  type: LayoutGridType;
  title: string;
  icon: string;
  count: number;
}

@Component({
  selector: 'app-layout-selector-modal',
  standalone: true,
  imports: [CommonModule, FormsModule],
  template: `
    <div class="modal-backdrop" (click)="closeModal()">
      <div class="modal-panel" (click)="$event.stopPropagation()">
        <!-- Header -->
        <div class="modal-header">
          <div class="title-wrap">
            <span class="icon">⊞</span>
            <h3>Workspace & Layouts</h3>
          </div>
          <button class="close-btn" (click)="closeModal()">✕</button>
        </div>

        <div class="modal-body">
          <!-- Section 1: Grid Presets -->
          <div class="section-block">
            <span class="section-label">SELECT CHART GRID</span>
            <div class="grid-presets">
              @for (preset of gridPresets; track preset.type) {
                <button 
                  class="grid-preset-btn" 
                  [class.active]="workspace.activeLayout().gridType === preset.type"
                  (click)="selectGrid(preset.type)"
                  [title]="preset.title">
                  <span class="preset-icon">{{ preset.icon }}</span>
                  <span class="preset-title">{{ preset.title }}</span>
                  <span class="pane-count">{{ preset.count }} charts</span>
                </button>
              }
            </div>
          </div>

          <!-- Section 2: Synchronization Toggles -->
          <div class="section-block">
            <span class="section-label">CHART SYNCHRONIZATION</span>
            <div class="sync-toggles">
              <label class="toggle-item">
                <input 
                  type="checkbox" 
                  [checked]="workspace.activeLayout().syncSettings.crosshair" 
                  (change)="toggleSync('crosshair')">
                <span class="toggle-text">
                  <strong>Crosshair</strong>
                  <small>Align crosshair cursor across all charts</small>
                </span>
              </label>

              <label class="toggle-item">
                <input 
                  type="checkbox" 
                  [checked]="workspace.activeLayout().syncSettings.timeRange" 
                  (change)="toggleSync('timeRange')">
                <span class="toggle-text">
                  <strong>Time Range</strong>
                  <small>Sync visible viewport scroll and zoom</small>
                </span>
              </label>

              <label class="toggle-item">
                <input 
                  type="checkbox" 
                  [checked]="workspace.activeLayout().syncSettings.symbol" 
                  (change)="toggleSync('symbol')">
                <span class="toggle-text">
                  <strong>Symbol</strong>
                  <small>Apply active symbol to all charts</small>
                </span>
              </label>

              <label class="toggle-item">
                <input 
                  type="checkbox" 
                  [checked]="workspace.activeLayout().syncSettings.timeframe" 
                  (change)="toggleSync('timeframe')">
                <span class="toggle-text">
                  <strong>Timeframe</strong>
                  <small>Apply active timeframe to all charts</small>
                </span>
              </label>
            </div>
          </div>

          <!-- Section 3: Saved Workspace Layouts -->
          <div class="section-block">
            <div class="section-header">
              <span class="section-label">SAVED WORKSPACES</span>
              <button class="new-ws-btn" (click)="saveNewWorkspace()">+ Save New</button>
            </div>
            <div class="workspace-list">
              @for (layout of workspace.layouts(); track layout.id) {
                <div 
                  class="workspace-item" 
                  [class.active]="workspace.activeLayout().id === layout.id">
                  <div class="ws-info" (click)="workspace.loadWorkspace(layout.id)">
                    <span class="ws-name">{{ layout.name }}</span>
                    <span class="ws-meta">{{ layout.gridType }} · {{ layout.panes.length }} charts</span>
                  </div>
                  <div class="ws-actions">
                    <button class="action-btn" (click)="workspace.duplicateWorkspace(layout.id)" title="Duplicate">📑</button>
                    <button class="action-btn" (click)="promptRename(layout.id, layout.name)" title="Rename">✏️</button>
                    @if (workspace.layouts().length > 1) {
                      <button class="action-btn danger" (click)="workspace.deleteWorkspace(layout.id)" title="Delete">🗑️</button>
                    }
                  </div>
                </div>
              }
            </div>
          </div>
        </div>

        <div class="modal-footer">
          <button class="btn secondary" (click)="closeModal()">Done</button>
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
      z-index: 1000;
      display: flex;
      align-items: center;
      justify-content: center;
    }
    .modal-panel {
      width: 540px;
      max-height: 85vh;
      background: var(--bg-secondary);
      border: 1px solid var(--border-primary);
      border-radius: var(--radius-md);
      box-shadow: 0 16px 40px rgba(0, 0, 0, 0.6);
      display: flex;
      flex-direction: column;
      overflow: hidden;
      animation: modalSlideIn 0.15s ease-out;
    }
    @keyframes modalSlideIn {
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
        .icon { color: var(--ascent-brand); font-size: 16px; }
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
      overflow-y: auto;
      display: flex;
      flex-direction: column;
      gap: 18px;
    }
    .section-block {
      display: flex;
      flex-direction: column;
      gap: 10px;
    }
    .section-header {
      display: flex;
      justify-content: space-between;
      align-items: center;
    }
    .section-label {
      font-size: 11px;
      font-weight: 700;
      letter-spacing: 0.5px;
      color: var(--text-muted);
    }
    .new-ws-btn {
      background: transparent;
      border: none;
      color: var(--ascent-brand);
      font-size: 11px;
      font-weight: 600;
      cursor: pointer;
      &:hover { text-decoration: underline; }
    }
    .grid-presets {
      display: grid;
      grid-template-columns: repeat(4, 1fr);
      gap: 8px;
    }
    .grid-preset-btn {
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      padding: 10px 6px;
      background: var(--bg-primary);
      border: 1px solid var(--border-primary);
      border-radius: var(--radius-sm);
      cursor: pointer;
      transition: all 0.15s ease;
      &:hover {
        border-color: var(--ascent-brand);
        background: var(--bg-tertiary);
      }
      &.active {
        border-color: var(--ascent-brand);
        background: rgba(41, 98, 255, 0.15);
      }
      .preset-icon { font-size: 18px; margin-bottom: 4px; }
      .preset-title { font-size: 11px; font-weight: 600; color: var(--text-primary); }
      .pane-count { font-size: 10px; color: var(--text-muted); }
    }
    .sync-toggles {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 8px;
    }
    .toggle-item {
      display: flex;
      align-items: flex-start;
      gap: 8px;
      background: var(--bg-primary);
      padding: 8px 10px;
      border-radius: var(--radius-sm);
      border: 1px solid var(--border-primary);
      cursor: pointer;
      input { margin-top: 3px; cursor: pointer; }
      .toggle-text {
        display: flex;
        flex-direction: column;
        strong { font-size: 12px; color: var(--text-primary); }
        small { font-size: 10px; color: var(--text-muted); }
      }
    }
    .workspace-list {
      display: flex;
      flex-direction: column;
      gap: 6px;
      max-height: 140px;
      overflow-y: auto;
    }
    .workspace-item {
      display: flex;
      justify-content: space-between;
      align-items: center;
      padding: 8px 12px;
      background: var(--bg-primary);
      border: 1px solid var(--border-primary);
      border-radius: var(--radius-sm);
      &.active {
        border-color: var(--ascent-brand);
        background: rgba(41, 98, 255, 0.08);
      }
      .ws-info {
        flex: 1;
        cursor: pointer;
        display: flex;
        flex-direction: column;
        .ws-name { font-size: 12px; font-weight: 600; color: var(--text-primary); }
        .ws-meta { font-size: 10px; color: var(--text-muted); }
      }
      .ws-actions {
        display: flex;
        gap: 4px;
        .action-btn {
          background: transparent;
          border: none;
          cursor: pointer;
          font-size: 12px;
          opacity: 0.7;
          &:hover { opacity: 1; }
          &.danger:hover { color: var(--color-bear); }
        }
      }
    }
    .modal-footer {
      padding: 10px 16px;
      border-top: 1px solid var(--border-primary);
      display: flex;
      justify-content: flex-end;
      background: var(--bg-primary);
      .btn {
        padding: 6px 14px;
        font-size: 12px;
        font-weight: 600;
        border-radius: var(--radius-sm);
        cursor: pointer;
        border: 1px solid var(--border-primary);
        background: var(--bg-tertiary);
        color: var(--text-primary);
        &:hover { background: var(--bg-active); }
      }
    }
  `]
})
export class LayoutSelectorModalComponent {
  readonly workspace = inject(MultiChartWorkspaceService);
  readonly close = output<void>();

  readonly gridPresets: ILayoutOption[] = [
    { type: '1x1', title: 'Single', icon: '⬜', count: 1 },
    { type: '1x2', title: '2 Horizontal', icon: '◫', count: 2 },
    { type: '2x1', title: '2 Vertical', icon: '⬒', count: 2 },
    { type: '1+2', title: '1 Left, 2 Right', icon: '▥', count: 3 },
    { type: '2+1', title: '2 Left, 1 Right', icon: '▤', count: 3 },
    { type: '2x2', title: '4 Quad', icon: '⊞', count: 4 },
    { type: '3x2', title: '6 Grid', icon: '▦', count: 6 },
    { type: '4x2', title: '8 Grid', icon: '▩', count: 8 }
  ];

  selectGrid(type: LayoutGridType): void {
    this.workspace.setGridType(type);
  }

  toggleSync(key: keyof ISyncSettings): void {
    const cur = this.workspace.activeLayout().syncSettings[key];
    this.workspace.updateSyncSettings({ [key]: !cur });
  }

  saveNewWorkspace(): void {
    const name = prompt('Enter Workspace Name:', `Workspace ${this.workspace.layouts().length + 1}`);
    if (name && name.trim()) {
      this.workspace.saveCurrentWorkspace(name.trim());
    }
  }

  promptRename(id: string, oldName: string): void {
    const name = prompt('Rename Workspace:', oldName);
    if (name && name.trim()) {
      this.workspace.renameWorkspace(id, name.trim());
    }
  }

  closeModal(): void {
    this.close.emit();
  }
}
