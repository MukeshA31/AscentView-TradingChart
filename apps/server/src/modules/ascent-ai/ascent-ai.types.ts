import { StrategyFamilyId } from '../strategies-v2/strategy-v2.types';

export type AscentAgentType =
  | 'MARKET_ANALYST'
  | 'BREAKOUT_HUNTER'
  | 'STRATEGY_SELECTOR'
  | 'ORDERFLOW_ANALYST'
  | 'QUANT_RESEARCHER'
  | 'BACKTESTING_AGENT'
  | 'RISK_ANALYST'
  | 'PAPER_TRADING_AGENT'
  | 'LEARNING_AGENT'
  | 'TRADING_COPILOT';

export type OperatingMode =
  | 'ASSISTANT'
  | 'SCANNER'
  | 'RESEARCH'
  | 'PAPER_TRADER'
  | 'LEARNING'
  | 'AUTONOMOUS_PAPER';

export type AgentTaskState =
  | 'QUEUED'
  | 'PLANNING'
  | 'FETCHING_DATA'
  | 'ANALYZING'
  | 'CALLING_TOOL'
  | 'VALIDATING'
  | 'COMPLETED'
  | 'FAILED'
  | 'CANCELLED'
  | 'BLOCKED';

export interface AscentAIDecision {
  decisionId: string;
  instrument: string;
  assetClass: string;
  timeframe: string;
  evaluatedAt: string;
  marketRegime: string;
  strategyId: string | null;
  strategyVersion: string | null;
  action:
    | 'WATCH'
    | 'WAIT_FOR_CONFIRMATION'
    | 'PAPER_LONG_CANDIDATE'
    | 'PAPER_SHORT_CANDIDATE'
    | 'NO_TRADE';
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

export interface AgentToolCallAudit {
  id: string;
  taskId: string;
  toolName: string;
  args: Record<string, unknown>;
  resultSummary: string;
  status: 'OK' | 'REJECTED' | 'ERROR';
  durationMs: number;
  createdAt: number;
}

export interface AscentAgentTask {
  id: string;
  tenantId: string;
  userId: string;
  agentType: AscentAgentType;
  state: AgentTaskState;
  objective: string;
  instrument?: string;
  timeframe?: string;
  allowedTools: string[];
  maxToolCalls: number;
  deadlineMs: number;
  toolCalls: AgentToolCallAudit[];
  decision?: AscentAIDecision | null;
  answer?: string;
  error?: string;
  metrics?: {
    totalMs: number;
    ttftMs?: number | null;
    tokensPerSec?: number;
    llmUsed: boolean;
    modelName: string;
  };
  createdAt: number;
  updatedAt: number;
}

export interface AscentAgentSettings {
  id: string;
  tenantId: string;
  userId: string;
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
  updatedAt: number;
}

export interface AgentSessionMessage {
  id: string;
  sessionId: string;
  role: 'user' | 'assistant';
  content: string;
  citations: string[];
  toolsUsed: string[];
  decisionId?: string;
  modelName?: string;
  latencyMs?: number;
  createdAt: number;
}

export interface AgentChatSession {
  id: string;
  tenantId: string;
  userId: string;
  title: string;
  agentType: AscentAgentType;
  instrument: string;
  timeframe: string;
  messages: AgentSessionMessage[];
  createdAt: number;
  updatedAt: number;
}

export interface MemoryDocumentRecord {
  id: string;
  tenantId: string;
  userId: string;
  title: string;
  category: string;
  version: number;
  contentHash: string;
  rawContent: string;
  chunkCount: number;
  createdAt: number;
  updatedAt: number;
}

export interface MemoryChunkMatch {
  chunkId: string;
  documentId: string;
  documentTitle: string;
  category: string;
  chunkText: string;
  semanticScore: number;
  keywordScore: number;
  hybridScore: number;
}

export interface EpisodicMemoryRecord {
  id: string;
  tenantId: string;
  userId: string;
  instrument: string;
  assetClass: string;
  timeframe: string;
  marketRegime: string;
  strategyId?: string;
  outcomeType: 'WIN' | 'LOSS' | 'REJECTED_SETUP' | 'FALSE_BREAKOUT' | 'OBSERVATION';
  mistakeCategory?: string;
  lessonText: string;
  evidenceCount: number;
  promotedGeneralization: boolean;
  payload: Record<string, unknown>;
  createdAt: number;
}

export type LearningPipelineStage =
  | 'MARKET_OBSERVED'
  | 'SETUP_DETECTED'
  | 'FEATURE_SNAPSHOT_CREATED'
  | 'PREDICTION_RECORDED'
  | 'OUTCOME_MATURED'
  | 'LABEL_VALIDATED'
  | 'TRAINING_DATASET_UPDATED'
  | 'CANDIDATE_MODEL_TRAINED'
  | 'OUT_OF_SAMPLE_VALIDATION'
  | 'CHAMPION_CHALLENGER_COMPARISON'
  | 'APPROVED_PROMOTION_OR_REJECTION';

export type OutcomeLabelType =
  | 'TARGET_HIT_FIRST'
  | 'STOP_HIT_FIRST'
  | 'TIMEOUT'
  | 'AMBIGUOUS'
  | 'INVALID_DATA';

export interface FeatureSnapshotRecord {
  id: string;
  tenantId: string;
  instrument: string;
  assetClass: string;
  timeframe: string;
  strategyId: string;
  strategyVersion: string;
  marketRegime: string;
  featureSchemaVersion: string;
  features: Record<string, number>;
  featureAvailability: Record<string, 'OBSERVED' | 'PROXY' | 'UNAVAILABLE'>;
  dataProvider: string;
  dataQuality: string;
  capturedAt: number;
}

export interface LearningEventRecord {
  id: string;
  idempotencyKey: string;
  tenantId: string;
  userId: string;
  stage: LearningPipelineStage;
  instrument: string;
  assetClass: string;
  timeframe: string;
  strategyId: string;
  strategyVersion: string;
  snapshotId: string;
  prediction?: {
    id: string;
    modelId: string;
    modelVersion: string;
    outcomeDefinition: string;
    probability: number | null;
    calibrationStatus: string;
  };
  outcome?: {
    id: string;
    label: OutcomeLabelType;
    rMultiple: number;
    netPnl: number;
    transactionCosts: number;
    evaluationHorizonBars: number;
    labelingMethodology: string;
    maturedAt: number;
  };
  sourceType: 'PAPER_TRADE' | 'HYPOTHETICAL_SETUP' | 'BACKTEST';
  entryPrice?: number;
  stopLoss?: number;
  targetPrice?: number;
  direction?: 'LONG' | 'SHORT';
  createdAt: number;
  updatedAt: number;
}

export type AscentModelFamily =
  | 'AscentAI-Breakout'
  | 'AscentAI-Regime'
  | 'AscentAI-Strategy'
  | 'AscentAI-Volatility'
  | 'AscentAI-Risk'
  | 'AscentAI-Flow';

export type TrainingJobState =
  | 'PENDING'
  | 'VALIDATING_DATA'
  | 'GENERATING_FEATURES'
  | 'TRAINING'
  | 'EVALUATING'
  | 'COMPARING'
  | 'AWAITING_APPROVAL'
  | 'PROMOTED'
  | 'REJECTED'
  | 'FAILED'
  | 'CANCELLED';

export interface GateCheckItem {
  id: string;
  label: string;
  needs: string;
  got: string;
  status: 'PASS' | 'FAIL' | 'WEAK' | 'UNKNOWN';
}

export interface ReliabilityBin {
  binCenter: number;
  predictedProb: number;
  actualRate: number;
  count: number;
}

export interface BaselineComparison {
  modelExpectancy: number | null;
  alwaysLongExpectancy: number | null;
  randomExpectancy: number | null;
  emaRuleExpectancy: number | null;
  bestBaselineExpectancy: number | null;
  beatsBaselines: boolean;
}

export interface ModelRegistryEntry {
  instrument?: string;
  timeframe?: string;
  training?: { horizonBars: number; stopAtr: number; targetR: number; feeBps: number; slippageBps: number };
  comparison?: { algorithm: string; validation_loss: number; fold_losses: number[]; threshold: number | null }[];
  evaluation?: { mae?: number; baseline_mae?: number; accuracy?: number; baseline_accuracy?: number };

  id: string;
  modelFamily: AscentModelFamily;
  algorithm: string;
  version: string;
  status: 'CANDIDATE' | 'VALIDATED' | 'CHAMPION' | 'REJECTED' | 'ROLLED_BACK' | 'DATA_REQUIRED';
  isChampion: boolean;
  datasetVersionId?: string;
  featureSchemaVersion: string;
  artifactPath: string;
  artifactSizeBytes: number;
  trainingDurationMs: number;
  predictionLatencyMs: number;
  testSamples?: number;
  thresholdUsed?: number | null;
  baselineComparison?: BaselineComparison | null;
  reliabilityBins?: ReliabilityBin[];
  gateChecks?: GateCheckItem[];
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
  leakageChecks: {
    passed: boolean;
    chronologicalSplit: boolean;
    purgedOverlap: boolean;
    futureFeatureAudit: boolean;
    details: string[];
  };
  rejectionReason?: string;
  createdAt: number;
  updatedAt: number;
}

export interface TrainingJobRecord {
  id: string;
  tenantId: string;
  userId: string;
  modelFamily: AscentModelFamily;
  state: TrainingJobState;
  progressPct: number;
  datasetVersionId?: string;
  candidateModelId?: string;
  championModelId?: string;
  logs: string[];
  comparison?: Record<string, unknown>;
  error?: string;
  createdAt: number;
  updatedAt: number;
}

export interface ResearchHypothesisRecord {
  id: string;
  tenantId: string;
  userId: string;
  title: string;
  hypothesisText: string;
  parentStrategyId: StrategyFamilyId | string;
  parentVersion: string;
  proposedParameters: Record<string, number | boolean | string>;
  status: 'PROPOSED' | 'TESTING' | 'APPROVED' | 'REJECTED';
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
  createdAt: number;
  updatedAt: number;
}

export interface PostTradeReviewRecord {
  id: string;
  tenantId: string;
  userId: string;
  tradeId: string;
  instrument: string;
  strategyId: string;
  realizedPnl: number;
  category:
    | 'CORRECT_SETUP'
    | 'FALSE_BREAKOUT'
    | 'PREMATURE_ENTRY'
    | 'LATE_ENTRY'
    | 'MISSING_RETEST'
    | 'HTF_CONFLICT'
    | 'WEAK_VOLUME'
    | 'REGIME_MISMATCH'
    | 'EXCESSIVE_SPREAD'
    | 'SLIPPAGE'
    | 'NORMAL_PROBABILISTIC_LOSS';
  rulesFollowed: boolean;
  decisionQuality: 'GOOD_PROCESS' | 'PROCESS_ERROR' | 'NEUTRAL';
  reviewSummary: string;
  hypothesisSuggested?: string;
  createdAt: number;
}

export interface ToolContext {
  tenantId: string;
  userId: string;
  agentType: AscentAgentType;
  taskId: string;
}

export interface AgentToolDefinition {
  name: string;
  category: 'market' | 'analysis' | 'breakout' | 'strategy' | 'research' | 'prediction' | 'risk' | 'paper' | 'learning';
  description: string;
  mode: 'READ' | 'WRITE';
  requiredRole?: 'user' | 'admin';
  timeoutMs: number;
  parameters: {
    type: 'object';
    properties: Record<string, { type: string; description?: string; enum?: string[] }>;
    required?: string[];
  };
  execute: (args: Record<string, unknown>, ctx: ToolContext) => Promise<unknown>;
}
