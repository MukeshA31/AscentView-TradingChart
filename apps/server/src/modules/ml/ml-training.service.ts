import crypto from 'crypto';
import { ICandle } from '../market/market.service';
import { buildMlFeatures, ML_FEATURE_SCHEMA_VERSION } from './ml-features.service';
import { MlEvaluationMetrics, MlFeatureRow, MlModelRecord, MlTaskType } from './ml.types';

const FEATURE_KEYS: Array<keyof Omit<MlFeatureRow, 'timestamp'>> = [
  'ret1',
  'logRet1',
  'emaDist20',
  'rsi14',
  'atrPct',
  'bodyRatio',
  'wickUpperRatio',
  'wickLowerRatio',
  'volatility20'
];

function sigmoid(z: number): number {
  if (z > 20) return 1;
  if (z < -20) return 0;
  return 1 / (1 + Math.exp(-z));
}

export function splitChronologically<T>(items: T[], trainRatio = 0.6, valRatio = 0.2): {
  train: T[];
  val: T[];
  test: T[];
} {
  const n = items.length;
  const trainEnd = Math.floor(n * trainRatio);
  const valEnd = Math.floor(n * (trainRatio + valRatio));
  return {
    train: items.slice(0, trainEnd),
    val: items.slice(trainEnd, valEnd),
    test: items.slice(valEnd)
  };
}

export function trainChronologicalModel(params: {
  name: string;
  version: string;
  taskType: MlTaskType;
  instrument: string;
  timeframe: string;
  candles: ICandle[];
  horizonBars?: number;
  feeBps?: number;
}): MlModelRecord {
  const horizonBars = params.horizonBars ?? 4;
  const sorted = [...params.candles].sort((a, b) => a.timestamp - b.timestamp);
  const features = buildMlFeatures(sorted);

  if (features.length < horizonBars + 30) {
    throw new Error(`Insufficient feature rows (${features.length}) for chronological training`);
  }

  // Align labels strictly without overlap beyond horizonBars
  const priceByTs = new Map<number, number>();
  sorted.forEach(c => priceByTs.set(c.timestamp, c.close));

  const dataset: Array<{ row: MlFeatureRow; label: number; futureRet: number }> = [];
  for (let i = 0; i < features.length - horizonBars; i++) {
    const curRow = features[i];
    const futRow = features[i + horizonBars];
    const curPrice = priceByTs.get(curRow.timestamp)!;
    const futPrice = priceByTs.get(futRow.timestamp)!;
    const futureRet = curPrice > 0 ? (futPrice - curPrice) / curPrice : 0;
    const label = futureRet > 0.0005 ? 1 : 0;
    dataset.push({ row: curRow, label, futureRet });
  }

  const { train, test } = splitChronologically(dataset, 0.6, 0.2);
  if (train.length < 10 || test.length < 5) {
    throw new Error('Chronological split produced too few samples');
  }

  // Compute normalization means from TRAIN ONLY (no future-derived normalization)
  const featureMeans: Record<string, number> = {};
  for (const key of FEATURE_KEYS) {
    featureMeans[key] = train.reduce((s, d) => s + d.row[key], 0) / train.length;
  }

  const weights: Record<string, number> = {};
  for (const key of FEATURE_KEYS) weights[key] = 0;
  let bias = 0;
  const lr = 0.1;

  for (let epoch = 0; epoch < 60; epoch++) {
    for (const sample of train) {
      let z = bias;
      for (const key of FEATURE_KEYS) {
        z += weights[key] * (sample.row[key] - featureMeans[key]);
      }
      const pred = sigmoid(z);
      const err = pred - sample.label;
      bias -= lr * err * 0.1;
      for (const key of FEATURE_KEYS) {
        weights[key] -= lr * err * (sample.row[key] - featureMeans[key]);
      }
    }
  }

  // Out-of-sample evaluation on TEST split
  let tp = 0, fp = 0, tn = 0, fn = 0;
  let brierSum = 0;
  let calErrSum = 0;
  let netReturnSum = 0;
  let equity = 100;
  let peak = 100;
  let maxDd = 0;
  const feeRoundTrip = ((params.feeBps ?? 5) * 2) / 10_000;

  const testScores: Array<{ prob: number; label: number }> = [];
  for (const sample of test) {
    let z = bias;
    for (const key of FEATURE_KEYS) {
      z += weights[key] * (sample.row[key] - featureMeans[key]);
    }
    const prob = sigmoid(z);
    const pred = prob >= 0.5 ? 1 : 0;
    if (pred === 1 && sample.label === 1) tp++;
    else if (pred === 1 && sample.label === 0) fp++;
    else if (pred === 0 && sample.label === 0) tn++;
    else fn++;

    brierSum += (prob - sample.label) ** 2;
    calErrSum += Math.abs(prob - sample.label);
    testScores.push({ prob, label: sample.label });

    if (pred === 1) {
      const netR = sample.futureRet - feeRoundTrip;
      netReturnSum += netR * 100;
      equity *= 1 + netR;
      if (equity > peak) peak = equity;
      const dd = ((peak - equity) / peak) * 100;
      if (dd > maxDd) maxDd = dd;
    }
  }

  const precision = tp + fp > 0 ? tp / (tp + fp) : 0;
  const recall = tp + fn > 0 ? tp / (tp + fn) : 0;
  const f1 = precision + recall > 0 ? (2 * precision * recall) / (precision + recall) : 0;
  const brierScore = brierSum / test.length;
  const calibrationError = calErrSum / test.length;

  // Approximate ROC-AUC via pairwise concordance
  const pos = testScores.filter(s => s.label === 1);
  const neg = testScores.filter(s => s.label === 0);
  let concordant = 0;
  if (pos.length > 0 && neg.length > 0) {
    for (const p of pos) {
      for (const n of neg) {
        if (p.prob > n.prob) concordant += 1;
        else if (p.prob === n.prob) concordant += 0.5;
      }
    }
  }
  const rocAuc = pos.length > 0 && neg.length > 0 ? concordant / (pos.length * neg.length) : 0.5;
  const prAuc = pos.length > 0 ? (precision + recall) / 2 : 0.5;

  const metrics: MlEvaluationMetrics = {
    precision: Number(precision.toFixed(4)),
    recall: Number(recall.toFixed(4)),
    f1: Number(f1.toFixed(4)),
    rocAuc: Number(rocAuc.toFixed(4)),
    prAuc: Number(prAuc.toFixed(4)),
    brierScore: Number(brierScore.toFixed(4)),
    calibrationError: Number(calibrationError.toFixed(4)),
    confusionMatrix: { tp, fp, tn, fn },
    netReturnAfterCostsPct: Number(netReturnSum.toFixed(2)),
    maxDrawdownPct: Number(maxDd.toFixed(2)),
    expectancyR: Number((netReturnSum / Math.max(1, tp + fp)).toFixed(4))
  };

  const featureImportance = FEATURE_KEYS.map(k => ({
    feature: k,
    weight: Number(Math.abs(weights[k]).toFixed(6))
  })).sort((a, b) => b.weight - a.weight);

  const isValidated = brierScore < 0.35;

  return {
    id: `mdl_${crypto.randomUUID().slice(0, 10)}`,
    name: params.name,
    version: params.version,
    taskType: params.taskType,
    instrument: params.instrument,
    timeframe: params.timeframe,
    horizonBars,
    featureSchemaVersion: ML_FEATURE_SCHEMA_VERSION,
    targetDefinition: `future_return_${horizonBars}bars > 0.05%`,
    trainingDatasetPeriod: {
      start: dataset[0].row.timestamp,
      end: dataset[dataset.length - 1].row.timestamp,
      sampleCount: dataset.length
    },
    trainedAt: Date.now(),
    metrics,
    featureImportance,
    featureMeans,
    weights,
    bias: Number(bias.toFixed(6)),
    status: isValidated ? 'VALIDATED' : 'REJECTED',
    deploymentStatus: 'UNDEPLOYED'
  };
}
