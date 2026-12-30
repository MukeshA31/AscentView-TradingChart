export type AscentAgentType =
  | 'TRADING_COPILOT'
  | 'MARKET_ANALYST'
  | 'BREAKOUT_HUNTER'
  | 'STRATEGY_SELECTOR'
  | 'ORDERFLOW_ANALYST'
  | 'QUANT_RESEARCHER'
  | 'BACKTESTING_AGENT'
  | 'RISK_ANALYST'
  | 'PAPER_TRADING_AGENT'
  | 'LEARNING_AGENT';

export type OperatingMode =
  | 'ASSISTANT'
  | 'SCANNER'
  | 'RESEARCH'
  | 'PAPER_TRADER'
  | 'LEARNING'
  | 'AUTONOMOUS_PAPER';

export interface OllamaHealthDto {
  online: boolean;
  baseUrl: string;
  configuredModel: string;
  installedModels: string[];
  loadedModels: Array<{ name: string; sizeMB: number; processor: string; context: number }>;
  modelAvailable: boolean;
  toolsSupported: boolean;
  queueLength: number;
  activeRequests: number;
  lastError: string | null;
  lastMetrics: {
    model: string;
    totalMs: number;
    ttftMs: number | null;
    queueWaitMs: number;
    tokensPerSec: number;
    evalTokens: number;
  } | null;
  system: {
    platform: string;
    cpuModel: string;
    cpuCores: number;
    loadAvg1m: number;
    totalRamMB: number;
    freeRamMB: number;
    usedRamPct: number;
    diskFreeGB: number | null;
    gpuName: string | null;
    gpuVramTotalMB: number | null;
    gpuVramUsedMB: number | null;
    gpuUtilPct: number | null;
    memoryPressureHigh: boolean;
  };
}

export interface AscentAIDecisionDto {
  decisionId: string;
  instrument: string;
  assetClass: string;
  timeframe: string;
  evaluatedAt: string;
  marketRegime: string;
  strategyId: string | null;
  strategyVersion: string | null;
  action: 'WATCH' | 'WAIT_FOR_CONFIRMATION' | 'PAPER_LONG_CANDIDATE' | 'PAPER_SHORT_CANDIDATE' | 'NO_TRADE';
  setupScore: number | null;
  prediction: {
    probability: number | null;
    outcomeDefinition: string | null;
    modelVersion: string | null;
    calibrationStatus: string;
  };
  supportingEvidence: string[];
  conflictingEvidence: string[];
  missingData: string[];
  entryPrice: number | null;
  stopLoss: number | null;
  targets: number[];
  riskStatus: 'APPROVED' | 'REJECTED' | 'NOT_EVALUATED';
  rejectionReasons: string[];
  dataQuality: string;
  sourceReferences: string[];
  explanation: string;
}

export interface AgentSettingsDto {
  id: string;
  operatingMode: OperatingMode;
  killSwitchActive: boolean;
  automationRunning: boolean;
  paperExecutionEnabled: boolean;
  liveExecutionEnabled: false;
  selfLearningEnabled: boolean;
  autoRetrainEnabled: boolean;
  autoModelPromotionEnabled: boolean;
  thinkingMode: 'fast' | 'deep';
  allowedMarkets: string[];
  allowedStrategies: string[];
  allowedTimeframes: string[];
  maxDailyTrades: number;
  scanIntervalSec: number;
  minNewLabelsForRetrain: number;
}

export interface ChatSessionDto {
  id: string;
  title: string;
  agentType: AscentAgentType;
  instrument: string;
  timeframe: string;
  messages: Array<{
    id: string;
    role: 'user' | 'assistant';
    content: string;
    citations: string[];
    toolsUsed: string[];
    decisionId?: string;
    modelName?: string;
    latencyMs?: number;
    createdAt: number;
  }>;
  updatedAt: number;
}

export interface GateCheckDto {
  id: string;
  label: string;
  needs: string;
  got: string;
  status: 'PASS' | 'FAIL' | 'WEAK' | 'UNKNOWN';
}

export interface ReliabilityBinDto {
  binCenter: number;
  predictedProb: number;
  actualRate: number;
  count: number;
}

export interface BaselineComparisonDto {
  modelExpectancy: number | null;
  alwaysLongExpectancy: number | null;
  randomExpectancy: number | null;
  emaRuleExpectancy: number | null;
  bestBaselineExpectancy: number | null;
  beatsBaselines: boolean;
}

export interface ModelRegistryDto {
  instrument?: string;
  timeframe?: string;
  training?: { horizonBars: number; stopAtr: number; targetR: number; feeBps: number; slippageBps: number };
  comparison?: { algorithm: string; validation_loss: number; fold_losses: number[]; threshold: number | null }[];
  evaluation?: { mae?: number; baseline_mae?: number; accuracy?: number; baseline_accuracy?: number };

  id: string;
  modelFamily: string;
  algorithm: string;
  version: string;
  status: string;
  isChampion: boolean;
  datasetVersionId?: string;
  featureSchemaVersion: string;
  artifactSizeBytes: number;
  trainingDurationMs: number;
  predictionLatencyMs: number;
  testSamples?: number;
  thresholdUsed?: number | null;
  baselineComparison?: BaselineComparisonDto | null;
  reliabilityBins?: ReliabilityBinDto[];
  gateChecks?: GateCheckDto[];
  metrics: {
    sampleCount: number;
    logLoss: number | null;
    brierScore: number | null;
    prAuc: number | null;
    precision: number | null;
    recall: number | null;
    calibrationError: number | null;
    oosNetExpectancy: number | null;
    oosProfitFactor: number | null;
    oosMaxDrawdownPct: number | null;
    tradeCount: number;
    beatsBaselines?: boolean;
  };
  leakageChecks: { passed: boolean; details: string[] };
  rejectionReason?: string;
  createdAt: number;
  updatedAt?: number;
}

export interface TrainingJobDto {
  id: string;
  modelFamily: string;
  state: string;
  progressPct: number;
  datasetVersionId?: string;
  candidateModelId?: string;
  championModelId?: string;
  comparison?: Record<string, unknown>;
  logs: string[];
  error?: string;
  createdAt: number;
  updatedAt?: number;
}

export interface MlOverviewDto {
  paper?: {instrument: string; version: string | null; trades: number; wins: number; net: number}[];
  championsCount: number;
  totalFamilies: number;
  championsByFamily: Record<string, boolean>;
  candidateCount: number;
  rejectedCount: number;
  awaitingApprovalCount: number;
  testSamplesMin: number | null;
  testSamplesMax: number | null;
  learningEventsCount: number;
  maturedEventsCount: number;
  hostFreeRamMB: number;
  memoryPressureHigh: boolean;
  memoryGuardThresholdMB: number;
  activeJob: TrainingJobDto | null;
  mlServiceOnline: boolean;
  mlServiceSchemaVersion: string | null;
  latestRejectionReason: string | null;
}

export interface ResearchHypothesisDto {
  id: string;
  title: string;
  hypothesisText: string;
  parentStrategyId: string;
  parentVersion: string;
  proposedParameters: Record<string, number | boolean | string>;
  status: string;
  reason: string;
  experimentResult?: {
    id: string;
    instrument: string;
    timeframe: string;
    baselineMetrics: Record<string, number>;
    candidateMetrics: Record<string, number>;
    oosPassed: boolean;
    promotedVersion?: string;
    rejectionReason?: string;
  };
}

export interface MemoryDocumentDto {
  id: string;
  title: string;
  category: string;
  version: number;
  chunkCount: number;
  updatedAt: number;
}
