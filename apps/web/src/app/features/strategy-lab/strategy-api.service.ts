import { Injectable, inject } from '@angular/core';
import { HttpClient, HttpParams } from '@angular/common/http';
import { Observable } from 'rxjs';
import {
  CustomStrategyDto,
  StrategyFamilyDto,
  StrategyFamilyId,
  UnifiedBacktestReportDto
} from './strategy-v2.models';

export interface StrategyParameterSchema {
  key: string;
  label: string;
  type: 'number' | 'boolean' | 'string';
  defaultValue: number | boolean | string;
  min?: number;
  max?: number;
  step?: number;
  description: string;
}

export interface StrategyMetadataDto {
  id: string;
  name: string;
  version: string;
  category: string;
  description: string;
  requiredIndicators: string[];
  defaultTimeframes: string[];
  defaultInstruments: string[];
  parameters: StrategyParameterSchema[];
}

export interface StrategyConfigDto {
  strategyId: string;
  enabled: boolean;
  instruments: string[];
  timeframes: string[];
  sessions: string[];
  parameters: Record<string, number | boolean | string>;
  riskPerTradePct: number;
  maxOpenPositions: number;
  updatedAt: number;
}

export interface StrategySignalDto {
  id: string;
  instrument: string;
  timeframe: string;
  strategyId: string;
  strategyName: string;
  strategyVersion: string;
  direction: 'LONG' | 'SHORT' | 'NEUTRAL';
  entryPrice: number;
  stopLoss: number;
  takeProfits: number[];
  riskRewardRatio: number;
  timestamp: number;
  confirmationStatus: 'CONFIRMED' | 'PENDING' | 'REJECTED' | 'EXPIRED' | 'INVALIDATED';
  supportingConditions: string[];
  rejectionReasons: string[];
  createdAt: number;
}

export interface BacktestReportDto {
  strategyId: string;
  strategyName: string;
  instrument: string;
  timeframe: string;
  startingCapital: number;
  endingCapital: number;
  totalTrades: number;
  winningTrades: number;
  losingTrades: number;
  winRate: number;
  netProfitLoss: number;
  grossProfit: number;
  grossLoss: number;
  profitFactor: number;
  expectancy: number;
  avgRMultiple: number;
  maxDrawdownAbs: number;
  maxDrawdownPct: number;
  sharpeRatio: number;
  sortinoRatio: number;
  equityCurve: Array<{ timestamp: number; equity: number; drawdownPct: number }>;
  trades: Array<{
    id: string;
    direction: 'LONG' | 'SHORT';
    entryTime: number;
    exitTime: number;
    entryPrice: number;
    exitPrice: number;
    netPnl: number;
    rMultiple: number;
    exitReason: string;
  }>;
  assumptionsAndLimitations: string[];
}

@Injectable({ providedIn: 'root' })
export class StrategyApiService {
  private readonly http = inject(HttpClient);
  private readonly baseUrl = '/api/v1/strategies';

  listStrategies(): Observable<{ ok: boolean; strategies: Array<{ metadata: StrategyMetadataDto; config: StrategyConfigDto }> }> {
    return this.http.get<{ ok: boolean; strategies: Array<{ metadata: StrategyMetadataDto; config: StrategyConfigDto }> }>(this.baseUrl);
  }

  updateConfig(id: string, patch: Partial<StrategyConfigDto>): Observable<{ ok: boolean; config: StrategyConfigDto }> {
    return this.http.put<{ ok: boolean; config: StrategyConfigDto }>(`${this.baseUrl}/${id}/config`, patch);
  }

  listSignals(): Observable<{ ok: boolean; signals: StrategySignalDto[] }> {
    return this.http.get<{ ok: boolean; signals: StrategySignalDto[] }>(`${this.baseUrl}/signals`);
  }

  evaluateStrategy(id: string, instrument: string, timeframe: string): Observable<{ ok: boolean; signal: StrategySignalDto }> {
    return this.http.post<{ ok: boolean; signal: StrategySignalDto }>(`${this.baseUrl}/${id}/evaluate`, { instrument, timeframe });
  }

  runBacktest(payload: {
    strategyId: string;
    instrument: string;
    timeframe: string;
    startingCapital: number;
    feeBps: number;
    slippageBps: number;
    riskPerTradePct: number;
  }): Observable<{ ok: boolean; report: BacktestReportDto }> {
    return this.http.post<{ ok: boolean; report: BacktestReportDto }>(`${this.baseUrl}/backtest`, payload);
  }

  // --- Advanced 10-Strategy v2 APIs ---
  listFamilies(): Observable<{ ok: boolean; families: StrategyFamilyDto[] }> {
    return this.http.get<{ ok: boolean; families: StrategyFamilyDto[] }>(`${this.baseUrl}/v2/families`);
  }

  checkCapability(strategyId: string, instrument: string, synthetic = false): Observable<{ ok: boolean; readiness: any }> {
    const params = new HttpParams()
      .set('strategyId', strategyId)
      .set('instrument', instrument)
      .set('synthetic', String(synthetic));
    return this.http.get<{ ok: boolean; readiness: any }>(`${this.baseUrl}/v2/capabilities`, { params });
  }

  listCustomStrategies(): Observable<{ ok: boolean; strategies: CustomStrategyDto[] }> {
    return this.http.get<{ ok: boolean; strategies: CustomStrategyDto[] }>(`${this.baseUrl}/v2/custom`);
  }

  saveCustomStrategy(payload: Partial<CustomStrategyDto>): Observable<{ ok: boolean; strategy: CustomStrategyDto }> {
    return this.http.post<{ ok: boolean; strategy: CustomStrategyDto }>(`${this.baseUrl}/v2/custom`, payload);
  }

  runUnifiedBacktest(payload: {
    strategyId: StrategyFamilyId | 'CUSTOM_RULE_BUILDER';
    customStrategyId?: string;
    instrument: string;
    secondaryInstrument?: string;
    timeframe: string;
    startingCapital?: number;
    riskPerTradePct?: number;
    feeBps?: number;
    slippageBps?: number;
    parameters?: Record<string, any>;
    customRule?: Partial<CustomStrategyDto>;
    useSyntheticFixture?: boolean;
  }): Observable<{ ok: boolean; report: UnifiedBacktestReportDto }> {
    return this.http.post<{ ok: boolean; report: UnifiedBacktestReportDto }>(`${this.baseUrl}/v2/backtest`, payload);
  }

  listBacktestRuns(): Observable<{ ok: boolean; runs: UnifiedBacktestReportDto[] }> {
    return this.http.get<{ ok: boolean; runs: UnifiedBacktestReportDto[] }>(`${this.baseUrl}/v2/runs`);
  }

  compareStrategiesV2(payload: {
    strategyIds: StrategyFamilyId[];
    instrument: string;
    timeframe: string;
    useSyntheticFixture?: boolean;
  }): Observable<{ ok: boolean; results: Array<{ ok: boolean; report?: UnifiedBacktestReportDto; strategyId?: string; error?: string }> }> {
    return this.http.post<{ ok: boolean; results: Array<{ ok: boolean; report?: UnifiedBacktestReportDto; strategyId?: string; error?: string }> }>(`${this.baseUrl}/v2/compare`, payload);
  }

  optimizeStrategy(payload: {
    strategyId: StrategyFamilyId;
    instrument: string;
    timeframe: string;
    paramRanges: Array<{ key: string; min: number; max: number; step: number }>;
    mode: 'GRID' | 'RANDOM';
    objective: 'NET_EXPECTANCY' | 'PROFIT_FACTOR' | 'SHARPE' | 'CALMAR';
    maxTrials?: number;
    useSyntheticFixture?: boolean;
  }): Observable<{ ok: boolean; optimization: any }> {
    return this.http.post<{ ok: boolean; optimization: any }>(`${this.baseUrl}/v2/optimize`, payload);
  }

  runWalkForward(payload: {
    strategyId: StrategyFamilyId;
    instrument: string;
    timeframe: string;
    parameters?: Record<string, any>;
    folds?: number;
    useSyntheticFixture?: boolean;
  }): Observable<{ ok: boolean; walkForward: any }> {
    return this.http.post<{ ok: boolean; walkForward: any }>(`${this.baseUrl}/v2/walk-forward`, payload);
  }

  runTimeMachine(payload: {
    strategyId: StrategyFamilyId;
    instrument: string;
    timeframe: string;
    simulations?: number;
    seed?: number;
    entryPrice?: number;
    stopLoss?: number;
    targetPrice?: number;
    direction?: 'BULLISH' | 'BEARISH';
  }): Observable<{ ok: boolean; simulation: any }> {
    return this.http.post<{ ok: boolean; simulation: any }>(`${this.baseUrl}/v2/timemachine`, payload);
  }

  transferToPaper(payload: {
    strategyId: string;
    instrument: string;
    direction?: 'LONG' | 'SHORT';
    entryPrice: number;
    stopLoss: number;
    takeProfit: number;
    riskPerTradePct?: number;
  }): Observable<{ ok: boolean; paperResult: any }> {
    return this.http.post<{ ok: boolean; paperResult: any }>(`${this.baseUrl}/v2/paper-transfer`, payload);
  }
}
