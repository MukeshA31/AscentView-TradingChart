export interface ICandle {
  flow?: import('../engine/footprint').FlowBar;
  timestamp: number; // Unix epoch ms
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

export type ChartType = import('../../../core/state/workstation.state').ChartType;
export type ScaleMode = 'normal' | 'logarithmic' | 'percentage' | 'indexed';

export type CandlePresetId = 'classic' | 'bright' | 'colorblind' | 'custom';

export interface ChartThemeConfig {
  background: string;
  gridColor: string;
  crosshairColor: string;
  textColor: string;
  bullColor: string;
  bearColor: string;
  candleUpBorder: string;
  candleDownBorder: string;
  wickUp: string;
  wickDown: string;
  wickColor: string;
  volumeBullColor: string;
  volumeBearColor: string;
  lineColor: string;
  areaTopColor: string;
  areaBottomColor: string;
  isDark?: boolean;
}

export interface ChartSettings {
  flowStyle?: import('../engine/footprint').FlowStyle;
  chartType: ChartType;
  scaleMode: ScaleMode;
  showVolume: boolean;
  showGrid: boolean;
  autoScale: boolean;
  lockScale: boolean;
  invertScale?: boolean;
  hollowUpCandles?: boolean;
  candlePreset?: CandlePresetId;
  pricePrecision?: number;
  theme: ChartThemeConfig;
  barSpacing: number; // Pixels per bar
  minBarSpacing: number;
  maxBarSpacing: number;
  rightPriceScaleWidth: number;
  bottomTimeScaleHeight: number;
  volumeHeightPercent: number; // e.g. 0.18 (18% of bottom area)
}

export interface ChartInteractionConfig {
  horizontalPanSensitivity: number;
  verticalPanSensitivity: number;
  priceScaleDragSensitivity: number;
  timeScaleDragSensitivity: number;
  wheelZoomSensitivity: number;
  autoScaleTopMargin: number;
  autoScaleBottomMargin: number;
}

export const DEFAULT_CHART_INTERACTION: ChartInteractionConfig = {
  horizontalPanSensitivity: 0.75,
  verticalPanSensitivity: 1.0,
  priceScaleDragSensitivity: 0.0032,
  timeScaleDragSensitivity: 0.004,
  wheelZoomSensitivity: 0.08,
  autoScaleTopMargin: 0.08,
  autoScaleBottomMargin: 0.08,
};

export const LIGHT_CHART_THEME: ChartThemeConfig = {
  background: '#FFFDF9',
  gridColor: 'rgba(42, 46, 57, 0.14)',
  crosshairColor: 'rgba(43, 23, 3, 0.52)',
  textColor: '#2B1703',
  bullColor: '#00A878',
  bearColor: '#E5303F',
  candleUpBorder: '#007A57',
  candleDownBorder: '#B01E2B',
  wickUp: '#007A57',
  wickDown: '#B01E2B',
  wickColor: '#4A3118',
  volumeBullColor: 'rgba(0, 168, 120, 0.45)',
  volumeBearColor: 'rgba(229, 48, 63, 0.45)',
  lineColor: '#885216',
  areaTopColor: 'rgba(136, 82, 22, 0.24)',
  areaBottomColor: 'rgba(136, 82, 22, 0.02)',
  isDark: false,
};

export const DARK_CHART_THEME: ChartThemeConfig = {
  background: '#120E0A',
  gridColor: 'rgba(182, 169, 152, 0.14)',
  crosshairColor: 'rgba(209, 164, 80, 0.58)',
  textColor: '#C9BDAE',
  bullColor: '#1FD198',
  bearColor: '#FF5364',
  candleUpBorder: '#0FA374',
  candleDownBorder: '#C93242',
  wickUp: '#1FD198',
  wickDown: '#FF5364',
  wickColor: '#807666',
  volumeBullColor: 'rgba(31, 209, 152, 0.36)',
  volumeBearColor: 'rgba(255, 83, 100, 0.36)',
  lineColor: '#D1A450',
  areaTopColor: 'rgba(209, 164, 80, 0.32)',
  areaBottomColor: 'rgba(209, 164, 80, 0.02)',
  isDark: true,
};

export const DEFAULT_CHART_SETTINGS: ChartSettings = {
  chartType: 'candles',
  scaleMode: 'normal',
  showVolume: false,
  showGrid: true,
  autoScale: true,
  lockScale: false,
  theme: { ...LIGHT_CHART_THEME },
  barSpacing: 9,
  minBarSpacing: 3,
  maxBarSpacing: 40,
  rightPriceScaleWidth: 68,
  bottomTimeScaleHeight: 28,
  volumeHeightPercent: 0.20,
};

export interface ViewportTransform {
  scrollOffset: number; // Horizontal bar offset from latest bar
  minPrice: number;
  maxPrice: number;
  basePrice: number;    // Reference price for percentage scale
  width: number;        // Chart series canvas width (excluding price scale)
  height: number;       // Chart series canvas height (excluding time scale)
}
