import { ICandle } from '../../chart/models/chart-models';

export type PositionSide = 'long' | 'short';
export type SizingMode = 'fixed_qty' | 'pct_equity' | 'risk_based';
export type OrderType = 'market' | 'limit' | 'stop';

export interface IStrategyConfig {
  id: string;
  name: string;
  description: string;
  initialCapital: number;
  sizingMode: SizingMode;
  sizingValue: number; // e.g. 10 shares, or 100% of capital, or 1% risk
  slippagePct: number; // e.g. 0.05% slippage on entry & exit
  commissionPct: number; // e.g. 0.03% broker & exchange fees
  stopLossPct?: number; // e.g. 1.5%
  takeProfitPct?: number; // e.g. 3.0%
  trailingStopPct?: number; // e.g. 1.0%
  allowShort: boolean;
  parameters: Record<string, number | string | boolean>;
}

export interface ISimulatedOrder {
  id: string;
  timestamp: number;
  symbol: string;
  side: 'buy' | 'sell';
  type: OrderType;
  price: number;
  quantity: number;
  slippagePaid: number;
  commissionPaid: number;
  reason: string;
}

export interface ISimulatedTrade {
  id: string;
  symbol: string;
  side: PositionSide;
  entryTimestamp: number;
  entryPrice: number;
  exitTimestamp: number;
  exitPrice: number;
  quantity: number;
  grossProfit: number;
  netProfit: number;
  returnPct: number;
  commissionPaid: number;
  slippagePaid: number;
  barsHeld: number;
  exitReason: 'signal' | 'stop_loss' | 'take_profit' | 'trailing_stop' | 'end_of_data';
  maePct: number; // Maximum Adverse Excursion
  mfePct: number; // Maximum Favorable Excursion
}

export interface IEquityPoint {
  timestamp: number;
  equity: number;
  cash: number;
  drawdownPct: number;
  inTrade: boolean;
}

export interface IPerformanceMetrics {
  initialCapital: number;
  endingEquity: number;
  totalNetProfit: number;
  totalReturnPct: number;
  grossProfit: number;
  grossLoss: number;
  profitFactor: number;
  totalTrades: number;
  winningTrades: number;
  losingTrades: number;
  winRatePct: number;
  maxDrawdownPct: number;
  maxDrawdownAmount: number;
  averageTradeReturnPct: number;
  averageWinningTrade: number;
  averageLosingTrade: number;
  riskRewardRatio: number;
  sharpeRatio: number;
  exposureTimePct: number;
  buyAndHoldReturnPct: number;
}

export interface IBacktestResult {
  strategyConfig: IStrategyConfig;
  symbol: string;
  timeframe: string;
  candlesEvaluated: number;
  startTime: number;
  endTime: number;
  metrics: IPerformanceMetrics;
  trades: ISimulatedTrade[];
  equityCurve: IEquityPoint[];
  executionTimeMs: number;
}

export interface IStrategyScript {
  id: string;
  name: string;
  description: string;
  defaultConfig: IStrategyConfig;
  /**
   * Evaluates bar index `i` against historical candle series without look-ahead bias.
   * Returns 'buy' | 'sell' | 'exit' | null.
   */
  evaluateBar: (
    i: number,
    candles: ICandle[],
    position: { side: PositionSide; entryPrice: number; entryIndex: number; qty: number } | null,
    params: Record<string, any>
  ) => 'buy' | 'sell' | 'exit' | null;
}
