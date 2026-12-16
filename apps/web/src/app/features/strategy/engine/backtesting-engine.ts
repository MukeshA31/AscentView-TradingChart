import { ICandle } from '../../chart/models/chart-models';
import {
  IStrategyConfig,
  IStrategyScript,
  IBacktestResult,
  ISimulatedTrade,
  IEquityPoint,
  IPerformanceMetrics,
  PositionSide
} from '../models/strategy.models';

export class BacktestingEngine {
  /**
   * Executes a strategy across historical candles deterministically and strictly without lookahead bias.
   */
  public static runBacktest(
    strategy: IStrategyScript,
    config: IStrategyConfig,
    candles: ICandle[],
    symbol: string,
    timeframe: string
  ): IBacktestResult {
    const startTime = performance.now();
    const minBars = 30; // warm-up period for moving averages and indicators

    if (!candles || candles.length < minBars) {
      return this.createEmptyResult(config, symbol, timeframe, candles?.length || 0);
    }

    let cash = config.initialCapital;
    let peakEquity = config.initialCapital;
    let maxDrawdownPct = 0;
    let maxDrawdownAmount = 0;

    let activePosition: {
      id: string;
      side: PositionSide;
      entryPrice: number;
      entryIndex: number;
      entryTime: number;
      quantity: number;
      peakPrice: number;
      troughPrice: number;
      entrySlippage: number;
      entryCommission: number;
    } | null = null;

    const trades: ISimulatedTrade[] = [];
    const equityCurve: IEquityPoint[] = [];

    // Historical Bar Iteration Loop (strictly 0 .. i, no future access)
    for (let i = 0; i < candles.length; i++) {
      const bar = candles[i];

      // 1. Mark to Market & Intra-bar Exits (Stop Loss / Take Profit / Trailing Stop)
      if (activePosition) {
        activePosition.peakPrice = Math.max(activePosition.peakPrice, bar.high);
        activePosition.troughPrice = Math.min(activePosition.troughPrice, bar.low);

        let exitPrice: number | null = null;
        let exitReason: 'stop_loss' | 'take_profit' | 'trailing_stop' | 'signal' | null = null;

        if (activePosition.side === 'long') {
          // Check Stop Loss
          if (config.stopLossPct && config.stopLossPct > 0) {
            const stopPrice = activePosition.entryPrice * (1 - config.stopLossPct / 100);
            if (bar.low <= stopPrice) {
              exitPrice = stopPrice;
              exitReason = 'stop_loss';
            }
          }
          // Check Take Profit
          if (!exitPrice && config.takeProfitPct && config.takeProfitPct > 0) {
            const targetPrice = activePosition.entryPrice * (1 + config.takeProfitPct / 100);
            if (bar.high >= targetPrice) {
              exitPrice = targetPrice;
              exitReason = 'take_profit';
            }
          }
          // Check Trailing Stop
          if (!exitPrice && config.trailingStopPct && config.trailingStopPct > 0) {
            const trailingFloor = activePosition.peakPrice * (1 - config.trailingStopPct / 100);
            if (bar.low <= trailingFloor && trailingFloor > activePosition.entryPrice) {
              exitPrice = trailingFloor;
              exitReason = 'trailing_stop';
            }
          }
        } else {
          // Short Side Stop Loss & Take Profit
          if (config.stopLossPct && config.stopLossPct > 0) {
            const stopPrice = activePosition.entryPrice * (1 + config.stopLossPct / 100);
            if (bar.high >= stopPrice) {
              exitPrice = stopPrice;
              exitReason = 'stop_loss';
            }
          }
          if (!exitPrice && config.takeProfitPct && config.takeProfitPct > 0) {
            const targetPrice = activePosition.entryPrice * (1 - config.takeProfitPct / 100);
            if (bar.low <= targetPrice) {
              exitPrice = targetPrice;
              exitReason = 'take_profit';
            }
          }
        }

        // Execute Intra-bar bracket exit if triggered
        if (exitPrice !== null && exitReason !== null) {
          const executedTrade = this.closePosition(
            activePosition,
            exitPrice,
            bar.timestamp,
            i,
            exitReason,
            config
          );
          cash += (activePosition.side === 'long')
            ? (activePosition.quantity * exitPrice) - executedTrade.commissionPaid - executedTrade.slippagePaid
            : (activePosition.entryPrice * activePosition.quantity) + executedTrade.grossProfit - executedTrade.commissionPaid - executedTrade.slippagePaid;

          trades.push(executedTrade);
          activePosition = null;
        }
      }

      // 2. Evaluate Strategy Signal on Completed Bar (Warm-up period enforced)
      if (i >= minBars - 1) {
        const signal = strategy.evaluateBar(
          i,
          candles,
          activePosition ? {
            side: activePosition.side,
            entryPrice: activePosition.entryPrice,
            entryIndex: activePosition.entryIndex,
            qty: activePosition.quantity
          } : null,
          config.parameters
        );

        // Process Signal
        if (signal === 'exit' && activePosition) {
          const executedTrade = this.closePosition(
            activePosition,
            bar.close,
            bar.timestamp,
            i,
            'signal',
            config
          );
          cash += (activePosition.side === 'long')
            ? (activePosition.quantity * bar.close) - executedTrade.commissionPaid - executedTrade.slippagePaid
            : (activePosition.entryPrice * activePosition.quantity) + executedTrade.grossProfit - executedTrade.commissionPaid - executedTrade.slippagePaid;

          trades.push(executedTrade);
          activePosition = null;
        } else if (signal === 'buy' && !activePosition) {
          // Enter Long Position
          const entryPrice = bar.close * (1 + config.slippagePct / 100);
          const quantity = this.calculateQuantity(config, cash, entryPrice);
          const tradeValue = quantity * entryPrice;
          const commission = tradeValue * (config.commissionPct / 100);
          const slippagePaid = quantity * (entryPrice - bar.close);

          if (quantity > 0 && cash >= (tradeValue + commission)) {
            cash -= (tradeValue + commission);
            activePosition = {
              id: 'pos_' + i,
              side: 'long',
              entryPrice,
              entryIndex: i,
              entryTime: bar.timestamp,
              quantity,
              peakPrice: bar.high,
              troughPrice: bar.low,
              entrySlippage: slippagePaid,
              entryCommission: commission
            };
          }
        } else if (signal === 'sell' && !activePosition && config.allowShort) {
          // Enter Short Position
          const entryPrice = bar.close * (1 - config.slippagePct / 100);
          const quantity = this.calculateQuantity(config, cash, entryPrice);
          const tradeValue = quantity * entryPrice;
          const commission = tradeValue * (config.commissionPct / 100);
          const slippagePaid = quantity * (bar.close - entryPrice);

          if (quantity > 0 && cash >= commission) {
            cash -= commission;
            activePosition = {
              id: 'pos_short_' + i,
              side: 'short',
              entryPrice,
              entryIndex: i,
              entryTime: bar.timestamp,
              quantity,
              peakPrice: bar.high,
              troughPrice: bar.low,
              entrySlippage: slippagePaid,
              entryCommission: commission
            };
          }
        }
      }

      // 3. Mark to Market Equity Snapshot
      let positionValue = 0;
      if (activePosition) {
        if (activePosition.side === 'long') {
          positionValue = activePosition.quantity * bar.close;
        } else {
          // Short unrealized PnL: entry - current
          const unrealized = (activePosition.entryPrice - bar.close) * activePosition.quantity;
          positionValue = (activePosition.entryPrice * activePosition.quantity) + unrealized;
        }
      }

      const totalEquity = cash + positionValue;
      peakEquity = Math.max(peakEquity, totalEquity);
      const curDrawdownAmount = peakEquity - totalEquity;
      const curDrawdownPct = peakEquity > 0 ? (curDrawdownAmount / peakEquity) * 100 : 0;

      maxDrawdownPct = Math.max(maxDrawdownPct, curDrawdownPct);
      maxDrawdownAmount = Math.max(maxDrawdownAmount, curDrawdownAmount);

      equityCurve.push({
        timestamp: bar.timestamp,
        equity: Math.round(totalEquity * 100) / 100,
        cash: Math.round(cash * 100) / 100,
        drawdownPct: Math.round(curDrawdownPct * 100) / 100,
        inTrade: !!activePosition
      });
    }

    // Close any position remaining open at final bar (end of data)
    if (activePosition) {
      const finalBar = candles[candles.length - 1];
      const executedTrade = this.closePosition(
        activePosition,
        finalBar.close,
        finalBar.timestamp,
        candles.length - 1,
        'end_of_data',
        config
      );
      trades.push(executedTrade);
    }

    const executionTimeMs = performance.now() - startTime;
    const metrics = this.calculateMetrics(config.initialCapital, equityCurve, trades, candles);

    return {
      strategyConfig: config,
      symbol,
      timeframe,
      candlesEvaluated: candles.length,
      startTime: candles[0].timestamp,
      endTime: candles[candles.length - 1].timestamp,
      metrics,
      trades,
      equityCurve,
      executionTimeMs: Math.round(executionTimeMs * 10) / 10
    };
  }

  private static closePosition(
    pos: {
      id: string;
      side: PositionSide;
      entryPrice: number;
      entryIndex: number;
      entryTime: number;
      quantity: number;
      peakPrice: number;
      troughPrice: number;
      entrySlippage: number;
      entryCommission: number;
    },
    rawExitPrice: number,
    exitTime: number,
    exitIndex: number,
    reason: 'signal' | 'stop_loss' | 'take_profit' | 'trailing_stop' | 'end_of_data',
    config: IStrategyConfig
  ): ISimulatedTrade {
    const exitPrice = pos.side === 'long'
      ? rawExitPrice * (1 - config.slippagePct / 100)
      : rawExitPrice * (1 + config.slippagePct / 100);

    const tradeValue = pos.quantity * exitPrice;
    const exitCommission = tradeValue * (config.commissionPct / 100);
    const exitSlippage = Math.abs(pos.quantity * (rawExitPrice - exitPrice));

    const totalCommission = pos.entryCommission + exitCommission;
    const totalSlippage = pos.entrySlippage + exitSlippage;

    let grossProfit = 0;
    if (pos.side === 'long') {
      grossProfit = (exitPrice - pos.entryPrice) * pos.quantity;
    } else {
      grossProfit = (pos.entryPrice - exitPrice) * pos.quantity;
    }

    const netProfit = grossProfit - totalCommission - totalSlippage;
    const returnPct = ((pos.side === 'long' ? exitPrice / pos.entryPrice : pos.entryPrice / exitPrice) - 1) * 100;

    // MAE and MFE percentages
    const maePct = pos.side === 'long'
      ? ((pos.troughPrice - pos.entryPrice) / pos.entryPrice) * 100
      : ((pos.entryPrice - pos.peakPrice) / pos.entryPrice) * 100;

    const mfePct = pos.side === 'long'
      ? ((pos.peakPrice - pos.entryPrice) / pos.entryPrice) * 100
      : ((pos.entryPrice - pos.troughPrice) / pos.entryPrice) * 100;

    return {
      id: pos.id,
      symbol: config.name,
      side: pos.side,
      entryTimestamp: pos.entryTime,
      entryPrice: Math.round(pos.entryPrice * 100) / 100,
      exitTimestamp: exitTime,
      exitPrice: Math.round(exitPrice * 100) / 100,
      quantity: pos.quantity,
      grossProfit: Math.round(grossProfit * 100) / 100,
      netProfit: Math.round(netProfit * 100) / 100,
      returnPct: Math.round(returnPct * 100) / 100,
      commissionPaid: Math.round(totalCommission * 100) / 100,
      slippagePaid: Math.round(totalSlippage * 100) / 100,
      barsHeld: Math.max(1, exitIndex - pos.entryIndex),
      exitReason: reason,
      maePct: Math.round(maePct * 100) / 100,
      mfePct: Math.round(mfePct * 100) / 100
    };
  }

  private static calculateQuantity(config: IStrategyConfig, cash: number, entryPrice: number): number {
    if (entryPrice <= 0 || cash <= 0) return 0;

    if (config.sizingMode === 'fixed_qty') {
      return Math.floor(Math.min(config.sizingValue, cash / entryPrice));
    } else if (config.sizingMode === 'pct_equity') {
      const allocateCapital = cash * (Math.min(100, config.sizingValue) / 100);
      return Math.floor(allocateCapital / entryPrice);
    } else {
      // Risk-based sizing: risk X% of capital based on stop loss distance
      const stopDistance = config.stopLossPct ? (config.stopLossPct / 100) * entryPrice : entryPrice * 0.02;
      const riskCapital = cash * (Math.min(10, config.sizingValue) / 100);
      const calculatedQty = Math.floor(riskCapital / stopDistance);
      return Math.min(calculatedQty, Math.floor(cash / entryPrice));
    }
  }

  private static calculateMetrics(
    initialCapital: number,
    equityCurve: IEquityPoint[],
    trades: ISimulatedTrade[],
    candles: ICandle[]
  ): IPerformanceMetrics {
    const endingEquity = equityCurve.length > 0 ? equityCurve[equityCurve.length - 1].equity : initialCapital;
    const totalNetProfit = endingEquity - initialCapital;
    const totalReturnPct = initialCapital > 0 ? (totalNetProfit / initialCapital) * 100 : 0;

    let grossProfit = 0;
    let grossLoss = 0;
    let winningTrades = 0;
    let losingTrades = 0;

    for (const t of trades) {
      if (t.netProfit > 0) {
        grossProfit += t.netProfit;
        winningTrades++;
      } else {
        grossLoss += Math.abs(t.netProfit);
        losingTrades++;
      }
    }

    const totalTrades = trades.length;
    const winRatePct = totalTrades > 0 ? (winningTrades / totalTrades) * 100 : 0;
    const profitFactor = grossLoss > 0 ? grossProfit / grossLoss : (grossProfit > 0 ? 999.0 : 0);

    let maxDrawdownPct = 0;
    let maxDrawdownAmount = 0;
    let barsInTrade = 0;

    for (const pt of equityCurve) {
      maxDrawdownPct = Math.max(maxDrawdownPct, pt.drawdownPct);
      if (pt.inTrade) barsInTrade++;
    }

    const averageTradeReturnPct = totalTrades > 0
      ? trades.reduce((acc, t) => acc + t.returnPct, 0) / totalTrades
      : 0;

    const averageWinningTrade = winningTrades > 0 ? grossProfit / winningTrades : 0;
    const averageLosingTrade = losingTrades > 0 ? grossLoss / losingTrades : 0;
    const riskRewardRatio = averageLosingTrade > 0 ? averageWinningTrade / averageLosingTrade : 0;

    // Sharpe Ratio approximation on per-trade returns
    let sharpeRatio = 0;
    if (totalTrades >= 3) {
      const returns = trades.map(t => t.returnPct);
      const mean = returns.reduce((a, b) => a + b, 0) / returns.length;
      const variance = returns.reduce((a, b) => a + Math.pow(b - mean, 2), 0) / returns.length;
      const stdDev = Math.sqrt(variance);
      if (stdDev > 0) {
        sharpeRatio = (mean / stdDev) * Math.sqrt(Math.min(252, totalTrades));
      }
    }

    const exposureTimePct = equityCurve.length > 0 ? (barsInTrade / equityCurve.length) * 100 : 0;

    // Buy and Hold benchmark
    const firstBar = candles[0];
    const lastBar = candles[candles.length - 1];
    const buyAndHoldReturnPct = (firstBar && lastBar && firstBar.close > 0)
      ? ((lastBar.close - firstBar.close) / firstBar.close) * 100
      : 0;

    return {
      initialCapital,
      endingEquity: Math.round(endingEquity * 100) / 100,
      totalNetProfit: Math.round(totalNetProfit * 100) / 100,
      totalReturnPct: Math.round(totalReturnPct * 100) / 100,
      grossProfit: Math.round(grossProfit * 100) / 100,
      grossLoss: Math.round(grossLoss * 100) / 100,
      profitFactor: Math.round(profitFactor * 100) / 100,
      totalTrades,
      winningTrades,
      losingTrades,
      winRatePct: Math.round(winRatePct * 10) / 10,
      maxDrawdownPct: Math.round(maxDrawdownPct * 100) / 100,
      maxDrawdownAmount: Math.round(maxDrawdownAmount * 100) / 100,
      averageTradeReturnPct: Math.round(averageTradeReturnPct * 100) / 100,
      averageWinningTrade: Math.round(averageWinningTrade * 100) / 100,
      averageLosingTrade: Math.round(averageLosingTrade * 100) / 100,
      riskRewardRatio: Math.round(riskRewardRatio * 100) / 100,
      sharpeRatio: Math.round(sharpeRatio * 100) / 100,
      exposureTimePct: Math.round(exposureTimePct * 10) / 10,
      buyAndHoldReturnPct: Math.round(buyAndHoldReturnPct * 100) / 100
    };
  }

  private static createEmptyResult(
    config: IStrategyConfig,
    symbol: string,
    timeframe: string,
    evaluated: number
  ): IBacktestResult {
    return {
      strategyConfig: config,
      symbol,
      timeframe,
      candlesEvaluated: evaluated,
      startTime: Date.now(),
      endTime: Date.now(),
      metrics: {
        initialCapital: config.initialCapital,
        endingEquity: config.initialCapital,
        totalNetProfit: 0,
        totalReturnPct: 0,
        grossProfit: 0,
        grossLoss: 0,
        profitFactor: 0,
        totalTrades: 0,
        winningTrades: 0,
        losingTrades: 0,
        winRatePct: 0,
        maxDrawdownPct: 0,
        maxDrawdownAmount: 0,
        averageTradeReturnPct: 0,
        averageWinningTrade: 0,
        averageLosingTrade: 0,
        riskRewardRatio: 0,
        sharpeRatio: 0,
        exposureTimePct: 0,
        buyAndHoldReturnPct: 0
      },
      trades: [],
      equityCurve: [],
      executionTimeMs: 0
    };
  }
}
