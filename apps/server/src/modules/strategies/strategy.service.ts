import crypto from 'crypto';
import fs from 'fs';
import path from 'path';

export type StrategyType = 'ai-generated' | 'rule-based' | 'indicator-based';
export type StrategyStatus =
  | 'DRAFT'
  | 'PRIVATE'
  | 'PENDING_REVIEW'
  | 'APPROVED'
  | 'REJECTED'
  | 'PUBLISHED'
  | 'UNPUBLISHED'
  | 'ARCHIVED';

export interface StrategyEvaluationFlag {
  severity: 'warning' | 'critical';
  code: string;
  message: string;
}

export interface StrategyBacktestSummary {
  totalTrades: number;
  winningTrades: number;
  losingTrades: number;
  winRate: number;
  netProfitLoss: number;
  returnPct: number;
  maxDrawdownPct: number;
  profitFactor: number;
  avgWin: number;
  avgLoss: number;
  sharpeRatio?: number;
  period: string;
  instrument: string;
  timeframe: string;
  dataSource: string;
}

export interface TradingStrategyRecord {
  id: string;
  ownerId: string;
  creatorName: string;
  creatorType: 'admin' | 'user';
  strategyType: StrategyType;
  name: string;
  description: string;
  supportedSymbols: string[];
  supportedTimeframes: string[];
  entryConditions: string[];
  exitConditions: string[];
  indicatorsUsed: string[];
  stopLossConfig: string;
  takeProfitConfig: string;
  riskRewardRatio: string;
  positionSizingMethod: string;
  riskPerTradePct?: number;
  parameters: Record<string, any>;
  status: StrategyStatus;
  version: number;
  aiMetadata?: {
    model?: string;
    promptSummary?: string;
    configVersion?: string;
  };
  backtestSummary?: StrategyBacktestSummary;
  evaluationFlags: StrategyEvaluationFlag[];
  liveExecutionEnabled: false;
  approvedByAdminId?: string;
  publishedAt?: number;
  rejectionReason?: string;
  createdAt: number;
  updatedAt: number;
}

const DATA_DIR = path.resolve(process.cwd(), 'data');
const STRATEGIES_PATH = path.join(DATA_DIR, 'strategies.json');

let strategiesStore: TradingStrategyRecord[] = loadStrategies();

function loadStrategies(): TradingStrategyRecord[] {
  if (process.env.NODE_ENV === 'test') return [];
  try {
    if (!fs.existsSync(STRATEGIES_PATH)) return [];
    const parsed = JSON.parse(fs.readFileSync(STRATEGIES_PATH, 'utf8'));
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function persistStrategies(): void {
  if (process.env.NODE_ENV === 'test') return;
  try {
    if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
    fs.writeFileSync(STRATEGIES_PATH, JSON.stringify(strategiesStore, null, 2), 'utf8');
  } catch {
    // Non-fatal
  }
}

export function resetStrategiesForTest(): void {
  strategiesStore = [];
}

export function evaluateStrategyRisks(s: Partial<TradingStrategyRecord>): StrategyEvaluationFlag[] {
  const flags: StrategyEvaluationFlag[] = [];

  if (!s.stopLossConfig || s.stopLossConfig.trim().toLowerCase() === 'none') {
    flags.push({
      severity: 'critical',
      code: 'MISSING_STOP_LOSS',
      message: 'Missing stop-loss configuration.',
    });
  }
  if (!Array.isArray(s.exitConditions) || s.exitConditions.length === 0) {
    flags.push({
      severity: 'critical',
      code: 'UNDEFINED_EXIT',
      message: 'No explicit exit conditions defined.',
    });
  }
  if (typeof s.riskPerTradePct === 'number' && s.riskPerTradePct > 5) {
    flags.push({
      severity: 'warning',
      code: 'EXCESSIVE_POSITION_SIZE',
      message: `Risk per trade (${s.riskPerTradePct}%) exceeds recommended 5% threshold.`,
    });
  }
  if (s.backtestSummary) {
    if (s.backtestSummary.maxDrawdownPct > 25) {
      flags.push({
        severity: 'warning',
        code: 'HIGH_DRAWDOWN',
        message: `Maximum drawdown (${s.backtestSummary.maxDrawdownPct}%) exceeds 25%.`,
      });
    }
    if (s.backtestSummary.totalTrades < 10) {
      flags.push({
        severity: 'warning',
        code: 'INSUFFICIENT_DATA',
        message: `Low sample size (${s.backtestSummary.totalTrades} trades); results may not be statistically significant.`,
      });
    }
  }
  return flags;
}

export function createStrategy(
  input: Omit<
    TradingStrategyRecord,
    'id' | 'version' | 'evaluationFlags' | 'liveExecutionEnabled' | 'createdAt' | 'updatedAt'
  >
): TradingStrategyRecord {
  const now = Date.now();
  const record: TradingStrategyRecord = {
    ...input,
    id: `strat_${now}_${crypto.randomBytes(3).toString('hex')}`,
    version: 1,
    status: input.status || 'PRIVATE',
    evaluationFlags: evaluateStrategyRisks(input),
    liveExecutionEnabled: false,
    createdAt: now,
    updatedAt: now,
  };
  strategiesStore.push(record);
  persistStrategies();
  return record;
}

export function listStrategiesForUser(userId: string): TradingStrategyRecord[] {
  return strategiesStore.filter(
    s => s.ownerId === userId || s.status === 'PUBLISHED'
  );
}

export function listAllStrategiesForAdmin(filters?: {
  status?: string;
  strategyType?: string;
  creatorType?: string;
  q?: string;
}): TradingStrategyRecord[] {
  const q = (filters?.q || '').trim().toLowerCase();
  return strategiesStore
    .filter(s => {
      if (filters?.status && s.status !== filters.status) return false;
      if (filters?.strategyType && s.strategyType !== filters.strategyType) return false;
      if (filters?.creatorType && s.creatorType !== filters.creatorType) return false;
      if (q) {
        const hay = `${s.name} ${s.description} ${s.creatorName} ${s.id}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    })
    .sort((a, b) => b.updatedAt - a.updatedAt);
}

export function getStrategyById(id: string): TradingStrategyRecord | undefined {
  return strategiesStore.find(s => s.id === id);
}

export function updateStrategyStatus(
  id: string,
  newStatus: StrategyStatus,
  adminId: string,
  reason?: string
): TradingStrategyRecord | null {
  const s = strategiesStore.find(item => item.id === id);
  if (!s) return null;
  s.status = newStatus;
  s.updatedAt = Date.now();
  if (newStatus === 'APPROVED' || newStatus === 'PUBLISHED') {
    s.approvedByAdminId = adminId;
    if (newStatus === 'PUBLISHED') s.publishedAt = Date.now();
    s.rejectionReason = undefined;
  } else if (newStatus === 'REJECTED') {
    s.rejectionReason = reason || 'Rejected by administrator';
  }
  s.evaluationFlags = evaluateStrategyRisks(s);
  persistStrategies();
  return s;
}

export function getStrategyCountForUser(userId: string): number {
  return strategiesStore.filter(s => s.ownerId === userId).length;
}
