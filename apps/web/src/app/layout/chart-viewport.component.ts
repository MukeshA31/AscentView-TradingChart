import { Component, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { ChartContainerComponent } from '../features/chart/components/chart-container.component';
import { MultiChartWorkspaceService } from '../features/chart/multi-chart/services/multi-chart-workspace.service';

@Component({
  selector: 'app-chart-viewport',
  standalone: true,
  imports: [CommonModule, ChartContainerComponent],
  template: `
    <main class="viewport-container" [ngClass]="'grid-' + workspace.activeLayout().gridType">
      @for (pane of workspace.activePanes(); track pane.id; let idx = $index) {
        <div 
          class="chart-pane" 
          [class.active]="workspace.activeLayout().activePaneId === pane.id"
          [style.grid-area]="getGridArea(idx, workspace.activeLayout().gridType)">
          <app-chart-container
            [paneId]="pane.id"
            [symbolOverride]="pane.symbol"
            [timeframeOverride]="pane.timeframe"
            [isActivePane]="workspace.activeLayout().activePaneId === pane.id"
            [isMaximized]="workspace.maximizedPaneId() === pane.id"
            (paneActivated)="workspace.setActivePane($event)"
            (maximizeToggled)="workspace.toggleMaximize($event)">
          </app-chart-container>
        </div>
      }
    </main>
  `,
  styles: [`
    :host {
      flex: 1;
      min-width: 0;
      height: 100%;
      display: flex;
      overflow: hidden;
      position: relative;
    }
    .viewport-container {
      flex: 1;
      width: 100%;
      height: 100%;
      position: relative;
      background-color: var(--bg-primary);
      overflow: hidden;
      display: grid;
      gap: 2px;
    }

    .chart-pane {
      position: relative;
      width: 100%;
      height: 100%;
      min-width: 0;
      min-height: 0;
      overflow: hidden;
      display: flex;
    }

    /* Grid Layout Presets */
    .grid-1x1 {
      grid-template-columns: minmax(0, 1fr);
      grid-template-rows: minmax(0, 1fr);
    }
    .grid-1x2 {
      grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
      grid-template-rows: minmax(0, 1fr);
    }
    .grid-2x1 {
      grid-template-columns: minmax(0, 1fr);
      grid-template-rows: minmax(0, 1fr) minmax(0, 1fr);
    }
    .grid-2x2 {
      grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
      grid-template-rows: minmax(0, 1fr) minmax(0, 1fr);
    }
    .grid-1\\+2 {
      grid-template-columns: minmax(0, 1.2fr) minmax(0, 1fr);
      grid-template-rows: minmax(0, 1fr) minmax(0, 1fr);
    }
    .grid-2\\+1 {
      grid-template-columns: minmax(0, 1fr) minmax(0, 1.2fr);
      grid-template-rows: minmax(0, 1fr) minmax(0, 1fr);
    }
    .grid-3x1 {
      grid-template-columns: minmax(0, 1fr);
      grid-template-rows: minmax(0, 1fr) minmax(0, 1fr) minmax(0, 1fr);
    }
    .grid-1x3 {
      grid-template-columns: minmax(0, 1fr) minmax(0, 1fr) minmax(0, 1fr);
      grid-template-rows: minmax(0, 1fr);
    }
    .grid-3x2 {
      grid-template-columns: minmax(0, 1fr) minmax(0, 1fr) minmax(0, 1fr);
      grid-template-rows: minmax(0, 1fr) minmax(0, 1fr);
    }
    .grid-2x3 {
      grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
      grid-template-rows: minmax(0, 1fr) minmax(0, 1fr) minmax(0, 1fr);
    }
    .grid-4x2 {
      grid-template-columns: minmax(0, 1fr) minmax(0, 1fr) minmax(0, 1fr) minmax(0, 1fr);
      grid-template-rows: minmax(0, 1fr) minmax(0, 1fr);
    }
  `]
})
export class ChartViewportComponent {
  readonly workspace = inject(MultiChartWorkspaceService);

  getGridArea(idx: number, gridType: string): string {
    // If only 1 chart is visible (due to maximize or 1x1)
    if (this.workspace.maximizedPaneId()) {
      return '1 / 1 / -1 / -1';
    }

    switch (gridType) {
      case '1+2':
        if (idx === 0) return '1 / 1 / 3 / 2';
        if (idx === 1) return '1 / 2 / 2 / 3';
        if (idx === 2) return '2 / 2 / 3 / 3';
        break;
      case '2+1':
        if (idx === 0) return '1 / 1 / 2 / 2';
        if (idx === 1) return '2 / 1 / 3 / 2';
        if (idx === 2) return '1 / 2 / 3 / 3';
        break;
    }
    return 'auto';
  }
}
