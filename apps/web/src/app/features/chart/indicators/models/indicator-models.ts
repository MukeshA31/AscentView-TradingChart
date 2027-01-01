import { ICandle } from '../../models/chart-models';

export type IndicatorCategory = 'trend' | 'momentum' | 'volatility' | 'volume' | 'other' | 'custom';
export type IndicatorType =
  // Trend
  | 'sma' | 'ema' | 'wma' | 'vwma' | 'supertrend' | 'ichimoku' | 'parabolic_sar'
  // Momentum
  | 'rsi' | 'macd' | 'stochastic' | 'cci' | 'momentum' | 'roc'
  // Volatility
  | 'bollinger' | 'atr' | 'keltner' | 'donchian'
  // Volume
  | 'volume_delta' | 'cvd' | 'delta_percent' | 'footprint_poc' | 'executed_buy' | 'executed_sell'
  | 'volume' | 'vwap' | 'obv' | 'mfi' | 'volume_osc' | 'ad_line' | 'volume_profile_kv4' | 'av_sofp_v11'
  // Other / Advanced Market Tools
  | 'anchored_vwap' | 'pivot_points'
  // User-created custom formula indicator
  | 'custom';

export interface IndicatorInputDefinition {
  id: string;
  label: string;
  type: 'number' | 'select' | 'source' | 'bool' | 'color' | 'string';
  default: any;
  options?: { label: string; value: any }[];
  min?: number;
  max?: number;
  step?: number;
  group?: string;
  tooltip?: string;
}

export interface IndicatorStyleDefinition {
  id: string;
  label: string;
  defaultColor: string;
  defaultWidth: number;
  lineStyle?: 'solid' | 'dashed' | 'dotted';
  lineDash?: number[];
  plotType?: 'line' | 'histogram' | 'band' | 'circles';
}

export interface IndicatorMetadata {
  type: IndicatorType;
  name: string;
  shortName: string;
  description?: string;
  category: IndicatorCategory;
  isOverlay: boolean;
  inputs: IndicatorInputDefinition[];
  styles: IndicatorStyleDefinition[];
  defaultInputs: Record<string, any>;
  referenceLevels?: number[];
}

export interface IndicatorPlotOutput {
  id: string;
  values: (number | null)[];
  color?: string;
  lineWidth?: number;
  plotType?: 'line' | 'histogram' | 'band';
}

export interface IndicatorCalculationResult {
  plots: Record<string, (number | null)[]>;
  bands?: {
    upperId: string;
    lowerId: string;
    fillColor: string;
  }[];
  minVal?: number;
  maxVal?: number;
  referenceLevels?: number[];
}

export interface IIndicatorStyleConfig {
  color: string;
  lineWidth: number;
  lineStyle?: 'solid' | 'dashed' | 'dotted';
  plotType?: 'line' | 'histogram' | 'band' | 'circles';
  visible?: boolean;
}

export interface IIndicatorInstance {
  id: string;
  paneId?: string;
  type: IndicatorType;
  name: string;
  visible: boolean;
  isOverlay: boolean;
  inputs: Record<string, any>;
  styles: Record<string, IIndicatorStyleConfig>;
  referenceLevels?: number[];
  visibleTimeframes?: string[];
  customFormulaId?: string;
  customDefinition?: ICustomIndicatorDefinition;
  cachedResult?: IndicatorCalculationResult;
  updatedAt: number;
}

export interface ICustomIndicatorInput {
  id: string;
  label: string;
  type?: 'number' | 'bool' | 'select' | 'color' | 'string';
  defaultValue: any;
  options?: { label: string; value: any }[];
  min?: number;
  max?: number;
  step?: number;
  group?: string;
  tooltip?: string;
}

export interface ICustomIndicatorPlot {
  id: string;
  label: string;
  formula: string;
  color: string;
  lineWidth: number;
  plotType: 'line' | 'histogram';
}

export interface ICustomIndicatorDefinition {
  id: string;
  version: number;
  userId?: string;
  name: string;
  shortName: string;
  description: string;
  category: IndicatorCategory;
  isOverlay: boolean;
  inputs: ICustomIndicatorInput[];
  plots: ICustomIndicatorPlot[];
  referenceLevels: number[];
  engineType?: 'formula' | 'luxalgo-smc';
  pineScript?: string;
  createdAt: number;
  updatedAt: number;
}

export interface IIndicatorTemplate {
  id: string;
  name: string;
  type: IndicatorType;
  inputs: Record<string, any>;
  styles: Record<string, IIndicatorStyleConfig>;
  referenceLevels?: number[];
  createdAt: number;
}
