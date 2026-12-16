import os from 'os';
import { ICandle, getCandlesWithLiveFallback } from '../market/market.service';
import { isDatabasePersistenceEnabled, safePersistQuery } from '../persistence/pg-repository.service';
import { AscentAiPersistence } from './agent-persistence.service';
import { buildMarketOutlook } from './scenario-engine.service';
import { classifyMarketRegime8, RegimeClassificationResult } from './regime-intelligence.service';
import { selectEligibleStrategiesForRegime, StrategySpecification } from './strategy-compiler.service';
import { hybridVaultSearch } from './vault-ingestion.service';

export interface ScreeningResult {
  id: string;
  symbol: string;
  timeframe: string;
  decision: 'BUY' | 'SELL' | 'WAIT' | 'NO_TRADE';
  dataSource: 'LIVE' | 'CACHED' | 'SYNTHETIC' | 'CUSTOM';
  regime: RegimeClassificationResult;
  eligibleStrategies: StrategySpecification[];
  selectedStrategy: StrategySpecification | null;
  entryPrice: number | null;
  stopLoss: number | null;
  takeProfit: number | null;
  riskReward: number | null;
  probability: number | null;
  probabilitySource: 'ML_CHAMPION' | 'HISTORICAL_ANALOGS' | 'UNAVAILABLE';
  executionEligible: false | 'PAPER_ONLY';
  rejectionReasons: string[];
  knowledgeReferences: Array<{ title: string; sourcePath: string; evidenceTier: string }>;
  explanation: string;
  latencyMs: number;
  createdAt: number;
}

export interface BenchmarkReport {
  id: string;
  operation: string;
  sampleCount: number;
  p50Ms: number;
  p95Ms: number;
  p99Ms: number;
  freeRamMb: number;
  rssMb: number;
  measuredAt: number;
}

const memoryBenchmarks: BenchmarkReport[] = [];

export async function runNineStageScreening(params: {
  symbol: string;
  timeframe?: string;
  tenantId?: string;
  userId?: string;
  customCandles?: ICandle[];
}): Promise<ScreeningResult> {
  const t0 = Date.now();
  const symbol = params.symbol;
  const timeframe = params.timeframe ?? '15m';
  const tenantId = params.tenantId ?? 'org_default';
  const userId = params.userId ?? 'system';
  const rejectionReasons: string[] = [];

  // Stage 1: Instrument & Data Quality
  let candles: ICandle[];
  let dataSource: ScreeningResult['dataSource'] = 'CUSTOM';
  if (params.customCandles) {
    candles = params.customCandles;
  } else {
    const feed = await getCandlesWithLiveFallback(symbol, timeframe, 180);
    dataSource = feed.dataSource;
    candles = feed.candles;
  }

  // Stage 2: Market Regime Classification
  const regime = await classifyMarketRegime8(symbol, timeframe, { customCandles: candles });

  if (dataSource === 'SYNTHETIC' || regime.abstained) {
    rejectionReasons.push(
      dataSource === 'SYNTHETIC'
        ? 'Stage 1 blocked: live/cached market data unavailable (synthetic fallback refused).'
        : `Stage 2 abstained: ${regime.reason}`
    );
    return {
      id: `scr_${Date.now()}`,
      symbol,
      timeframe,
      decision: 'NO_TRADE',
      dataSource,
      regime,
      eligibleStrategies: [],
      selectedStrategy: null,
      entryPrice: null,
      stopLoss: null,
      takeProfit: null,
      riskReward: null,
      probability: null,
      probabilitySource: 'UNAVAILABLE',
      executionEligible: false,
      rejectionReasons,
      knowledgeReferences: [],
      explanation: rejectionReasons.join(' '),
      latencyMs: Date.now() - t0,
      createdAt: Date.now(),
    };
  }

  // Stage 3: Eligible Strategy Selection
  const eligibleStrategies = selectEligibleStrategiesForRegime(regime.regime, timeframe);
  const selectedStrategy = eligibleStrategies[0] ?? null;
  if (!selectedStrategy) {
    rejectionReasons.push(`Stage 3: No compiled strategy matches regime ${regime.regime} on ${timeframe}.`);
  }

  // Stage 4 & 5: Deterministic Setup Detection + ML/Analog Evaluation
  const outlook = await buildMarketOutlook(symbol, timeframe, Date.now(), candles);
  const primaryScenario = outlook.scenarios[0] ?? null;

  // Stage 6: Expected Net Return & R:R
  const entryPrice = outlook.currentPrice;
  const stopLoss = primaryScenario?.invalidationPrice ?? null;
  const takeProfit = primaryScenario?.targetZones[0] ?? null;
  const risk = stopLoss !== null ? Math.abs(entryPrice - stopLoss) : 0;
  const reward = takeProfit !== null ? Math.abs(takeProfit - entryPrice) : 0;
  const riskReward = risk > 0 ? Number((reward / risk).toFixed(2)) : null;

  if (riskReward === null || riskReward < (selectedStrategy?.riskConstraints.minRiskReward ?? 1.5)) {
    rejectionReasons.push(`Stage 6: Risk-to-reward (${riskReward ?? 'N/A'}) below minimum threshold.`);
  }

  // Stage 7 & 8: Risk Validation & Paper-Only Execution Eligibility
  const settings = await AscentAiPersistence.getSettings(tenantId, userId);
  if (settings.killSwitchActive) {
    rejectionReasons.push('Stage 7: Kill switch is active.');
  }

  // Stage 9: Decision Explanation & Knowledge References
  const kbHits = await hybridVaultSearch({
    query: `${regime.regime} ${selectedStrategy?.name ?? ''} ${selectedStrategy?.sourceConcepts.join(' ') ?? ''}`,
    tenantId,
    userId,
    domain: 'trading',
    approvedOnly: true,
    topK: 3,
  });

  let decision: ScreeningResult['decision'] = 'WAIT';
  if (rejectionReasons.length > 0 || !primaryScenario) {
    decision = rejectionReasons.some(r => r.includes('Kill switch') || r.includes('Stage 1')) ? 'NO_TRADE' : 'WAIT';
  } else if (primaryScenario.direction === 'BULLISH') {
    decision = 'BUY';
  } else if (primaryScenario.direction === 'BEARISH') {
    decision = 'SELL';
  }

  const result: ScreeningResult = {
    id: `scr_${Date.now()}`,
    symbol,
    timeframe,
    decision,
    dataSource,
    regime,
    eligibleStrategies,
    selectedStrategy,
    entryPrice,
    stopLoss,
    takeProfit,
    riskReward,
    probability: primaryScenario?.probability.probability ?? null,
    probabilitySource: primaryScenario?.probability.source ?? 'UNAVAILABLE',
    executionEligible: decision === 'BUY' || decision === 'SELL' ? 'PAPER_ONLY' : false,
    rejectionReasons,
    knowledgeReferences: kbHits.map(h => ({
      title: h.title,
      sourcePath: h.sourcePath,
      evidenceTier: h.evidenceTier,
    })),
    explanation:
      rejectionReasons.length > 0
        ? `${decision}: ${rejectionReasons.join(' ')}`
        : `${decision} candidate via ${selectedStrategy?.name} in ${regime.regime} (R:R 1:${riskReward}). Paper-only.`,
    latencyMs: Date.now() - t0,
    createdAt: Date.now(),
  };

  if (isDatabasePersistenceEnabled()) {
    await safePersistQuery(
      `INSERT INTO screening_runs (id, tenant_id, user_id, symbol, timeframe, decision, regime, result_json, latency_ms, created_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8::jsonb,$9,$10)`,
      [result.id, tenantId, userId, symbol, timeframe, decision, regime.regime, JSON.stringify(result), result.latencyMs, result.createdAt]
    );
  }

  return result;
}

export async function runPerformanceBenchmark(sampleCount = 15): Promise<BenchmarkReport> {
  const n = Math.max(5, Math.min(40, sampleCount));
  const syntheticCandles: ICandle[] = Array.from({ length: 120 }, (_, i) => ({
    timestamp: 1_700_000_000_000 + i * 900_000,
    open: 100 + i * 0.05,
    high: 101 + i * 0.05,
    low: 99 + i * 0.05,
    close: 100.4 + i * 0.05,
    volume: 1000 + i * 10,
  }));

  const durations: number[] = [];
  for (let i = 0; i < n; i++) {
    const start = performance.now();
    await classifyMarketRegime8('BENCH:TEST', '15m', { customCandles: syntheticCandles });
    durations.push(performance.now() - start);
  }
  durations.sort((a, b) => a - b);
  const pick = (p: number) => Number((durations[Math.min(durations.length - 1, Math.floor(durations.length * p))] ?? 0).toFixed(2));

  const report: BenchmarkReport = {
    id: `bench_${Date.now()}`,
    operation: 'regime_8state_classification',
    sampleCount: n,
    p50Ms: pick(0.5),
    p95Ms: pick(0.95),
    p99Ms: pick(0.99),
    freeRamMb: Math.round(os.freemem() / (1024 * 1024)),
    rssMb: Math.round(process.memoryUsage().rss / (1024 * 1024)),
    measuredAt: Date.now(),
  };

  memoryBenchmarks.unshift(report);
  if (isDatabasePersistenceEnabled()) {
    await safePersistQuery(
      `INSERT INTO performance_benchmarks (id, operation, sample_count, p50_ms, p95_ms, p99_ms, free_ram_mb, rss_mb, measured_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
      [report.id, report.operation, report.sampleCount, report.p50Ms, report.p95Ms, report.p99Ms, report.freeRamMb, report.rssMb, report.measuredAt]
    );
  }
  return report;
}

export function listPerformanceBenchmarks(): BenchmarkReport[] {
  return [...memoryBenchmarks];
}
