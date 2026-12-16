import crypto from 'crypto';
import { ICandle } from '../market/market.service';
import { buildMlFeatures, ML_FEATURE_SCHEMA_VERSION } from './ml-features.service';
import { MlModelRecord, MlMonitoringAlert, MlPredictionResponse } from './ml.types';
import { DomainPersistence } from '../persistence/domain-persistence.service';

const modelRegistry: MlModelRecord[] = [];
const predictionHistory: MlPredictionResponse[] = [];
const monitoringAlerts: MlMonitoringAlert[] = [];

const STALE_DATA_MS = 24 * 3600 * 1000;

export function registerModel(model: MlModelRecord): MlModelRecord {
  modelRegistry.unshift(model);
  DomainPersistence.saveMlModel(model);
  return model;
}

export function listModels(): MlModelRecord[] {
  return [...modelRegistry];
}

export function promoteModel(modelId: string): MlModelRecord {
  const target = modelRegistry.find(m => m.id === modelId);
  if (!target) throw new Error(`Model ${modelId} not found`);
  if (target.status !== 'VALIDATED') {
    throw new Error(`Only VALIDATED models can be promoted (current status: ${target.status})`);
  }

  for (const m of modelRegistry) {
    if (m.instrument === target.instrument && m.timeframe === target.timeframe && m.deploymentStatus === 'DEPLOYED') {
      m.deploymentStatus = 'ROLLED_BACK';
    }
  }
  target.deploymentStatus = 'DEPLOYED';
  DomainPersistence.saveMlModel(target);
  return target;
}

export function rollbackModel(modelId: string): MlModelRecord {
  const target = modelRegistry.find(m => m.id === modelId);
  if (!target) throw new Error(`Model ${modelId} not found`);
  target.deploymentStatus = 'ROLLED_BACK';

  const prev = modelRegistry.find(
    m => m.id !== modelId && m.instrument === target.instrument && m.timeframe === target.timeframe && m.status === 'VALIDATED'
  );
  if (prev) {
    prev.deploymentStatus = 'DEPLOYED';
  }
  return target;
}

export function runMlInference(params: {
  modelId: string;
  instrument: string;
  timeframe: string;
  candles: ICandle[];
  nowMs?: number;
}): MlPredictionResponse {
  const now = params.nowMs ?? Date.now();
  const model = modelRegistry.find(m => m.id === params.modelId);
  if (!model) {
    throw new Error(`Model ${params.modelId} not found`);
  }
  if (model.deploymentStatus !== 'DEPLOYED') {
    throw new Error(`Model ${model.id} is not DEPLOYED`);
  }
  if (model.featureSchemaVersion !== ML_FEATURE_SCHEMA_VERSION) {
    throw new Error(`Incompatible feature schema version: ${model.featureSchemaVersion}`);
  }
  if (params.candles.length < 25) {
    monitoringAlerts.unshift({
      id: `alt_${crypto.randomUUID().slice(0, 8)}`,
      severity: 'WARNING',
      kind: 'DATA_QUALITY',
      message: `Incomplete candle history (${params.candles.length} bars) for ${params.instrument}`,
      timestamp: now
    });
    throw new Error(`Incomplete input data: minimum 25 candles required, got ${params.candles.length}`);
  }

  const lastCandle = params.candles[params.candles.length - 1];
  if (now - lastCandle.timestamp > STALE_DATA_MS) {
    monitoringAlerts.unshift({
      id: `alt_${crypto.randomUUID().slice(0, 8)}`,
      severity: 'CRITICAL',
      kind: 'DATA_QUALITY',
      message: `Stale input data rejected for ${params.instrument} (${params.timeframe})`,
      timestamp: now
    });
    throw new Error('Stale input data rejected for ML inference');
  }

  const features = buildMlFeatures(params.candles);
  const latest = features[features.length - 1];
  let z = model.bias;
  let driftScore = 0;
  for (const [k, w] of Object.entries(model.weights)) {
    const val = (latest as any)[k] ?? 0;
    const mean = model.featureMeans[k] ?? 0;
    z += w * (val - mean);
    driftScore += Math.abs(val - mean);
  }

  if (driftScore > 2.5) {
    monitoringAlerts.unshift({
      id: `alt_${crypto.randomUUID().slice(0, 8)}`,
      severity: 'WARNING',
      kind: 'FEATURE_DRIFT',
      message: `Feature drift detected on ${params.instrument} (${driftScore.toFixed(2)})`,
      timestamp: now
    });
  }

  const upProb = Number((1 / (1 + Math.exp(-Math.max(-20, Math.min(20, z))))).toFixed(4));
  const downProb = Number((1 - upProb).toFixed(4));
  const sidewaysProb = 0;
  const output: MlPredictionResponse['predictionOutput'] =
    upProb >= 0.55 ? 'UP' : downProb >= 0.55 ? 'DOWN' : 'SIDEWAYS';

  const result: MlPredictionResponse = {
    modelId: model.id,
    modelVersion: model.version,
    instrument: params.instrument,
    timeframe: params.timeframe,
    predictionTimestamp: lastCandle.timestamp,
    horizonBars: model.horizonBars,
    predictionOutput: output,
    probabilities: { up: upProb, down: downProb, sideways: sidewaysProb },
    uncertainty: Number((1 - Math.abs(upProb - 0.5) * 2).toFixed(4)),
    inputQualityStatus: 'OK',
    disclaimer: 'ML research probability only. Not a guaranteed outcome and not connected to live execution.'
  };

  predictionHistory.unshift(result);
  DomainPersistence.saveMlPrediction(result);
  return result;
}

export function getMlMonitoringSnapshot() {
  return {
    alerts: monitoringAlerts.slice(0, 50),
    recentPredictions: predictionHistory.slice(0, 50)
  };
}

export function clearMlRegistryForTests(): void {
  modelRegistry.length = 0;
  predictionHistory.length = 0;
  monitoringAlerts.length = 0;
}
