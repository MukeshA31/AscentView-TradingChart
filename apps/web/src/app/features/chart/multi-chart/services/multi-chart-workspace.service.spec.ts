import { TestBed } from '@angular/core/testing';
import { MultiChartWorkspaceService } from './multi-chart-workspace.service';
import { MultiChartSyncBusService } from './multi-chart-sync-bus.service';
import { WorkstationStateService } from '../../../../core/state/workstation.state';
import { LayoutGridType } from '../models/multi-chart.models';

describe('MultiChartWorkspaceService', () => {
  let service: MultiChartWorkspaceService;
  let syncBus: MultiChartSyncBusService;
  let workstationState: WorkstationStateService;

  beforeEach(() => {
    localStorage.clear();
    TestBed.configureTestingModule({
      providers: [MultiChartWorkspaceService, MultiChartSyncBusService, WorkstationStateService]
    });
    service = TestBed.inject(MultiChartWorkspaceService);
    syncBus = TestBed.inject(MultiChartSyncBusService);
    workstationState = TestBed.inject(WorkstationStateService);
  });

  it('should initialize with default 1x1 layout', () => {
    const layout = service.activeLayout();
    expect(layout.gridType).toBe('1x1');
    expect(layout.panes.length).toBe(1);
    expect(service.activePanes().length).toBe(1);
  });

  it('should dynamically reconfigure panes for multi-chart grid types', () => {
    const testCases: { grid: LayoutGridType; expectedCount: number }[] = [
      { grid: '1x2', expectedCount: 2 },
      { grid: '2x1', expectedCount: 2 },
      { grid: '1+2', expectedCount: 3 },
      { grid: '2x2', expectedCount: 4 },
      { grid: '3x2', expectedCount: 6 },
      { grid: '4x2', expectedCount: 8 }
    ];

    for (const tc of testCases) {
      service.setGridType(tc.grid);
      expect(service.activeLayout().gridType).toBe(tc.grid);
      expect(service.activeLayout().panes.length).toBe(tc.expectedCount);
      expect(service.activePanes().length).toBe(tc.expectedCount);
    }
  });

  it('should maximize and restore a specific chart pane', () => {
    service.setGridType('2x2');
    expect(service.activePanes().length).toBe(4);

    const targetPane = service.activeLayout().panes[1];
    service.toggleMaximize(targetPane.id);
    expect(service.maximizedPaneId()).toBe(targetPane.id);
    expect(service.activePanes().length).toBe(1);
    expect(service.activePanes()[0].id).toBe(targetPane.id);

    // Toggle back to restore
    service.toggleMaximize(targetPane.id);
    expect(service.maximizedPaneId()).toBeNull();
    expect(service.activePanes().length).toBe(4);
  });

  it('should switch active pane and update workstation state', () => {
    service.setGridType('1x2');
    const pane1 = service.activeLayout().panes[0];
    const pane2 = service.activeLayout().panes[1];

    service.updatePaneConfig(pane2.id, { symbol: 'NSE:INFY', timeframe: '5m' });
    service.setActivePane(pane2.id);

    expect(service.activeLayout().activePaneId).toBe(pane2.id);
    expect(workstationState.activeSymbol()).toBe('NSE:INFY');
    expect(workstationState.activeTimeframe()).toBe('5m');
  });

  it('should synchronize symbols across panes when symbol sync is enabled', () => {
    service.setGridType('2x2');
    service.updateSyncSettings({ symbol: true });

    const pane0Id = service.activeLayout().panes[0].id;
    service.updatePaneConfig(pane0Id, { symbol: 'BINANCE:BTCUSDT' });

    const panes = service.activeLayout().panes;
    panes.forEach(p => {
      expect(p.symbol).toBe('BINANCE:BTCUSDT');
    });
  });

  it('should persist and reload saved workspace configurations', () => {
    service.setGridType('2x2');
    service.saveCurrentWorkspace('Quant Testing Desk');

    expect(service.layouts().length).toBe(1);
    expect(service.layouts()[0].name).toBe('Quant Testing Desk');

    // Duplicate workspace
    service.duplicateWorkspace(service.activeLayout().id);
    expect(service.layouts().length).toBe(2);
    expect(service.activeLayout().name).toContain('(Copy)');
  });

  it('defaults first-time pane to 1D and syncs workstation timeframe from persisted layout on reload', () => {
    expect(service.activePane().timeframe).toBe('D');
    expect(workstationState.activeTimeframe()).toBe('D');

    // Simulate user switching to 5m and refreshing the page
    service.updatePaneConfig(service.activePane().id, { timeframe: '5m', symbol: 'NSE:TCS' });
    localStorage.setItem('ascentview.timeframe', '15m'); // simulate stale mismatch

    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [MultiChartWorkspaceService, MultiChartSyncBusService, WorkstationStateService]
    });
    const reloadedWs = TestBed.inject(MultiChartWorkspaceService);
    const reloadedState = TestBed.inject(WorkstationStateService);

    expect(reloadedWs.activePane().timeframe).toBe('5m');
    expect(reloadedState.activeTimeframe()).toBe('5m');
    expect(reloadedState.activeSymbol()).toBe('NSE:TCS');
  });
});

describe('MultiChartSyncBusService', () => {
  let syncBus: MultiChartSyncBusService;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [MultiChartSyncBusService]
    });
    syncBus = TestBed.inject(MultiChartSyncBusService);
  });

  it('should broadcast crosshair events to subscribers', (done) => {
    syncBus.crosshairEvents$.subscribe(evt => {
      expect(evt.sourcePaneId).toBe('pane-0');
      expect(evt.time).toBe(1700000000);
      expect(evt.price).toBe(2950.5);
      done();
    });

    syncBus.broadcastCrosshair({
      sourcePaneId: 'pane-0',
      time: 1700000000,
      price: 2950.5
    });
  });

  it('should broadcast visible range events to subscribers', (done) => {
    syncBus.visibleRangeEvents$.subscribe(evt => {
      expect(evt.sourcePaneId).toBe('pane-1');
      expect(evt.fromTime).toBe(1690000000);
      expect(evt.toTime).toBe(1700000000);
      done();
    });

    syncBus.broadcastVisibleRange({
      sourcePaneId: 'pane-1',
      fromTime: 1690000000,
      toTime: 1700000000
    });
  });
});
