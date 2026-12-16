import { Timeframe, ChartType } from '../../../../core/state/workstation.state';
import { ChartSettings, DEFAULT_CHART_SETTINGS } from '../../models/chart-models';
import { IDrawing } from '../../drawing/models/drawing-models';
import { IIndicatorInstance } from '../../indicators/models/indicator-models';

export type LayoutGridType = 
  | '1x1'      // Single
  | '1x2'      // 2 horizontal side-by-side
  | '2x1'      // 2 vertical top-and-bottom
  | '2x2'      // 4 grid quad
  | '1+2'      // 3 charts: 1 large left, 2 stacked right
  | '2+1'      // 3 charts: 2 stacked left, 1 large right
  | '3x1'      // 3 vertical rows
  | '1x3'      // 3 horizontal columns
  | '3x2'      // 6 charts (3 cols x 2 rows)
  | '2x3'      // 6 charts (2 cols x 3 rows)
  | '4x2';     // 8 charts (4 cols x 2 rows)

export interface ISyncSettings {
  symbol: boolean;
  timeframe: boolean;
  crosshair: boolean;
  timeRange: boolean;
  drawings: boolean;
}

export const DEFAULT_SYNC_SETTINGS: ISyncSettings = {
  symbol: false,
  timeframe: false,
  crosshair: true,
  timeRange: true,
  drawings: false
};

export interface IChartPaneConfig {
  id: string; // Unique chart pane ID (e.g. 'chart-pane-0')
  symbol: string;
  timeframe: Timeframe;
  chartType: ChartType;
  settings: ChartSettings;
  activeIndicators: IIndicatorInstance[];
  drawings: IDrawing[];
  isMaximized?: boolean;
}

export interface IWorkspaceLayout {
  id: string;
  name: string;
  version: number; // schema version e.g. 1
  createdAt: number;
  updatedAt: number;
  gridType: LayoutGridType;
  syncSettings: ISyncSettings;
  activePaneId: string;
  panes: IChartPaneConfig[];
}

export interface ICrosshairSyncEvent {
  sourcePaneId: string;
  time: number | null;
  price: number | null;
  originatingSymbol?: string;
}

export interface IVisibleRangeSyncEvent {
  sourcePaneId: string;
  fromTime: number;
  toTime: number;
}
