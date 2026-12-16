import { Injectable, signal, computed, inject } from '@angular/core';
import { 
  IWorkspaceLayout, 
  IChartPaneConfig, 
  LayoutGridType, 
  ISyncSettings, 
  DEFAULT_SYNC_SETTINGS 
} from '../models/multi-chart.models';
import { DEFAULT_CHART_SETTINGS } from '../../models/chart-models';
import { WorkstationStateService, Timeframe, ChartType } from '../../../../core/state/workstation.state';
import { MultiChartSyncBusService } from './multi-chart-sync-bus.service';

const STORAGE_KEY = 'ascentview_workspaces_v1';
const ACTIVE_WORKSPACE_KEY = 'ascentview_active_workspace_id_v1';

const DEFAULT_SYMBOLS = [
  'NSE:RELIANCE',
  'NSE:TCS',
  'NSE:INFY',
  'NSE:NIFTY',
  'NSE:BANKNIFTY',
  'NASDAQ:AAPL',
  'BINANCE:BTCUSDT',
  'NSE:HDFCBANK'
];

@Injectable({
  providedIn: 'root'
})
export class MultiChartWorkspaceService {
  private readonly workstationState = inject(WorkstationStateService);
  private readonly syncBus = inject(MultiChartSyncBusService);

  readonly layouts = signal<IWorkspaceLayout[]>([]);
  readonly activeLayout = signal<IWorkspaceLayout>(this.createDefaultLayout('1x1'));
  readonly maximizedPaneId = signal<string | null>(null);

  // Computed helper for visible panes (respects maximize)
  readonly activePanes = computed(() => {
    const layout = this.activeLayout();
    const maxId = this.maximizedPaneId();
    if (maxId) {
      return layout.panes.filter(p => p.id === maxId);
    }
    return layout.panes;
  });

  readonly activePane = computed(() => {
    const layout = this.activeLayout();
    const activeId = layout.activePaneId;
    return layout.panes.find(p => p.id === activeId) || layout.panes[0];
  });

  constructor() {
    this.loadFromStorage();
  }

  createDefaultPane(id: string, index: number, symbol?: string, tf?: Timeframe): IChartPaneConfig {
    return {
      id,
      symbol: symbol || DEFAULT_SYMBOLS[index % DEFAULT_SYMBOLS.length],
      timeframe: tf || 'D',
      chartType: 'candles',
      settings: { ...DEFAULT_CHART_SETTINGS },
      activeIndicators: [],
      drawings: []
    };
  }

  createDefaultLayout(gridType: LayoutGridType = '1x1', name = 'Default Layout'): IWorkspaceLayout {
    const count = this.getPaneCountForGrid(gridType);
    const panes: IChartPaneConfig[] = [];
    for (let i = 0; i < count; i++) {
      panes.push(this.createDefaultPane(`pane-${i}`, i));
    }

    return {
      id: 'ws-' + Math.random().toString(36).substring(2, 9),
      name,
      version: 1,
      createdAt: Date.now(),
      updatedAt: Date.now(),
      gridType,
      syncSettings: { ...DEFAULT_SYNC_SETTINGS },
      activePaneId: panes[0].id,
      panes
    };
  }

  getPaneCountForGrid(gridType: LayoutGridType): number {
    switch (gridType) {
      case '1x1': return 1;
      case '1x2':
      case '2x1': return 2;
      case '1+2':
      case '2+1':
      case '3x1':
      case '1x3': return 3;
      case '2x2': return 4;
      case '3x2':
      case '2x3': return 6;
      case '4x2': return 8;
      default: return 1;
    }
  }

  setGridType(gridType: LayoutGridType): void {
    const current = this.activeLayout();
    const targetCount = this.getPaneCountForGrid(gridType);
    let panes = [...current.panes];

    if (panes.length < targetCount) {
      // Add missing panes
      for (let i = panes.length; i < targetCount; i++) {
        panes.push(this.createDefaultPane(`pane-${Date.now()}-${i}`, i));
      }
    } else if (panes.length > targetCount) {
      // Trim excess panes
      panes = panes.slice(0, targetCount);
    }

    // Ensure activePaneId is valid
    let activeId = current.activePaneId;
    if (!panes.some(p => p.id === activeId)) {
      activeId = panes[0].id;
    }

    // Clear maximized if not in set
    if (this.maximizedPaneId() && !panes.some(p => p.id === this.maximizedPaneId())) {
      this.maximizedPaneId.set(null);
    }

    const updated: IWorkspaceLayout = {
      ...current,
      gridType,
      panes,
      activePaneId: activeId,
      updatedAt: Date.now()
    };

    this.activeLayout.set(updated);
    this.saveToStorage();
  }

  private syncWorkstationToActivePane(layout: IWorkspaceLayout): void {
    const active = layout.panes.find(p => p.id === layout.activePaneId) || layout.panes[0];
    if (!active) return;
    this.workstationState.setSymbol(active.symbol);
    this.workstationState.setTimeframe(active.timeframe);
    this.workstationState.setChartType(active.chartType);
  }

  setActivePane(paneId: string): void {
    const current = this.activeLayout();
    if (current.activePaneId === paneId) return;

    const targetPane = current.panes.find(p => p.id === paneId);
    if (!targetPane) return;

    const updated = { ...current, activePaneId: paneId };
    this.activeLayout.set(updated);
    this.syncWorkstationToActivePane(updated);
  }

  toggleMaximize(paneId: string): void {
    if (this.maximizedPaneId() === paneId) {
      this.maximizedPaneId.set(null);
    } else {
      this.maximizedPaneId.set(paneId);
    }
  }

  updatePaneConfig(paneId: string, partial: Partial<IChartPaneConfig>): void {
    const current = this.activeLayout();
    const updatedPanes = current.panes.map(pane => {
      if (pane.id === paneId) {
        return { ...pane, ...partial };
      }
      return pane;
    });

    const updatedLayout: IWorkspaceLayout = {
      ...current,
      panes: updatedPanes,
      updatedAt: Date.now()
    };
    this.activeLayout.set(updatedLayout);
    this.layouts.update(ls => ls.map(l => (l.id === updatedLayout.id ? updatedLayout : l)));

    // If symbol or timeframe updated, check sync broadcast
    if (partial.symbol && current.syncSettings.symbol) {
      this.syncBus.broadcastSymbol({ sourcePaneId: paneId, symbol: partial.symbol });
      this.syncAllPanesSymbol(paneId, partial.symbol);
    }
    if (partial.timeframe && current.syncSettings.timeframe) {
      this.syncBus.broadcastTimeframe({ sourcePaneId: paneId, timeframe: partial.timeframe });
      this.syncAllPanesTimeframe(paneId, partial.timeframe);
    }

    this.saveToStorage();
  }

  syncAllPanesSymbol(sourcePaneId: string, symbol: string): void {
    this.activeLayout.update(l => ({
      ...l,
      panes: l.panes.map(p => p.id !== sourcePaneId ? { ...p, symbol } : p),
      updatedAt: Date.now()
    }));
    this.saveToStorage();
  }

  syncAllPanesTimeframe(sourcePaneId: string, timeframe: Timeframe): void {
    this.activeLayout.update(l => ({
      ...l,
      panes: l.panes.map(p => p.id !== sourcePaneId ? { ...p, timeframe } : p),
      updatedAt: Date.now()
    }));
    this.saveToStorage();
  }

  updateSyncSettings(sync: Partial<ISyncSettings>): void {
    this.activeLayout.update(l => ({
      ...l,
      syncSettings: { ...l.syncSettings, ...sync },
      updatedAt: Date.now()
    }));
    this.saveToStorage();
  }

  saveCurrentWorkspace(name?: string): void {
    const current = this.activeLayout();
    const updated: IWorkspaceLayout = {
      ...current,
      name: name || current.name,
      updatedAt: Date.now()
    };

    const existing = this.layouts();
    const idx = existing.findIndex(l => l.id === updated.id);
    let newLayouts: IWorkspaceLayout[];
    if (idx >= 0) {
      newLayouts = [...existing];
      newLayouts[idx] = updated;
    } else {
      newLayouts = [...existing, updated];
    }

    this.layouts.set(newLayouts);
    this.activeLayout.set(updated);
    this.saveToStorage();
  }

  loadWorkspace(layoutId: string): void {
    const target = this.layouts().find(l => l.id === layoutId);
    if (!target) return;
    this.maximizedPaneId.set(null);
    this.activeLayout.set(target);
    this.syncWorkstationToActivePane(target);
    localStorage.setItem(ACTIVE_WORKSPACE_KEY, target.id);
  }

  duplicateWorkspace(layoutId: string): void {
    const target = this.layouts().find(l => l.id === layoutId);
    if (!target) return;

    const dup: IWorkspaceLayout = {
      ...JSON.parse(JSON.stringify(target)),
      id: 'ws-' + Math.random().toString(36).substring(2, 9),
      name: `${target.name} (Copy)`,
      createdAt: Date.now(),
      updatedAt: Date.now()
    };

    this.layouts.update(ls => [...ls, dup]);
    this.loadWorkspace(dup.id);
    this.saveToStorage();
  }

  deleteWorkspace(layoutId: string): void {
    const filtered = this.layouts().filter(l => l.id !== layoutId);
    this.layouts.set(filtered);
    if (this.activeLayout().id === layoutId) {
      if (filtered.length > 0) {
        this.loadWorkspace(filtered[0].id);
      } else {
        const fresh = this.createDefaultLayout('1x1');
        this.activeLayout.set(fresh);
        this.layouts.set([fresh]);
      }
    }
    this.saveToStorage();
  }

  renameWorkspace(layoutId: string, newName: string): void {
    this.layouts.update(ls => ls.map(l => l.id === layoutId ? { ...l, name: newName, updatedAt: Date.now() } : l));
    if (this.activeLayout().id === layoutId) {
      this.activeLayout.update(l => ({ ...l, name: newName, updatedAt: Date.now() }));
    }
    this.saveToStorage();
  }

  private saveToStorage(): void {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(this.layouts()));
      localStorage.setItem(ACTIVE_WORKSPACE_KEY, this.activeLayout().id);
    } catch (e) {
      console.warn('Could not persist workspaces to localStorage', e);
    }
  }

  private loadFromStorage(): void {
    try {
      const data = localStorage.getItem(STORAGE_KEY);
      const activeId = localStorage.getItem(ACTIVE_WORKSPACE_KEY);

      if (data) {
        const parsed: IWorkspaceLayout[] = JSON.parse(data);
        if (Array.isArray(parsed) && parsed.length > 0) {
          this.layouts.set(parsed);
          const current = parsed.find(l => l.id === activeId) || parsed[0];
          this.activeLayout.set(current);
          this.syncWorkstationToActivePane(current);
          return;
        }
      }
    } catch (e) {
      console.warn('Error reading workspaces from localStorage', e);
    }

    // Default bootstrap
    const defaultWs = this.createDefaultLayout('1x1');
    this.layouts.set([defaultWs]);
    this.activeLayout.set(defaultWs);
    this.syncWorkstationToActivePane(defaultWs);
  }
}
