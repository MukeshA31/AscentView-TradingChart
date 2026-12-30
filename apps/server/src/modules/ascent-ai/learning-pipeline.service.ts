import crypto from 'crypto';
import { ICandle, resolveIntervalMinutes, getCandlesWithLiveFallback } from '../market/market.service';

import { attachFlow, estimateSamples, verifiedHistory, importHistory } from './history.service';
import { collectSystemResources } from '../ai/providers/ollama-health.service';
import { buildAiMarketSummary } from '../ai/ai-intelligence.service';
import { buildOrderFlowSnapshot } from '../orderflow/orderflow-scanner.service';
import {
  AscentModelFamily,
  FeatureSnapshotRecord,
  GateCheckItem,
  LearningEventRecord,
  ModelRegistryEntry,
  OutcomeLabelType,
  TrainingJobRecord
} from './ascent-ai.types';
import { AscentAiPersistence } from './agent-persistence.service';

export interface ChampionChallengerComparison {
  passed: boolean;
  reasons: string[];
  gateChecks: GateCheckItem[];
  candidateMetrics: ModelRegistryEntry['metrics'];
  championMetrics: ModelRegistryEntry['metrics'] | null;
}

function matches(model: ModelRegistryEntry, instrument?: string, timeframe?: string) {
  return model.instrument === instrument && model.timeframe === (timeframe === 'D' || timeframe === '1d' ? '1D' : timeframe);
}

export function championFor(family: AscentModelFamily, instrument?: string, timeframe?: string) {
  return AscentAiPersistence.listModelEntries(family).find(m => m.isChampion && matches(m, instrument, timeframe));
}

const activeTrainingControllers = new Map<string, AbortController>();

function getMlBaseUrl(): string {
  return (process.env.ML_SERVICE_URL || '').replace(/\/$/, '');
}

export async function recordFeatureSnapshotAndSetup(params: {
  tenantId: string;
  userId: string;
  instrument: string;
  assetClass: string;
  timeframe: string;
  strategyId: string;
  strategyVersion: string;
  entryPrice?: number;
  stopLoss?: number;
  targetPrice?: number;
  direction?: 'LONG' | 'SHORT';
  sourceType: LearningEventRecord['sourceType'];
  idempotencyKey?: string;
}): Promise<{ snapshot: FeatureSnapshotRecord; event: LearningEventRecord; created: boolean }> {
  const summary = await buildAiMarketSummary(params.instrument, params.timeframe, [params.timeframe]);
  const candlesRes = await getCandlesWithLiveFallback(params.instrument, params.timeframe, 60);
  const candles = candlesRes.candles;
  const last = candles[candles.length - 1];

  const isFx = params.assetClass === 'forex';
  const flowSnap = await buildOrderFlowSnapshot({
    assetClass: params.assetClass === 'crypto' ? 'crypto' : params.assetClass === 'forex' ? 'forex' : 'indian',
    timeframe: (['1m', '5m', '15m', '30m', '1h', '4h'].includes(params.timeframe) ? params.timeframe : '15m') as any,
    sortMode: 'MAX_GAINS'
  }).catch(() => null);
  const instFlow = flowSnap?.instruments.find(i => i.symbol === params.instrument);

  const snapshot: FeatureSnapshotRecord = {
    id: `snap_${crypto.randomUUID().slice(0, 10)}`,
    tenantId: params.tenantId,
    instrument: params.instrument,
    assetClass: params.assetClass,
    timeframe: params.timeframe,
    strategyId: params.strategyId,
    strategyVersion: params.strategyVersion,
    marketRegime: summary.regime.regime,
    featureSchemaVersion: 'ascentai-v1.0.0',
    features: {
      close: Number(last?.close ?? 0),
      volume: Number(last?.volume ?? 0),
      confluenceScore: summary.confluence.totalScore,
      regimeConfidence: summary.regime.confidenceScore,
      buyPct: instFlow?.buyPct ?? 50,
      rvol: (instFlow as any)?.relativeVolume ?? 1
    },
    featureAvailability: {
      ohlcv: candles.length >= 25 ? 'OBSERVED' : 'UNAVAILABLE',
      volume: isFx ? 'PROXY' : 'OBSERVED',
      orderbookImbalance: 'UNAVAILABLE'
    },
    dataProvider: candlesRes.source,
    dataQuality: summary.dataStatus,
    capturedAt: Date.now()
  };

  // Pass inline snapshot so snapshot + learning event commit inside one PostgreSQL transaction
  const now = Date.now();
  const idem =
    params.idempotencyKey ??
    `${params.tenantId}:${params.instrument}:${params.timeframe}:${params.strategyId}:${last?.timestamp ?? now}`;

  // Check if a champion breakout model exists; NEVER fabricate ML probabilities if none deployed
  const champion = championFor('AscentAI-Breakout', params.instrument, params.timeframe);
  let prediction: LearningEventRecord['prediction'] = undefined;
  if (champion && candlesRes.dataSource !== 'SYNTHETIC' && champion.artifactPath) {
    const pred = await runRemotePrediction(champion, candles).catch(() => null);
    if (pred) {
      prediction = {
        id: `pred_${crypto.randomUUID().slice(0, 10)}`,
        modelId: champion.id,
        modelVersion: champion.version,
        outcomeDefinition: 'Target reached before Stop within horizon',
        probability: pred.probability,
        calibrationStatus: pred.calibrationStatus
      };
    }
  }

  const evt: LearningEventRecord = {
    id: `lrn_${crypto.randomUUID().slice(0, 10)}`,
    idempotencyKey: idem,
    tenantId: params.tenantId,
    userId: params.userId,
    stage: prediction ? 'PREDICTION_RECORDED' : 'FEATURE_SNAPSHOT_CREATED',
    instrument: params.instrument,
    assetClass: params.assetClass,
    timeframe: params.timeframe,
    strategyId: params.strategyId,
    strategyVersion: params.strategyVersion,
    snapshotId: snapshot.id,
    prediction,
    sourceType: params.sourceType,
    entryPrice: params.entryPrice,
    stopLoss: params.stopLoss,
    targetPrice: params.targetPrice,
    direction: params.direction,
    createdAt: now,
    updatedAt: now
  };

  const saved = AscentAiPersistence.saveLearningEvent(evt, snapshot);
  return { snapshot, event: saved.event, created: saved.inserted };
}

export function matureLearningOutcome(params: {
  eventId: string;
  label: OutcomeLabelType;
  rMultiple: number;
  netPnl: number;
  transactionCosts: number;
  evaluationHorizonBars: number;
  labelingMethodology?: string;
}): { updated: boolean; event: LearningEventRecord; reason?: string } {
  const existing = AscentAiPersistence.getLearningEvent(params.eventId);
  if (!existing) {
    throw new Error(`Learning event ${params.eventId} not found`);
  }
  // Reject duplicate outcome maturity
  if (existing.outcome) {
    return {
      updated: false,
      event: existing,
      reason: `Duplicate outcome rejected: event ${params.eventId} already matured as ${existing.outcome.label}`
    };
  }

  const matured: LearningEventRecord = {
    ...existing,
    stage: 'OUTCOME_MATURED',
    outcome: {
      id: `out_${crypto.randomUUID().slice(0, 10)}`,
      label: params.label,
      rMultiple: Number(params.rMultiple.toFixed(4)),
      netPnl: Number(params.netPnl.toFixed(2)),
      transactionCosts: Number(params.transactionCosts.toFixed(2)),
      evaluationHorizonBars: params.evaluationHorizonBars,
      labelingMethodology: params.labelingMethodology ?? 'conservative-same-bar-ambiguous-excluded',
      maturedAt: Date.now()
    },
    updatedAt: Date.now()
  };

  AscentAiPersistence.saveLearningEvent(matured);
  return { updated: true, event: matured };
}

export function evaluateChampionChallenger(
  candidate: ModelRegistryEntry,
  champion: ModelRegistryEntry | undefined
): ChampionChallengerComparison {
  const reasons: string[] = [];
  const gateChecks: GateCheckItem[] = [];

  const dataReady = candidate.status !== 'DATA_REQUIRED';
  gateChecks.push({
    id: 'data_required',
    label: 'Required historical data',
    needs: 'Verified feed & labels',
    got: dataReady ? 'Ready' : (candidate.rejectionReason || 'DATA_REQUIRED'),
    status: dataReady ? 'PASS' : 'FAIL',
  });
  if (!dataReady) {
    reasons.push(candidate.rejectionReason || 'Required historical data missing');
  }

  gateChecks.push({
    id: 'leakage',
    label: 'Chronological & purge leakage checks',
    needs: 'All passed',
    got: candidate.leakageChecks.passed ? 'Passed' : 'Failed',
    status: candidate.leakageChecks.passed ? 'PASS' : 'FAIL',
  });
  if (!candidate.leakageChecks.passed) {
    reasons.push('Leakage verification failed: chronological or purge checks did not pass');
  }

  const minSamples = 200;
  const sampleCount = candidate.testSamples ?? candidate.metrics.sampleCount ?? 0;
  const samplesOk = sampleCount >= minSamples;
  gateChecks.push({
    id: 'min_samples',
    label: 'Out-of-sample test samples',
    needs: `>= ${minSamples}`,
    got: String(sampleCount),
    status: samplesOk ? 'PASS' : 'FAIL',
  });
  if (!samplesOk) {
    reasons.push(`Insufficient out-of-sample evaluation samples (${sampleCount} < ${minSamples})`);
  }

  const beatsBaselines = candidate.metrics.beatsBaselines;
  gateChecks.push({
    id: 'beats_baselines',
    label: 'Beats naive baselines (after costs)',
    needs: candidate.evaluation?.mae != null ? 'Lower MAE than training median' :
      candidate.evaluation?.accuracy != null ? 'Beat most frequent regime' : 'Outperform long, random & EMA',
    got: beatsBaselines === undefined ? 'Unknown' : beatsBaselines ? 'Yes' : 'No',
    status: beatsBaselines === undefined ? 'UNKNOWN' : beatsBaselines ? 'PASS' : 'FAIL',
  });
  if (beatsBaselines === false) {
    reasons.push('Candidate model did not beat naive baselines out-of-sample after costs');
  }

  if (candidate.modelFamily === 'AscentAI-Breakout' || candidate.modelFamily === 'AscentAI-Strategy') {
    if (candidate.training && (candidate.metrics.oosNetExpectancy ?? 0) <= 0) {
      reasons.push('Non-positive net expectancy after fees and slippage');
      gateChecks.push({id:'net_expectancy', label:'Net expectancy', needs:'> 0 R', got:String(candidate.metrics.oosNetExpectancy), status:'FAIL'});
    }
    const ece = candidate.metrics.calibrationError;
    const eceOk = ece === null || ece <= 0.25;
    gateChecks.push({
      id: 'calibration_ece',
      label: 'Calibration error (ECE)',
      needs: '<= 0.25',
      got: ece === null ? 'N/A' : String(ece),
      status: ece === null ? 'UNKNOWN' : eceOk ? 'PASS' : 'FAIL',
    });
    if (!eceOk) {
      reasons.push(`Calibration error too high (${ece} > 0.25)`);
    }

    const pf = candidate.metrics.oosProfitFactor;
    const pfOk = pf === null || pf >= 0.85;
    gateChecks.push({
      id: 'oos_pf',
      label: 'OOS Profit Factor',
      needs: '>= 0.85',
      got: pf === null ? 'N/A' : String(pf),
      status: pf === null ? 'UNKNOWN' : pfOk ? 'PASS' : 'FAIL',
    });
    if (!pfOk) {
      reasons.push(`Out-of-sample profit factor below acceptance gate (${pf} < 0.85)`);
    }

    if (champion) {
      const candBrier = candidate.metrics.brierScore ?? 1;
      const champBrier = champion.metrics.brierScore ?? 1;
      const brierOk = candBrier <= champBrier + 0.03;
      gateChecks.push({
        id: 'brier_vs_champion',
        label: 'Brier vs Champion',
        needs: `<= ${(champBrier + 0.03).toFixed(3)}`,
        got: String(candBrier),
        status: brierOk ? 'PASS' : 'FAIL',
      });
      if (!brierOk) {
        reasons.push(`Challenger Brier score (${candBrier}) regressed vs Champion (${champBrier})`);
      }

      const candExp = candidate.metrics.oosNetExpectancy ?? -999;
      const champExp = champion.metrics.oosNetExpectancy ?? -999;
      const expOk = candExp >= champExp - 0.15;
      gateChecks.push({
        id: 'expectancy_vs_champion',
        label: 'OOS Expectancy vs Champion',
        needs: `>= ${(champExp - 0.15).toFixed(3)}`,
        got: String(candExp),
        status: expOk ? 'PASS' : 'FAIL',
      });
      if (!expOk) {
        reasons.push(`Challenger OOS expectancy (${candExp}) regressed vs Champion (${champExp})`);
      }
    }
  }

  return {
    passed: reasons.length === 0,
    reasons,
    gateChecks,
    candidateMetrics: candidate.metrics,
    championMetrics: champion?.metrics ?? null
  };
}

export function enrichModelWithGateChecks(model: ModelRegistryEntry): ModelRegistryEntry {
  const champion = AscentAiPersistence.listModelEntries(model.modelFamily).find(
    m => m.isChampion && m.id !== model.id && matches(m, model.instrument, model.timeframe)
  );
  const comp = evaluateChampionChallenger(model, champion);
  return {
    ...model,
    testSamples: model.testSamples ?? model.metrics.sampleCount,
    gateChecks: comp.gateChecks,
  };
}

export async function runCandidateTrainingJob(params: {
  tenantId: string;
  userId: string;
  modelFamily: AscentModelFamily;
  instrument?: string;
  timeframe?: string;
  feeBps?: number;
  slippageBps?: number;
  horizonBars?: number;
  stopAtr?: number;
  targetR?: number;
  candles?: Array<{ timestamp: number; open: number; high: number; low: number; close: number; volume: number }>;
}): Promise<TrainingJobRecord> {
  const sys = await collectSystemResources();
  const jobId = `trjob_${crypto.randomUUID().slice(0, 10)}`;
  const now = Date.now();
  const champion = championFor(params.modelFamily, params.instrument, params.timeframe);

  const job: TrainingJobRecord = {
    id: jobId,
    tenantId: params.tenantId,
    userId: params.userId,
    modelFamily: params.modelFamily,
    state: 'PENDING',
    progressPct: 5,
    championModelId: champion?.id,
    logs: [`Created candidate training job for ${params.modelFamily} (${params.instrument ?? 'NSE:RELIANCE'})`],
    createdAt: now,
    updatedAt: now
  };
  AscentAiPersistence.saveTrainingJob(job);

  if (sys.memoryPressureHigh && !params.candles) {
    job.state = 'REJECTED';
    job.error = `Training deferred due to high system memory pressure (free RAM ${sys.freeRamMB} MB)`;
    job.logs.push(job.error);
    job.updatedAt = Date.now();
    AscentAiPersistence.saveTrainingJob(job);
    return job;
  }

  const mlUrl = getMlBaseUrl();
  if (!mlUrl) {
    job.state = 'FAILED';
    job.error = 'ML_SERVICE_URL is not configured; refusing to fabricate candidate training results.';
    job.logs.push(job.error);
    job.updatedAt = Date.now();
    AscentAiPersistence.saveTrainingJob(job);
    return job;
  }

  const ctrl = new AbortController();
  activeTrainingControllers.set(jobId, ctrl);

  try {
    job.state = 'VALIDATING_DATA';
    job.progressPct = 20;
    job.logs.push('Fetching verified chronological candles & validating feature coverage...');
    AscentAiPersistence.saveTrainingJob(job);

    const instrument = params.instrument || 'NSE:RELIANCE';
    const timeframe = params.timeframe || '1D';
    let candles = params.candles;
    if (!candles) {
      candles = await verifiedHistory(instrument, timeframe);
      if (estimateSamples(candles.length, params.horizonBars ?? 12) < 200) {
        await importHistory(instrument, timeframe);
        candles = await verifiedHistory(instrument, timeframe);
      }
      const samples = estimateSamples(candles.length, params.horizonBars ?? 12);
      if (samples < 200) {
        job.state = 'REJECTED';
        job.error = `Insufficient verified history for ${instrument} ${timeframe}: ${candles.length} bars, approximately ${samples}/200 test samples.`;
        job.logs.push(job.error);
        job.updatedAt = Date.now();
        AscentAiPersistence.saveTrainingJob(job);
        return job;
      }
    }
    if (ctrl.signal.aborted) throw new Error('Cancelled');
    const training = { horizonBars: params.horizonBars ?? 12, stopAtr: params.stopAtr ?? 1, targetR: params.targetR ?? 1.8,
      feeBps: params.feeBps ?? 5, slippageBps: params.slippageBps ?? 1 };
    job.state = 'TRAINING';
    job.progressPct = 55;
    job.logs.push(`Submitting ${candles.length} chronological bars to Python FastAPI /ascent-ai/train...`);
    AscentAiPersistence.saveTrainingJob(job);

    const mlToken = process.env.ML_SERVICE_TOKEN || '';
    const flow = params.modelFamily === 'AscentAI-Flow' ? await attachFlow(instrument,timeframe,candles) : [];
    const resp = await fetch(`${mlUrl}/ascent-ai/train`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        ...(mlToken ? { 'x-ml-token': mlToken } : {})
      },
      body: JSON.stringify({
        model_family: params.modelFamily,
        instrument,
        candles: flow.length ? flow : candles,
        fee_bps: training.feeBps,
        slippage_bps: training.slippageBps,
        horizon_bars: training.horizonBars,
        stop_atr_mult: params.stopAtr,
        target_r_mult: params.targetR,
        has_orderflow_history: flow.length === candles.length
      }),
      signal: ctrl.signal
    });

    const data = (await resp.json()) as any;
    if (!resp.ok) {
      throw new Error(data?.detail ?? `Python ML training HTTP ${resp.status}`);
    }

    if (data.status === 'DATA_REQUIRED') {
      job.state = 'REJECTED';
      job.error = data.reason;
      job.logs.push(`Stopped safely: ${data.reason}`);
      job.updatedAt = Date.now();
      AscentAiPersistence.saveTrainingJob(job);
      return job;
    }

    if (data.dataset) {
      AscentAiPersistence.saveDatasetVersion({
        id: data.dataset.id,
        name: data.dataset.name,
        version: data.dataset.version,
        featureSchemaVersion: data.dataset.feature_schema_version,
        rowCount: data.dataset.row_count,
        checksum: data.dataset.checksum,
        parquetPath: data.dataset.parquet_path,
        classDistribution: data.dataset.class_distribution,
        dataSources: data.dataset.data_sources,
        createdAt: data.dataset.created_at
      });
      job.datasetVersionId = data.dataset.id;
    }

    const m = data.model;
    const rawMetrics = m.metrics || {};
    const rawBins = Array.isArray(rawMetrics.reliability_bins) ? rawMetrics.reliability_bins : [];
    const rawBase = rawMetrics.baseline_comparison || null;
    const candidate: ModelRegistryEntry = {
      id: m.id,
      instrument, timeframe, training, comparison: m.comparison_table ?? [],
      evaluation: { accuracy: rawMetrics.accuracy, baseline_accuracy: rawMetrics.baseline_accuracy,
        mae: rawMetrics.mae, baseline_mae: rawMetrics.baseline_mae },
      modelFamily: m.model_family,
      algorithm: m.algorithm,
      version: m.version,
      status: 'VALIDATED',
      isChampion: false,
      datasetVersionId: m.dataset_version_id,
      featureSchemaVersion: m.feature_schema_version,
      artifactPath: m.artifact_path,
      artifactSizeBytes: Number(m.artifact_size_bytes ?? 0),
      trainingDurationMs: Number(m.training_duration_ms ?? 0),
      predictionLatencyMs: Number(m.prediction_latency_ms ?? 0),
      testSamples: Number(rawMetrics.test_samples ?? rawMetrics.sample_count ?? 0),
      thresholdUsed: rawMetrics.threshold ?? null,
      baselineComparison: rawBase
        ? {
            modelExpectancy: rawMetrics.oos_net_expectancy ?? null,
            alwaysLongExpectancy: rawBase.always_long_expectancy ?? null,
            randomExpectancy: rawBase.random_expectancy ?? null,
            emaRuleExpectancy: rawBase.ema_rule_expectancy ?? null,
            bestBaselineExpectancy: rawBase.best_baseline_expectancy ?? null,
            beatsBaselines: Boolean(rawMetrics.beats_baselines),
          }
        : null,
      reliabilityBins: rawBins.map((b: any) => ({
        binCenter: Number(b.bin_center ?? 0.5),
        predictedProb: Number(b.predicted_prob ?? 0.5),
        actualRate: Number(b.actual_rate ?? 0),
        count: Number(b.count ?? 0),
      })),
      metrics: {
        sampleCount: Number(rawMetrics.sample_count ?? 0),
        logLoss: rawMetrics.log_loss ?? null,
        brierScore: rawMetrics.brier_score ?? null,
        prAuc: rawMetrics.pr_auc ?? null,
        precision: rawMetrics.precision ?? null,
        recall: rawMetrics.recall ?? null,
        calibrationError: rawMetrics.calibration_error ?? null,
        oosNetExpectancy: rawMetrics.oos_net_expectancy ?? null,
        oosProfitFactor: rawMetrics.oos_profit_factor ?? null,
        oosMaxDrawdownPct: rawMetrics.oos_max_drawdown_pct ?? null,
        tradeCount: Number(rawMetrics.trade_count ?? 0),
        beatsBaselines: rawMetrics.beats_baselines !== undefined ? Boolean(rawMetrics.beats_baselines) : undefined,
      },
      leakageChecks: {
        passed: Boolean(m.leakage_checks?.passed),
        chronologicalSplit: Boolean(m.leakage_checks?.chronological_split),
        purgedOverlap: Boolean(m.leakage_checks?.purged_overlap),
        futureFeatureAudit: Boolean(m.leakage_checks?.future_feature_audit),
        details: m.leakage_checks?.details ?? []
      },
      createdAt: Date.now(),
      updatedAt: Date.now()
    };

    job.state = 'COMPARING';
    job.progressPct = 85;
    job.candidateModelId = candidate.id;
    const comp = evaluateChampionChallenger(candidate, champion);
    candidate.gateChecks = comp.gateChecks;
    job.comparison = { ...comp, comparisonTable: m.comparison_table ?? [] };

    if (!comp.passed) {
      candidate.status = 'REJECTED';
      candidate.rejectionReason = comp.reasons.join('; ');
      AscentAiPersistence.saveModelRegistryEntry(candidate);
      job.state = 'REJECTED';
      job.logs.push(`Challenger rejected by evaluation gate: ${candidate.rejectionReason}`);
    } else {
      AscentAiPersistence.saveModelRegistryEntry(candidate);
      job.state = 'AWAITING_APPROVAL';
      job.logs.push(`Challenger ${candidate.id} passed OOS & calibration gates; awaiting explicit promotion approval.`);
    }
    job.progressPct = 100;
    job.updatedAt = Date.now();
    AscentAiPersistence.saveTrainingJob(job);
    return job;
  } catch (err: any) {
    if (ctrl.signal.aborted) {
      job.state = 'CANCELLED';
      job.error = 'Training job cancelled by user';
    } else {
      job.state = 'FAILED';
      job.error = err?.message ?? 'Training execution failed';
    }
    job.updatedAt = Date.now();
    AscentAiPersistence.saveTrainingJob(job);
    return job;
  } finally {
    activeTrainingControllers.delete(jobId);
  }
}

export function cancelTrainingJob(jobId: string): TrainingJobRecord | null {
  const job = AscentAiPersistence.getTrainingJob(jobId);
  if (!job) return null;
  const ctrl = activeTrainingControllers.get(jobId);
  if (ctrl) ctrl.abort();
  job.state = 'CANCELLED';
  job.error = 'Cancelled';
  job.updatedAt = Date.now();
  AscentAiPersistence.saveTrainingJob(job);
  return job;
}

export function promoteCandidateModel(
  modelId: string,
  actorUserId: string,
  reason = 'Passed OOS Champion-Challenger evaluation'
): ModelRegistryEntry {
  const target = AscentAiPersistence.getModelEntry(modelId);
  if (!target) throw new Error(`Model ${modelId} not found`);
  if (target.status === 'REJECTED' || target.status === 'DATA_REQUIRED') {
    throw new Error(`Cannot promote rejected/data-blocked model ${modelId}: ${target.rejectionReason ?? target.status}`);
  }
  if (target.instrument) {
    const current = championFor(target.modelFamily, target.instrument, target.timeframe);
    const report = evaluateChampionChallenger(target, current);
    if (!report.passed) throw new Error(report.reasons.join('; '));
  }
  if (!target.leakageChecks.passed) {
    throw new Error(`Cannot promote model ${modelId}: leakage check failed`);
  }

  const prevChampion = AscentAiPersistence.listModelEntries(target.modelFamily).find(m => m.isChampion && m.id !== target.id && matches(m, target.instrument, target.timeframe));
  if (prevChampion) {
    prevChampion.isChampion = false;
    prevChampion.status = 'ROLLED_BACK';
    prevChampion.updatedAt = Date.now();
    AscentAiPersistence.saveModelRegistryEntry(prevChampion);
  }

  target.isChampion = true;
  target.status = 'CHAMPION';
  target.updatedAt = Date.now();
  AscentAiPersistence.saveModelRegistryEntry(target);

  AscentAiPersistence.saveModelPromotion({
    id: `prom_${crypto.randomUUID().slice(0, 10)}`,
    modelFamily: target.modelFamily,
    fromModelId: prevChampion?.id,
    toModelId: target.id,
    action: 'PROMOTE',
    reason,
    actorUserId,
    createdAt: Date.now()
  });
  return target;
}

export function rejectCandidateModel(modelId: string, actorUserId: string, reason: string): ModelRegistryEntry {
  const target = AscentAiPersistence.getModelEntry(modelId);
  if (!target) throw new Error(`Model ${modelId} not found`);
  target.isChampion = false;
  target.status = 'REJECTED';
  target.rejectionReason = reason;
  target.updatedAt = Date.now();
  AscentAiPersistence.saveModelRegistryEntry(target);

  AscentAiPersistence.saveModelPromotion({
    id: `prom_${crypto.randomUUID().slice(0, 10)}`,
    modelFamily: target.modelFamily,
    toModelId: target.id,
    action: 'REJECT',
    reason,
    actorUserId,
    createdAt: Date.now()
  });
  return target;
}

export function rollbackModelVersion(modelId: string, actorUserId: string, reason = 'Manual rollback'): ModelRegistryEntry {
  const current = AscentAiPersistence.getModelEntry(modelId);
  if (!current) throw new Error(`Model ${modelId} not found`);
  if (!current.isChampion) throw new Error('Only an active champion can be rolled back');
  current.isChampion = false;
  current.status = 'ROLLED_BACK';
  current.updatedAt = Date.now();
  AscentAiPersistence.saveModelRegistryEntry(current);

  const restore = AscentAiPersistence.listModelEntries(current.modelFamily).find(
    m => m.id !== current.id && matches(m, current.instrument, current.timeframe) && m.status === 'ROLLED_BACK' && m.leakageChecks.passed
  );
  if (restore) {
    restore.isChampion = true;
    restore.status = 'CHAMPION';
    restore.updatedAt = Date.now();
    AscentAiPersistence.saveModelRegistryEntry(restore);
  }

  AscentAiPersistence.saveModelPromotion({
    id: `prom_${crypto.randomUUID().slice(0, 10)}`,
    modelFamily: current.modelFamily,
    fromModelId: current.id,
    toModelId: restore?.id ?? current.id,
    action: 'ROLLBACK',
    reason,
    actorUserId,
    createdAt: Date.now()
  });
  return restore ?? current;
}

export async function runRemotePrediction(
  model: ModelRegistryEntry,
  candles: Array<{ timestamp: number; open: number; high: number; low: number; close: number; volume: number }>
): Promise<{
  probability: number | null;
  strategy: string | null;
  adverseExcursionAtr: number | null;
  predictedRegime: string | null;
  predictedVolatility: number | null;
  anomalyFlagged: boolean;
  calibrationStatus: string;
  driftPsiMax: number;
  latencyMs: number;
} | null> {
  const mlUrl = getMlBaseUrl();
  if (!mlUrl || !model.artifactPath) return null;
  try {
    const mlToken = process.env.ML_SERVICE_TOKEN || '';
    const cutoff = Date.now() - resolveIntervalMinutes(model.timeframe ?? '15m') * 60000;
    candles = candles.filter(c => c.timestamp <= cutoff);
    candles = candles.slice(-300);
    if (model.modelFamily === 'AscentAI-Flow' && model.instrument && model.timeframe) {
      candles = await attachFlow(model.instrument,model.timeframe,candles);
    }
    if (candles.length < 25) return null;
    const resp = await fetch(`${mlUrl}/ascent-ai/predict`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        ...(mlToken ? { 'x-ml-token': mlToken } : {})
      },
      body: JSON.stringify({
        artifact_path: model.artifactPath,
        candles
      }),
      signal: AbortSignal.timeout(4000)
    });
    if (!resp.ok) return null;
    const json = (await resp.json()) as any;
    const p = json.prediction;
    if (!p) return null;

    const psiMax = Number(p.drift_psi_max ?? 0);
    if (psiMax > 0.25) {
      AscentAiPersistence.saveDriftReport({
        id: `drf_${crypto.randomUUID().slice(0, 10)}`,
        modelId: model.id,
        modelFamily: model.modelFamily,
        psiMax,
        driftDetected: true,
        featurePsi: p.feature_psi ?? {},
        sampleCount: candles.length,
        createdAt: Date.now()
      });
    }

    return {
      probability: p.probability ?? null,
      strategy: p.strategy ?? null,
      adverseExcursionAtr: p.adverse_excursion_atr ?? null,
      predictedRegime: p.predicted_regime ?? null,
      predictedVolatility: p.predicted_volatility ?? null,
      anomalyFlagged: Boolean(p.anomaly_flagged),
      calibrationStatus: p.calibration_status ?? 'UNVALIDATED',
      driftPsiMax: psiMax,
      latencyMs: Number(p.latency_ms ?? 0)
    };
  } catch {
    return null;
  }
}

export function buildLearningSummaryReport(tenantId: string) {
  const events = AscentAiPersistence.listLearningEvents(tenantId);
  const matured = events.filter(e => e.outcome);
  const models = AscentAiPersistence.listModelEntries();
  const reviews = AscentAiPersistence.listPostTradeReviews(tenantId);
  const hypotheses = AscentAiPersistence.listHypotheses(tenantId);
  const drifts = AscentAiPersistence.listDriftReports();

  return {
    totalExperiences: events.length,
    maturedOutcomes: matured.length,
    rejectedSamples: matured.filter(e => e.outcome?.label === 'AMBIGUOUS' || e.outcome?.label === 'INVALID_DATA').length,
    championModels: models.filter(m => m.isChampion),
    candidateModels: models.filter(m => !m.isChampion),
    driftAlertCount: drifts.filter(d => d.driftDetected).length,
    recentDriftReports: drifts.slice(0, 5),
    approvedImprovementsCount: hypotheses.filter(h => h.status === 'APPROVED').length,
    rejectedHypothesesCount: hypotheses.filter(h => h.status === 'REJECTED').length,
    lessonsLearned: AscentAiPersistence.listEpisodicMemory(tenantId).slice(0, 10),
    postTradeReviews: reviews.slice(0, 10)
  };
}

export async function maturePendingLearningEvents(tenantId = 'default'): Promise<{
  scanned: number;
  maturedCount: number;
  dataMissingCount: number;
}> {
  const events = AscentAiPersistence.listLearningEvents(tenantId);
  const pending = events.filter(e => !e.outcome && e.stage !== 'OUTCOME_MATURED');
  let maturedCount = 0;
  let dataMissingCount = 0;

  for (const ev of pending) {
    const intervalMs = resolveIntervalMinutes(ev.timeframe) * 60000;
    const model = ev.prediction && AscentAiPersistence.getModelEntry(ev.prediction.modelId);
    const horizon = model?.training?.horizonBars ?? 12;
    const horizonMs = horizon * intervalMs;
    if (Date.now() - ev.createdAt < horizonMs) continue;

    try {
      const { entryPrice: entry, stopLoss: stop, targetPrice: target, direction } = ev;
      if (!entry || !stop || !target || !direction || stop === entry || ev.sourceType === 'PAPER_TRADE') {
        dataMissingCount++;
        continue;
      }
      const tf = ev.timeframe === 'D' ? '1D' : ev.timeframe;
      const bars = await verifiedHistory(ev.instrument,tf);
      const future = bars.filter(c => c.timestamp > ev.createdAt).slice(0,horizon);
      if (future.length < horizon || !bars.some(c => c.timestamp <= ev.createdAt)) {
        dataMissingCount++;
        continue;
      }
      const sign = direction === 'LONG' ? 1 : -1;
      let label: OutcomeLabelType = 'TIMEOUT';
      let price = future[horizon-1].close;
      let elapsed = 0;
      for (const bar of future) {
        elapsed++;
        const hitStop = sign === 1 ? bar.low <= stop : bar.high >= stop;
        const hitTarget = sign === 1 ? bar.high >= target : bar.low <= target;
        if (hitStop || hitTarget) {
          label = hitStop && hitTarget ? 'AMBIGUOUS' : hitStop ? 'STOP_HIT_FIRST' : 'TARGET_HIT_FIRST';
          price = hitStop ? stop : target;
          break;
        }
      }
      const costs = entry * 2 * ((model?.training?.feeBps ?? 5) + (model?.training?.slippageBps ?? 1)) / 10000;
      const netPnl = sign * (price - entry) - costs;
      const res = matureLearningOutcome({
        eventId: ev.id, label, rMultiple: netPnl / Math.abs(entry-stop),
        netPnl, transactionCosts: costs, evaluationHorizonBars: elapsed,
        labelingMethodology: 'Verified closed bars, stop first on ambiguous touches, costs per unit'
      });
      if (res.updated) maturedCount++;
    } catch {
      dataMissingCount++;
    }
  }

  return { scanned: pending.length, maturedCount, dataMissingCount };
}
