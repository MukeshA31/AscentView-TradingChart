export type MlTaskType =
  | 'DIRECTION_CLASSIFICATION'
  | 'VOLATILITY_PREDICTION'
  | 'SETUP_QUALITY'
  | 'REGIME_PREDICTION';

export type ModelStatus = 'DRAFT' | 'VALIDATED' | 'REJECTED';
export type DeploymentStatus = 'UNDEPLOYED' | 'DEPLOYED' | 'ROLLED_BACK';

export interface MlFeatureRow {
  timestamp: number;
  ret1: number;
  logRet1: number;
  emaDist20: number;
  rsi14: number;
  atrPct: number;
  bodyRatio: number;
  wickUpperRatio: number;
  wickLowerRatio: number;
  volatility20: number;
}

export interface MlEvaluationMetrics {
  precision: number;
  recall: number;
  f1: number;
  rocAuc: number;
  prAuc: number;
  brierScore: number;
  calibrationError: number;
  confusionMatrix: { tp: number; fp: number; tn: number; fn: number };
  netReturnAfterCostsPct: number;
  maxDrawdownPct: number;
  expectancyR: number;
}

export interface MlModelRecord {
  id: string;
  name: string;
  version: string;
  taskType: MlTaskType;
  instrument: string;
  timeframe: string;
  horizonBars: number;
  featureSchemaVersion: string;
  targetDefinition: string;
  trainingDatasetPeriod: { start: number; end: number; sampleCount: number };
  trainedAt: number;
  metrics: MlEvaluationMetrics;
  featureImportance: Array<{ feature: string; weight: number }>;
  featureMeans: Record<string, number>;
  weights: Record<string, number>;
  bias: number;
  status: ModelStatus;
  deploymentStatus: DeploymentStatus;
}

export interface MlPredictionResponse {
  modelId: string;
  modelVersion: string;
  instrument: string;
  timeframe: string;
  predictionTimestamp: number;
  horizonBars: number;
  predictionOutput: 'UP' | 'DOWN' | 'SIDEWAYS';
  probabilities: { up: number; down: number; sideways: number };
  uncertainty: number;
  inputQualityStatus: 'OK' | 'STALE' | 'INCOMPLETE' | 'INCOMPATIBLE';
  disclaimer: string;
}

export interface MlMonitoringAlert {
  id: string;
  severity: 'INFO' | 'WARNING' | 'CRITICAL';
  kind: 'FEATURE_DRIFT' | 'PREDICTION_DRIFT' | 'DATA_QUALITY' | 'MODEL_FAILURE';
  message: string;
  timestamp: number;
}
