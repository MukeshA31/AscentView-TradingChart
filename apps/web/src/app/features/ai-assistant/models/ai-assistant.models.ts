import { ICandle } from '../../chart/models/chart-models';
import { IIndicatorInstance } from '../../chart/indicators/models/indicator-models';
import { IDrawing } from '../../chart/drawing/models/drawing-models';

export type AIMessageRole = 'user' | 'assistant' | 'system';

export interface IAIChatMessage {
  id: string;
  role: AIMessageRole;
  content: string;
  timestamp: number;
  isStreaming?: boolean;
  suggestedActions?: string[];
  provenance?: {
    symbol: string;
    timeframe: string;
    indicatorsCount: number;
    lastPrice: number;
  };
}

export interface IChartAnalysisContext {
  symbol: string;
  timeframe: string;
  lastCandle: ICandle | null;
  candleCount: number;
  activeIndicators: {
    id: string;
    name: string;
    type: string;
    inputs: Record<string, any>;
    lastPlotValues?: Record<string, number | null>;
  }[];
  drawings: {
    type: string;
    pointCount: number;
  }[];
}

export interface IAIPresetQuery {
  id: string;
  label: string;
  prompt: string;
  icon: string;
}

export const AI_PRESET_QUERIES: IAIPresetQuery[] = [
  {
    id: 'chart_summary',
    label: 'Chart Summary',
    prompt: 'Summarize the current chart structure, identifying recent trend direction, price action, and volume activity.',
    icon: '📊'
  },
  {
    id: 'support_resistance',
    label: 'Support & Resistance',
    prompt: 'Estimate primary structural support and resistance levels based on recent swing highs, lows, and moving averages.',
    icon: '🎯'
  },
  {
    id: 'indicator_interpretation',
    label: 'Interpret Indicators',
    prompt: 'Analyze active indicators on the chart (e.g. moving averages, RSI, MACD, Bollinger Bands) and describe their alignment.',
    icon: '📈'
  },
  {
    id: 'volatility_analysis',
    label: 'Volatility State',
    prompt: 'Assess current market volatility (compression vs. expansion) and mention any significant candle ranges.',
    icon: '⚡'
  }
];
