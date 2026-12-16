export type MarketRegimeLabel =
  | 'Bullish trend'
  | 'Bearish trend'
  | 'Sideways/range-bound'
  | 'High volatility'
  | 'Low volatility'
  | 'Volatility expansion'
  | 'Volatility contraction'
  | 'Uncertain or mixed conditions';

export interface MarketRegimeResult {
  instrument: string;
  timeframe: string;
  regime: MarketRegimeLabel;
  confidenceScore: number; // 0-100; NOT a guaranteed probability of future price movement
  supportingEvidence: string[];
  conflictingEvidence: string[];
  timestamp: number;
  modelVersion: string;
  disclaimer: string;
}

export interface ConfluenceFactor {
  name: string;
  score: number;
  maxScore: number;
  detail: string;
}

export interface ConfluenceScoreResult {
  instrument: string;
  primaryTimeframe: string;
  timeframesAnalyzed: string[];
  totalScore: number; // 0-100; NOT a win probability
  factors: ConfluenceFactor[];
  directionalBias: 'BULLISH' | 'BEARISH' | 'NEUTRAL';
  evaluatedAt: number;
  disclaimer: string;
}

export interface ScenarioPlan {
  bias: 'BULLISH' | 'BEARISH' | 'NEUTRAL';
  summary: string;
  invalidationCondition: string;
}

export interface AiMarketSummary {
  instrument: string;
  timeframe: string;
  dataStatus: 'OK' | 'STALE' | 'UNAVAILABLE';
  regime: MarketRegimeResult;
  confluence: ConfluenceScoreResult;
  higherTimeframeTrend: string;
  keyLevels: {
    pdh: number | null;
    pdl: number | null;
    pwh: number | null;
    pwl: number | null;
    vwap: number | null;
  };
  liquiditySummary: string[];
  structureSummary: string[];
  activeZonesSummary: string[];
  strategySignalsSummary: string[];
  scenarios: {
    bullish: ScenarioPlan;
    bearish: ScenarioPlan;
    neutral: ScenarioPlan;
  };
  generatedAt: number;
}

export interface CopilotCitation {
  instrument: string;
  timeframe: string;
  timestamp: number;
  event: string;
}

export interface AiCopilotRequest {
  sessionId?: string;
  instrument: string;
  timeframe: string;
  question: string;
}

export interface AiCopilotResponse {
  sessionId: string;
  answer: string;
  citations: CopilotCitation[];
  usedFallback: boolean;
  provider: string;
  model: string;
  disclaimer: string;
  timestamp: number;
}

export interface AiAuditLogEntry {
  id: string;
  timestamp: number;
  instrument: string;
  timeframe: string;
  action: 'SUMMARY' | 'COPILOT';
  usedFallback: boolean;
  validationPassed: boolean;
  latencyMs: number;
}
