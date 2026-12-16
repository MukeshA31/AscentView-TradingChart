import crypto from 'crypto';
import { isDatabasePersistenceEnabled, safePersistQuery, safePersistWrite, withDbTransaction } from '../persistence/pg-repository.service';
import { CustomStrategyDefinition, UnifiedBacktestReport } from './strategy-v2.types';
import { OptimizationResult } from './optimization-v2.service';

const customStrategiesMem = new Map<string, CustomStrategyDefinition>();
const runsMem = new Map<string, UnifiedBacktestReport>();
const optimizationsMem = new Map<string, OptimizationResult & { userId: string; tenantId: string }>();

let tablesEnsured = false;

export async function ensureStrategyV2Tables(): Promise<void> {
  if (tablesEnsured || !isDatabasePersistenceEnabled()) return;
  await withDbTransaction(async client => {
    await client.query(`
      CREATE TABLE IF NOT EXISTS strategy_v2_custom (
        id VARCHAR(128) PRIMARY KEY,
        version INT NOT NULL,
        user_id VARCHAR(128) NOT NULL,
        tenant_id VARCHAR(128) NOT NULL,
        name VARCHAR(255) NOT NULL,
        definition_json JSONB NOT NULL,
        created_at BIGINT NOT NULL,
        updated_at BIGINT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS strategy_v2_runs (
        run_id VARCHAR(128) PRIMARY KEY,
        strategy_id VARCHAR(128) NOT NULL,
        user_id VARCHAR(128) NOT NULL,
        tenant_id VARCHAR(128) NOT NULL,
        instrument VARCHAR(64) NOT NULL,
        report_json JSONB NOT NULL,
        completed_at BIGINT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS strategy_v2_optimizations (
        optimization_id VARCHAR(128) PRIMARY KEY,
        strategy_id VARCHAR(128) NOT NULL,
        user_id VARCHAR(128) NOT NULL,
        tenant_id VARCHAR(128) NOT NULL,
        result_json JSONB NOT NULL,
        created_at BIGINT NOT NULL
      );
    `);
  });
  tablesEnsured = true;
}

export async function saveCustomStrategy(def: CustomStrategyDefinition): Promise<CustomStrategyDefinition> {
  const existing = customStrategiesMem.get(def.id);
  const record: CustomStrategyDefinition = {
    ...def,
    id: def.id || `cstrat_${crypto.randomUUID().slice(0, 12)}`,
    version: existing ? existing.version + 1 : (def.version || 1),
    createdAt: existing?.createdAt ?? def.createdAt ?? Date.now(),
    updatedAt: Date.now()
  };
  customStrategiesMem.set(record.id, record);

  if (isDatabasePersistenceEnabled()) {
    await ensureStrategyV2Tables();
    await safePersistWrite(
      `INSERT INTO strategy_v2_custom (id, version, user_id, tenant_id, name, definition_json, created_at, updated_at)
       VALUES ($1,$2,$3,$4,$5,$6::jsonb,$7,$8)
       ON CONFLICT (id) DO UPDATE SET
         version = EXCLUDED.version, name = EXCLUDED.name, definition_json = EXCLUDED.definition_json, updated_at = EXCLUDED.updated_at`,
      [record.id, record.version, record.userId, record.tenantId, record.name, JSON.stringify(record), record.createdAt, record.updatedAt]
    );
  }
  return record;
}

export async function listCustomStrategiesForUser(userId: string, tenantId: string): Promise<CustomStrategyDefinition[]> {
  if (isDatabasePersistenceEnabled()) {
    await ensureStrategyV2Tables();
    const res = await safePersistQuery<{ definition_json: CustomStrategyDefinition }>(
      `SELECT definition_json FROM strategy_v2_custom WHERE user_id = $1 AND tenant_id = $2 ORDER BY updated_at DESC`,
      [userId, tenantId]
    );
    if (res) {
      return res.map(r => r.definition_json);
    }
  }
  return Array.from(customStrategiesMem.values())
    .filter(s => s.userId === userId && s.tenantId === tenantId)
    .sort((a, b) => b.updatedAt - a.updatedAt);
}

export function getCustomStrategyById(id: string): CustomStrategyDefinition | undefined {
  return customStrategiesMem.get(id);
}

export async function saveBacktestRun(report: UnifiedBacktestReport, userId: string, tenantId: string): Promise<void> {
  const stored: UnifiedBacktestReport = { ...report, userId, tenantId };
  runsMem.set(report.runId, stored);

  if (isDatabasePersistenceEnabled()) {
    await ensureStrategyV2Tables();
    // Strip large candle array for compact DB storage if > 200 bars, keep full metrics & trades
    const compact = { ...stored, candles: stored.candles?.slice(-120) };
    await safePersistWrite(
      `INSERT INTO strategy_v2_runs (run_id, strategy_id, user_id, tenant_id, instrument, report_json, completed_at)
       VALUES ($1,$2,$3,$4,$5,$6::jsonb,$7)
       ON CONFLICT (run_id) DO UPDATE SET report_json = EXCLUDED.report_json`,
      [stored.runId, stored.strategyId, userId, tenantId, stored.instrument, JSON.stringify(compact), stored.completedAt]
    );
  }
}

export async function listBacktestRunsForUser(userId: string, tenantId: string): Promise<UnifiedBacktestReport[]> {
  if (isDatabasePersistenceEnabled()) {
    await ensureStrategyV2Tables();
    const res = await safePersistQuery<{ report_json: UnifiedBacktestReport }>(
      `SELECT report_json FROM strategy_v2_runs WHERE user_id = $1 AND tenant_id = $2 ORDER BY completed_at DESC LIMIT 50`,
      [userId, tenantId]
    );
    if (res) {
      return res.map(r => r.report_json);
    }
  }
  return Array.from(runsMem.values())
    .filter(r => r.userId === userId && r.tenantId === tenantId)
    .sort((a, b) => b.completedAt - a.completedAt);
}

export async function getBacktestRunOwned(runId: string, userId: string, tenantId: string): Promise<UnifiedBacktestReport | 'FORBIDDEN' | null> {
  const mem = runsMem.get(runId);
  if (mem) {
    if (mem.userId !== userId || mem.tenantId !== tenantId) return 'FORBIDDEN';
    return mem;
  }
  if (isDatabasePersistenceEnabled()) {
    await ensureStrategyV2Tables();
    const res = await safePersistQuery<{ user_id: string; tenant_id: string; report_json: UnifiedBacktestReport }>(
      `SELECT user_id, tenant_id, report_json FROM strategy_v2_runs WHERE run_id = $1`,
      [runId]
    );
    const row = res?.[0];
    if (!row) return null;
    if (row.user_id !== userId || row.tenant_id !== tenantId) return 'FORBIDDEN';
    return row.report_json;
  }
  return null;
}

export async function saveOptimizationResult(res: OptimizationResult, userId: string, tenantId: string): Promise<void> {
  optimizationsMem.set(res.optimizationId, { ...res, userId, tenantId });
  if (isDatabasePersistenceEnabled()) {
    await ensureStrategyV2Tables();
    await safePersistWrite(
      `INSERT INTO strategy_v2_optimizations (optimization_id, strategy_id, user_id, tenant_id, result_json, created_at)
       VALUES ($1,$2,$3,$4,$5::jsonb,$6)
       ON CONFLICT (optimization_id) DO UPDATE SET result_json = EXCLUDED.result_json`,
      [res.optimizationId, res.strategyId, userId, tenantId, JSON.stringify(res), Date.now()]
    );
  }
}

export function clearStrategyV2StoreForTests(): void {
  customStrategiesMem.clear();
  runsMem.clear();
  optimizationsMem.clear();
}
