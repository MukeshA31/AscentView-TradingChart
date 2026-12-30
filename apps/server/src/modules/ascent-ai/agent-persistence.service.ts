import crypto from 'crypto';
import {
  AgentChatSession,
  AgentSessionMessage,
  AscentAgentSettings,
  AscentAgentTask,
  AscentAIDecision,
  AscentModelFamily,
  EpisodicMemoryRecord,
  FeatureSnapshotRecord,
  LearningEventRecord,
  MemoryDocumentRecord,
  ModelRegistryEntry,
  PostTradeReviewRecord,
  ResearchHypothesisRecord,
  TrainingJobRecord
} from './ascent-ai.types';
import {
  isDatabasePersistenceEnabled,
  safePersistQuery,
  safePersistWrite,
  withDbTransaction
} from '../persistence/pg-repository.service';
import { config } from '../../config';

function runBg(promise: Promise<unknown>): void {
  promise.catch(err => {
    if (process.env.NODE_ENV !== 'test') {
      console.warn('[AscentAI Persistence]', err?.message ?? err);
    }
  });
}

// In-memory store synced with PostgreSQL (used directly during isolated Jest runs or runtime read-through)
const settingsStore = new Map<string, AscentAgentSettings>();
const sessionsStore = new Map<string, AgentChatSession>();
const tasksStore = new Map<string, AscentAgentTask>();
const decisionsStore = new Map<string, AscentAIDecision & { tenantId: string; userId: string }>();
const auditLogsStore: Array<{
  id: string;
  tenantId: string;
  userId: string;
  eventType: string;
  severity: string;
  summary: string;
  metadata: Record<string, unknown>;
  createdAt: number;
}> = [];
const memoryDocsStore = new Map<string, MemoryDocumentRecord>();
const memoryChunksStore = new Map<
  string,
  Array<{ id: string; documentId: string; tenantId: string; chunkIndex: number; chunkText: string; embedding: number[] }>
>();
const episodicStore: EpisodicMemoryRecord[] = [];
const proceduralStore: Array<{
  id: string;
  tenantId: string;
  name: string;
  version: number;
  category: string;
  ruleText: string;
  approvedBy: string;
  active: boolean;
  createdAt: number;
}> = [
  {
    id: 'proc_risk_gate',
    tenantId: 'global',
    name: 'Deterministic Risk Gate Invariant',
    version: 1,
    category: 'RISK_POLICY',
    ruleText: 'All simulated trade proposals must pass deterministic risk-manager validation before order creation.',
    approvedBy: 'system',
    active: true,
    createdAt: Date.now()
  },
  {
    id: 'proc_live_disabled',
    tenantId: 'global',
    name: 'Live-Money Execution Lock',
    version: 1,
    category: 'SECURITY',
    ruleText: 'Live broker execution is permanently disabled. Only Paper Trading mode is permitted after explicit user activation.',
    approvedBy: 'system',
    active: true,
    createdAt: Date.now()
  },
  {
    id: 'proc_score_vs_prob',
    tenantId: 'global',
    name: 'Score vs Probability Distinction',
    version: 1,
    category: 'ANALYTICAL',
    ruleText: 'Setup scores (0-100) are heuristic rankings and must never be reported as calibrated ML win probabilities.',
    approvedBy: 'system',
    active: true,
    createdAt: Date.now()
  }
];
const snapshotsStore = new Map<string, FeatureSnapshotRecord>();
const learningEventsStore = new Map<string, LearningEventRecord>();
const datasetVersionsStore: Array<{
  id: string;
  name: string;
  version: string;
  featureSchemaVersion: string;
  rowCount: number;
  checksum: string;
  parquetPath: string;
  classDistribution: Record<string, number>;
  dataSources: string[];
  createdAt: number;
}> = [];
const trainingJobsStore = new Map<string, TrainingJobRecord>();
const modelRegistryStore = new Map<string, ModelRegistryEntry>();
const modelPromotionsStore: Array<{
  id: string;
  modelFamily: AscentModelFamily;
  fromModelId?: string;
  toModelId: string;
  action: 'PROMOTE' | 'REJECT' | 'ROLLBACK';
  reason: string;
  actorUserId: string;
  createdAt: number;
}> = [];
const driftReportsStore: Array<{
  id: string;
  modelId: string;
  modelFamily: AscentModelFamily;
  psiMax: number;
  driftDetected: boolean;
  featurePsi: Record<string, number>;
  sampleCount: number;
  createdAt: number;
}> = [];
const hypothesesStore = new Map<string, ResearchHypothesisRecord>();
const postTradeReviewsStore: PostTradeReviewRecord[] = [];
const activeCustomRuleTexts = new Set<string>();

export function clearAscentAiMemoryForTests(): void {
  settingsStore.clear();
  sessionsStore.clear();
  tasksStore.clear();
  decisionsStore.clear();
  auditLogsStore.length = 0;
  memoryDocsStore.clear();
  memoryChunksStore.clear();
  episodicStore.length = 0;
  snapshotsStore.clear();
  learningEventsStore.clear();
  datasetVersionsStore.length = 0;
  trainingJobsStore.clear();
  modelRegistryStore.clear();
  modelPromotionsStore.length = 0;
  driftReportsStore.length = 0;
  hypothesesStore.clear();
  postTradeReviewsStore.length = 0;
  activeCustomRuleTexts.clear();
}

export const AscentAiPersistence = {
  recordAuditLog(entry: {
    tenantId: string;
    userId: string;
    eventType: string;
    severity?: 'INFO' | 'WARNING' | 'CRITICAL';
    summary: string;
    metadata?: Record<string, unknown>;
  }): void {
    const rec = {
      id: `aiaud_${crypto.randomUUID().slice(0, 10)}`,
      tenantId: entry.tenantId,
      userId: entry.userId,
      eventType: entry.eventType,
      severity: entry.severity ?? 'INFO',
      summary: entry.summary,
      metadata: entry.metadata ?? {},
      createdAt: Date.now()
    };
    auditLogsStore.unshift(rec);
    if (auditLogsStore.length > 500) auditLogsStore.length = 500;
    if (isDatabasePersistenceEnabled()) {
      runBg(
        safePersistWrite(
          `INSERT INTO ai_agent_audit_logs (id, tenant_id, user_id, event_type, severity, summary, metadata_json, created_at)
           VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb,$8)`,
          [rec.id, rec.tenantId, rec.userId, rec.eventType, rec.severity, rec.summary, JSON.stringify(rec.metadata), rec.createdAt]
        )
      );
    }
  },

  listAuditLogs(tenantId: string, limit = 80) {
    return auditLogsStore.filter(a => a.tenantId === tenantId || a.tenantId === 'global').slice(0, limit);
  },

  async getSettings(tenantId: string, userId: string): Promise<AscentAgentSettings> {
    const key = `${tenantId}:${userId}`;
    const mem = settingsStore.get(key);
    if (mem) return mem;

    if (isDatabasePersistenceEnabled()) {
      const rows = await safePersistQuery<any>(
        `SELECT * FROM ai_agent_settings WHERE tenant_id = $1 AND user_id = $2`,
        [tenantId, userId]
      );
      if (rows[0]) {
        const r = rows[0];
        const hydrated: AscentAgentSettings = {
          id: r.id,
          tenantId: r.tenant_id,
          userId: r.user_id,
          operatingMode: r.operating_mode,
          killSwitchActive: Boolean(r.kill_switch_active),
          automationRunning: Boolean(r.automation_running),
          paperExecutionEnabled: Boolean(r.paper_execution_enabled),
          liveExecutionEnabled: false,
          selfLearningEnabled: Boolean(r.self_learning_enabled),
          autoRetrainEnabled: Boolean(r.auto_retrain_enabled),
          autoModelPromotionEnabled: Boolean(r.auto_model_promotion_enabled),
          thinkingMode: r.thinking_mode === 'deep' ? 'deep' : 'fast',
          allowedMarkets: r.allowed_markets_json ?? ['indian', 'crypto', 'forex'],
          allowedStrategies: r.allowed_strategies_json ?? [],
          allowedTimeframes: r.allowed_timeframes_json ?? ['5m', '15m', '1h', '4h', '1D'],
          maxDailyTrades: Number(r.max_daily_trades ?? 6),
          scanIntervalSec: Number(r.scan_interval_sec ?? 300),
          minNewLabelsForRetrain: Number(r.min_new_labels_for_retrain ?? 500),
          updatedAt: Number(r.updated_at)
        };
        settingsStore.set(key, hydrated);
        return hydrated;
      }
    }

    const def: AscentAgentSettings = {
      id: `aiset_${crypto.randomUUID().slice(0, 10)}`,
      tenantId,
      userId,
      operatingMode: 'ASSISTANT',
      killSwitchActive: false,
      automationRunning: false,
      paperExecutionEnabled: config.ascentAi.paperExecutionEnabled,
      liveExecutionEnabled: false,
      selfLearningEnabled: config.ascentAi.selfLearningEnabled,
      autoRetrainEnabled: config.ascentAi.autoRetrainEnabled,
      autoModelPromotionEnabled: config.ascentAi.autoModelPromotionEnabled,
      thinkingMode: 'fast',
      allowedMarkets: ['indian', 'crypto', 'forex'],
      allowedStrategies: [
        'RSI2_MEAN_REVERSION',
        'VWAP_BOLLINGER_REVERSION',
        'LIQUIDITY_SWEEP_OB_REVERSAL',
        'TREND_PULLBACK',
        'BREAKOUT_TREND_FOLLOWING'
      ],
      allowedTimeframes: ['5m', '15m', '1h', '4h', '1D'],
      maxDailyTrades: 6,
      scanIntervalSec: 300,
      minNewLabelsForRetrain: config.ascentAi.minNewLabelsForRetrain,
      updatedAt: Date.now()
    };
    settingsStore.set(key, def);
    await this.saveSettings(def);
    return def;
  },

  async saveSettings(settings: AscentAgentSettings): Promise<AscentAgentSettings> {
    // Hard enforce live execution disabled
    settings.liveExecutionEnabled = false;
    settings.updatedAt = Date.now();
    settingsStore.set(`${settings.tenantId}:${settings.userId}`, settings);
    if (isDatabasePersistenceEnabled()) {
      await safePersistWrite(
        `INSERT INTO ai_agent_settings (
          id, tenant_id, user_id, operating_mode, kill_switch_active, automation_running,
          paper_execution_enabled, live_execution_enabled, self_learning_enabled,
          auto_retrain_enabled, auto_model_promotion_enabled, thinking_mode,
          allowed_markets_json, allowed_strategies_json, allowed_timeframes_json,
          max_daily_trades, scan_interval_sec, min_new_labels_for_retrain, updated_at
        ) VALUES ($1,$2,$3,$4,$5,$6,$7,FALSE,$8,$9,$10,$11,$12::jsonb,$13::jsonb,$14::jsonb,$15,$16,$17,$18)
        ON CONFLICT (tenant_id, user_id) DO UPDATE SET
          operating_mode = EXCLUDED.operating_mode,
          kill_switch_active = EXCLUDED.kill_switch_active,
          automation_running = EXCLUDED.automation_running,
          paper_execution_enabled = EXCLUDED.paper_execution_enabled,
          live_execution_enabled = FALSE,
          self_learning_enabled = EXCLUDED.self_learning_enabled,
          auto_retrain_enabled = EXCLUDED.auto_retrain_enabled,
          auto_model_promotion_enabled = EXCLUDED.auto_model_promotion_enabled,
          thinking_mode = EXCLUDED.thinking_mode,
          allowed_markets_json = EXCLUDED.allowed_markets_json,
          allowed_strategies_json = EXCLUDED.allowed_strategies_json,
          allowed_timeframes_json = EXCLUDED.allowed_timeframes_json,
          max_daily_trades = EXCLUDED.max_daily_trades,
          scan_interval_sec = EXCLUDED.scan_interval_sec,
          min_new_labels_for_retrain = EXCLUDED.min_new_labels_for_retrain,
          updated_at = EXCLUDED.updated_at`,
        [
          settings.id,
          settings.tenantId,
          settings.userId,
          settings.operatingMode,
          settings.killSwitchActive,
          settings.automationRunning,
          settings.paperExecutionEnabled,
          settings.selfLearningEnabled,
          settings.autoRetrainEnabled,
          settings.autoModelPromotionEnabled,
          settings.thinkingMode,
          JSON.stringify(settings.allowedMarkets),
          JSON.stringify(settings.allowedStrategies),
          JSON.stringify(settings.allowedTimeframes),
          settings.maxDailyTrades,
          settings.scanIntervalSec,
          settings.minNewLabelsForRetrain,
          settings.updatedAt
        ]
      );
    }
    return settings;
  },

  async saveSessionMessage(
    sessionMeta: { id: string; tenantId: string; userId: string; title: string; agentType: any; instrument: string; timeframe: string },
    msg: AgentSessionMessage
  ): Promise<AgentChatSession> {
    let session = sessionsStore.get(sessionMeta.id);
    const now = Date.now();
    if (!session) {
      session = { ...sessionMeta, messages: [], createdAt: now, updatedAt: now };
      sessionsStore.set(sessionMeta.id, session);
    }
    session.messages.push(msg);
    session.updatedAt = now;

    if (isDatabasePersistenceEnabled()) {
      await withDbTransaction(async client => {
        await client.query(
          `INSERT INTO ai_agent_sessions (id, tenant_id, user_id, title, agent_type, instrument, timeframe, created_at, updated_at)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
           ON CONFLICT (id) DO UPDATE SET updated_at = EXCLUDED.updated_at`,
          [session!.id, session!.tenantId, session!.userId, session!.title, session!.agentType, session!.instrument, session!.timeframe, session!.createdAt, session!.updatedAt]
        );
        await client.query(
          `INSERT INTO ai_agent_messages (id, session_id, role, content, citations_json, tools_used_json, decision_id, model_name, latency_ms, created_at)
           VALUES ($1,$2,$3,$4,$5::jsonb,$6::jsonb,$7,$8,$9,$10)`,
          [
            msg.id,
            msg.sessionId,
            msg.role,
            msg.content,
            JSON.stringify(msg.citations),
            JSON.stringify(msg.toolsUsed),
            msg.decisionId ?? null,
            msg.modelName ?? null,
            msg.latencyMs ?? null,
            msg.createdAt
          ]
        );
      });
    }
    return session;
  },

  async listSessions(tenantId: string, userId: string): Promise<AgentChatSession[]> {
    const local = [...sessionsStore.values()]
      .filter(s => s.tenantId === tenantId && s.userId === userId)
      .sort((a, b) => b.updatedAt - a.updatedAt);
    if (local.length > 0 || !isDatabasePersistenceEnabled()) return local;

    const sessRows = await safePersistQuery<any>(
      `SELECT * FROM ai_agent_sessions WHERE tenant_id = $1 AND user_id = $2 ORDER BY updated_at DESC LIMIT 20`,
      [tenantId, userId]
    );
    const results: AgentChatSession[] = [];
    for (const sr of sessRows) {
      const msgRows = await safePersistQuery<any>(
        `SELECT * FROM ai_agent_messages WHERE session_id = $1 ORDER BY created_at ASC`,
        [sr.id]
      );
      const s: AgentChatSession = {
        id: sr.id,
        tenantId: sr.tenant_id,
        userId: sr.user_id,
        title: sr.title,
        agentType: sr.agent_type,
        instrument: sr.instrument,
        timeframe: sr.timeframe,
        createdAt: Number(sr.created_at),
        updatedAt: Number(sr.updated_at),
        messages: msgRows.map(m => ({
          id: m.id,
          sessionId: m.session_id,
          role: m.role,
          content: m.content,
          citations: m.citations_json ?? [],
          toolsUsed: m.tools_used_json ?? [],
          decisionId: m.decision_id ?? undefined,
          modelName: m.model_name ?? undefined,
          latencyMs: m.latency_ms ?? undefined,
          createdAt: Number(m.created_at)
        }))
      };
      sessionsStore.set(s.id, s);
      results.push(s);
    }
    return results;
  },

  saveTask(task: AscentAgentTask): void {
    tasksStore.set(task.id, task);
    if (isDatabasePersistenceEnabled()) {
      runBg(
        withDbTransaction(async client => {
          await client.query(
            `INSERT INTO ai_agent_tasks (id, tenant_id, user_id, agent_type, state, objective, instrument, timeframe, allowed_tools_json, max_tool_calls, deadline_ms, output_json, error_text, metrics_json, created_at, updated_at)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9::jsonb,$10,$11,$12::jsonb,$13,$14::jsonb,$15,$16)
             ON CONFLICT (id) DO UPDATE SET
               state = EXCLUDED.state,
               output_json = EXCLUDED.output_json,
               error_text = EXCLUDED.error_text,
               metrics_json = EXCLUDED.metrics_json,
               updated_at = EXCLUDED.updated_at`,
            [
              task.id,
              task.tenantId,
              task.userId,
              task.agentType,
              task.state,
              task.objective,
              task.instrument ?? null,
              task.timeframe ?? null,
              JSON.stringify(task.allowedTools),
              task.maxToolCalls,
              task.deadlineMs,
              JSON.stringify({ decision: task.decision ?? null, answer: task.answer ?? null }),
              task.error ?? null,
              JSON.stringify(task.metrics ?? null),
              task.createdAt,
              task.updatedAt
            ]
          );
          for (const tc of task.toolCalls) {
            await client.query(
              `INSERT INTO ai_agent_tool_calls (id, task_id, tool_name, args_json, result_summary, status, duration_ms, created_at)
               VALUES ($1,$2,$3,$4::jsonb,$5,$6,$7,$8) ON CONFLICT (id) DO NOTHING`,
              [tc.id, tc.taskId, tc.toolName, JSON.stringify(tc.args), tc.resultSummary, tc.status, tc.durationMs, tc.createdAt]
            );
          }
        })
      );
    }
  },

  getTask(id: string): AscentAgentTask | undefined {
    return tasksStore.get(id);
  },

  listTasks(tenantId: string, userId: string): AscentAgentTask[] {
    return [...tasksStore.values()]
      .filter(t => t.tenantId === tenantId && t.userId === userId)
      .sort((a, b) => b.createdAt - a.createdAt)
      .slice(0, 50);
  },

  saveDecision(decision: AscentAIDecision, tenantId: string, userId: string): void {
    decisionsStore.set(decision.decisionId, { ...decision, tenantId, userId });
    if (isDatabasePersistenceEnabled()) {
      runBg(
        safePersistWrite(
          `INSERT INTO ai_agent_decisions (decision_id, tenant_id, user_id, instrument, asset_class, timeframe, action, strategy_id, setup_score, ml_probability, risk_status, payload_json, created_at)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12::jsonb,$13)
           ON CONFLICT (decision_id) DO NOTHING`,
          [
            decision.decisionId,
            tenantId,
            userId,
            decision.instrument,
            decision.assetClass,
            decision.timeframe,
            decision.action,
            decision.strategyId,
            decision.setupScore,
            decision.prediction.probability,
            decision.riskStatus,
            JSON.stringify(decision),
            Date.now()
          ]
        )
      );
    }
  },

  listDecisions(tenantId: string, userId: string): AscentAIDecision[] {
    return [...decisionsStore.values()]
      .filter(d => d.tenantId === tenantId && d.userId === userId)
      .sort((a, b) => Date.parse(b.evaluatedAt) - Date.parse(a.evaluatedAt))
      .slice(0, 50);
  },

  getDecision(id: string): (AscentAIDecision & { tenantId: string; userId: string }) | undefined {
    return decisionsStore.get(id);
  },

  // Memory persistence helpers
  async saveMemoryDocument(
    doc: MemoryDocumentRecord,
    chunks: Array<{ id: string; documentId: string; tenantId: string; chunkIndex: number; chunkText: string; embedding: number[] }>
  ): Promise<MemoryDocumentRecord> {
    memoryDocsStore.set(doc.id, doc);
    memoryChunksStore.set(doc.id, chunks);
    if (isDatabasePersistenceEnabled()) {
      await withDbTransaction(async client => {
        await client.query(
          `INSERT INTO ai_memory_documents (id, tenant_id, user_id, title, category, version, content_hash, raw_content, chunk_count, created_at, updated_at)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
           ON CONFLICT (tenant_id, content_hash) DO UPDATE SET
             title = EXCLUDED.title,
             version = ai_memory_documents.version + 1,
             updated_at = EXCLUDED.updated_at`,
          [doc.id, doc.tenantId, doc.userId, doc.title, doc.category, doc.version, doc.contentHash, doc.rawContent, doc.chunkCount, doc.createdAt, doc.updatedAt]
        );
        for (const ch of chunks) {
          await client.query(
            `INSERT INTO ai_memory_chunks (id, document_id, tenant_id, chunk_index, chunk_text, embedding_json, created_at)
             VALUES ($1,$2,$3,$4,$5,$6::jsonb,$7) ON CONFLICT (id) DO NOTHING`,
            [ch.id, ch.documentId, ch.tenantId, ch.chunkIndex, ch.chunkText, JSON.stringify(ch.embedding), doc.createdAt]
          );
        }
      });
    }
    return doc;
  },

  async listMemoryDocuments(tenantId: string): Promise<MemoryDocumentRecord[]> {
    const local = [...memoryDocsStore.values()].filter(d => d.tenantId === tenantId);
    if (local.length > 0 || !isDatabasePersistenceEnabled()) return local;
    const rows = await safePersistQuery<any>(
      `SELECT * FROM ai_memory_documents WHERE tenant_id = $1 ORDER BY updated_at DESC`,
      [tenantId]
    );
    for (const r of rows) {
      const doc: MemoryDocumentRecord = {
        id: r.id,
        tenantId: r.tenant_id,
        userId: r.user_id,
        title: r.title,
        category: r.category,
        version: Number(r.version),
        contentHash: r.content_hash,
        rawContent: r.raw_content,
        chunkCount: Number(r.chunk_count),
        createdAt: Number(r.created_at),
        updatedAt: Number(r.updated_at)
      };
      memoryDocsStore.set(doc.id, doc);
      const chRows = await safePersistQuery<any>(
        `SELECT * FROM ai_memory_chunks WHERE document_id = $1 ORDER BY chunk_index ASC`,
        [doc.id]
      );
      memoryChunksStore.set(
        doc.id,
        chRows.map(c => ({
          id: c.id,
          documentId: c.document_id,
          tenantId: c.tenant_id,
          chunkIndex: Number(c.chunk_index),
          chunkText: c.chunk_text,
          embedding: Array.isArray(c.embedding_json) ? c.embedding_json : []
        }))
      );
    }
    return [...memoryDocsStore.values()].filter(d => d.tenantId === tenantId);
  },

  getAllChunksForTenant(tenantId: string) {
    const out: Array<{ id: string; documentId: string; chunkText: string; embedding: number[]; docTitle: string; category: string }> = [];
    for (const [docId, chunks] of memoryChunksStore.entries()) {
      const doc = memoryDocsStore.get(docId);
      if (!doc || doc.tenantId !== tenantId) continue;
      for (const ch of chunks) {
        out.push({
          id: ch.id,
          documentId: ch.documentId,
          chunkText: ch.chunkText,
          embedding: ch.embedding,
          docTitle: doc.title,
          category: doc.category
        });
      }
    }
    return out;
  },

  async deleteMemoryDocument(tenantId: string, docId: string): Promise<boolean> {
    const doc = memoryDocsStore.get(docId);
    if (doc && doc.tenantId !== tenantId) return false;
    memoryDocsStore.delete(docId);
    memoryChunksStore.delete(docId);
    if (isDatabasePersistenceEnabled()) {
      await safePersistWrite(`DELETE FROM ai_memory_documents WHERE id = $1 AND tenant_id = $2`, [docId, tenantId]);
    }
    return true;
  },

  saveEpisodicMemory(rec: EpisodicMemoryRecord): void {
    episodicStore.unshift(rec);
    if (episodicStore.length > 500) episodicStore.length = 500;
    if (isDatabasePersistenceEnabled()) {
      runBg(
        safePersistWrite(
          `INSERT INTO ai_episodic_memory (id, tenant_id, user_id, instrument, asset_class, timeframe, market_regime, strategy_id, outcome_type, mistake_category, lesson_text, evidence_count, promoted_generalization, payload_json, created_at)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14::jsonb,$15)`,
          [
            rec.id, rec.tenantId, rec.userId, rec.instrument, rec.assetClass, rec.timeframe,
            rec.marketRegime, rec.strategyId ?? null, rec.outcomeType, rec.mistakeCategory ?? null,
            rec.lessonText, rec.evidenceCount, rec.promotedGeneralization, JSON.stringify(rec.payload), rec.createdAt
          ]
        )
      );
    }
  },

  listEpisodicMemory(tenantId: string, instrument?: string): EpisodicMemoryRecord[] {
    return episodicStore.filter(e => e.tenantId === tenantId && (!instrument || e.instrument === instrument));
  },

  listProceduralRules(tenantId: string) {
    return proceduralStore.filter(r => r.active && (r.tenantId === 'global' || r.tenantId === tenantId));
  },

  // Learning & ML registry persistence
  saveFeatureSnapshot(snap: FeatureSnapshotRecord): void {
    snapshotsStore.set(snap.id, snap);
    if (isDatabasePersistenceEnabled()) {
      runBg(
        safePersistWrite(
          `INSERT INTO ai_feature_snapshots (id, tenant_id, instrument, asset_class, timeframe, strategy_id, strategy_version, market_regime, feature_schema_version, features_json, feature_availability_json, data_provider, data_quality, captured_at)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10::jsonb,$11::jsonb,$12,$13,$14) ON CONFLICT (id) DO NOTHING`,
          [
            snap.id, snap.tenantId, snap.instrument, snap.assetClass, snap.timeframe,
            snap.strategyId, snap.strategyVersion, snap.marketRegime, snap.featureSchemaVersion,
            JSON.stringify(snap.features), JSON.stringify(snap.featureAvailability), snap.dataProvider, snap.dataQuality, snap.capturedAt
          ]
        )
      );
    }
  },

  getFeatureSnapshot(id: string): FeatureSnapshotRecord | undefined {
    return snapshotsStore.get(id);
  },

  saveLearningEvent(evt: LearningEventRecord, inlineSnapshot?: FeatureSnapshotRecord): { inserted: boolean; event: LearningEventRecord } {
    for (const existing of learningEventsStore.values()) {
      if (existing.idempotencyKey === evt.idempotencyKey && existing.outcome) {
        return { inserted: false, event: existing };
      }
    }
    const snap = inlineSnapshot ?? snapshotsStore.get(evt.snapshotId);
    if (snap) snapshotsStore.set(snap.id, snap);
    learningEventsStore.set(evt.id, evt);
    if (isDatabasePersistenceEnabled()) {
      runBg(
        withDbTransaction(async client => {
          if (snap) {
            await client.query(
              `INSERT INTO ai_feature_snapshots (id, tenant_id, instrument, asset_class, timeframe, strategy_id, strategy_version, market_regime, feature_schema_version, features_json, feature_availability_json, data_provider, data_quality, captured_at)
               VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10::jsonb,$11::jsonb,$12,$13,$14) ON CONFLICT (id) DO NOTHING`,
              [
                snap.id, snap.tenantId, snap.instrument, snap.assetClass, snap.timeframe,
                snap.strategyId, snap.strategyVersion, snap.marketRegime, snap.featureSchemaVersion,
                JSON.stringify(snap.features), JSON.stringify(snap.featureAvailability), snap.dataProvider, snap.dataQuality, snap.capturedAt
              ]
            );
          }
          await client.query(
            `INSERT INTO ai_learning_events (id, idempotency_key, tenant_id, user_id, stage, instrument, asset_class, timeframe, strategy_id, strategy_version, snapshot_id, prediction_id, outcome_label_id, source_type, payload_json, created_at, updated_at)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15::jsonb,$16,$17)
             ON CONFLICT (idempotency_key) DO UPDATE SET
               stage = EXCLUDED.stage,
               outcome_label_id = EXCLUDED.outcome_label_id,
               payload_json = EXCLUDED.payload_json,
               updated_at = EXCLUDED.updated_at`,
            [
              evt.id, evt.idempotencyKey, evt.tenantId, evt.userId, evt.stage, evt.instrument, evt.assetClass,
              evt.timeframe, evt.strategyId, evt.strategyVersion, evt.snapshotId,
              evt.prediction?.id ?? null, evt.outcome?.id ?? null, evt.sourceType, JSON.stringify(evt), evt.createdAt, evt.updatedAt
            ]
          );
        })
      );
    }
    return { inserted: true, event: evt };
  },

  getLearningEvent(id: string): LearningEventRecord | undefined {
    return learningEventsStore.get(id);
  },

  listLearningEvents(tenantId?: string): LearningEventRecord[] {
    const all = [...learningEventsStore.values()].sort((a, b) => b.createdAt - a.createdAt);
    return tenantId ? all.filter(e => e.tenantId === tenantId) : all;
  },

  saveDatasetVersion(ds: {
    id: string;
    name: string;
    version: string;
    featureSchemaVersion: string;
    rowCount: number;
    checksum: string;
    parquetPath: string;
    classDistribution: Record<string, number>;
    dataSources: string[];
    createdAt: number;
  }): void {
    datasetVersionsStore.unshift(ds);
    if (isDatabasePersistenceEnabled()) {
      runBg(
        safePersistWrite(
          `INSERT INTO ai_dataset_versions (id, name, version, feature_schema_version, row_count, checksum, parquet_path, class_distribution_json, data_sources_json, created_at)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8::jsonb,$9::jsonb,$10)`,
          [ds.id, ds.name, ds.version, ds.featureSchemaVersion, ds.rowCount, ds.checksum, ds.parquetPath, JSON.stringify(ds.classDistribution), JSON.stringify(ds.dataSources), ds.createdAt]
        )
      );
    }
  },

  listDatasetVersions() {
    return [...datasetVersionsStore];
  },

  saveTrainingJob(job: TrainingJobRecord): void {
    trainingJobsStore.set(job.id, job);
    if (isDatabasePersistenceEnabled()) {
      runBg(
        safePersistWrite(
          `INSERT INTO ai_training_jobs (id, tenant_id, user_id, model_family, state, progress_pct, dataset_version_id, candidate_model_id, champion_model_id, logs_json, comparison_json, error_text, created_at, updated_at)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10::jsonb,$11::jsonb,$12,$13,$14)
           ON CONFLICT (id) DO UPDATE SET
             state = EXCLUDED.state, progress_pct = EXCLUDED.progress_pct,
             candidate_model_id = EXCLUDED.candidate_model_id, logs_json = EXCLUDED.logs_json,
             dataset_version_id = EXCLUDED.dataset_version_id,
               comparison_json = EXCLUDED.comparison_json, error_text = EXCLUDED.error_text, updated_at = EXCLUDED.updated_at
             WHERE ai_training_jobs.state NOT IN ('REJECTED','AWAITING_APPROVAL','FAILED','CANCELLED')
               AND EXCLUDED.progress_pct >= ai_training_jobs.progress_pct`,
          [
            job.id, job.tenantId, job.userId, job.modelFamily, job.state, job.progressPct,
            job.datasetVersionId ?? null, job.candidateModelId ?? null, job.championModelId ?? null,
            JSON.stringify(job.logs), JSON.stringify(job.comparison ?? null), job.error ?? null, job.createdAt, job.updatedAt
          ]
        )
      );
    }
  },

  getTrainingJob(id: string): TrainingJobRecord | undefined {
    return trainingJobsStore.get(id);
  },

  listTrainingJobs(tenantId: string): TrainingJobRecord[] {
    return [...trainingJobsStore.values()].filter(j => j.tenantId === tenantId).sort((a, b) => b.createdAt - a.createdAt);
  },

  saveModelRegistryEntry(entry: ModelRegistryEntry): void {
    modelRegistryStore.set(entry.id, entry);
    if (isDatabasePersistenceEnabled()) {
      runBg(
        safePersistWrite(
          `INSERT INTO ai_model_registry (id, model_family, algorithm, version, status, is_champion, dataset_version_id, feature_schema_version, artifact_path, artifact_size_bytes, training_duration_ms, prediction_latency_ms, metrics_json, leakage_checks_json, rejection_reason, created_at, updated_at)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13::jsonb,$14::jsonb,$15,$16,$17)
           ON CONFLICT (id) DO UPDATE SET status = EXCLUDED.status, is_champion = EXCLUDED.is_champion, rejection_reason = EXCLUDED.rejection_reason, updated_at = EXCLUDED.updated_at`,
          [
            entry.id, entry.modelFamily, entry.algorithm, entry.version, entry.status, entry.isChampion,
            entry.datasetVersionId ?? null, entry.featureSchemaVersion, entry.artifactPath, entry.artifactSizeBytes,
            entry.trainingDurationMs, entry.predictionLatencyMs, JSON.stringify({ ...entry.metrics, research: {
              instrument: entry.instrument, timeframe: entry.timeframe, training: entry.training,
              comparison: entry.comparison, evaluation: entry.evaluation, thresholdUsed: entry.thresholdUsed,
              baselineComparison: entry.baselineComparison, reliabilityBins: entry.reliabilityBins
            } }), JSON.stringify(entry.leakageChecks),
            entry.rejectionReason ?? null, entry.createdAt, entry.updatedAt
          ]
        )
      );
    }
  },

  getModelEntry(id: string): ModelRegistryEntry | undefined {
    return modelRegistryStore.get(id);
  },

  listModelEntries(family?: AscentModelFamily): ModelRegistryEntry[] {
    const all = [...modelRegistryStore.values()].sort((a, b) => b.createdAt - a.createdAt);
    return family ? all.filter(m => m.modelFamily === family) : all;
  },

  saveModelPromotion(rec: {
    id: string;
    modelFamily: AscentModelFamily;
    fromModelId?: string;
    toModelId: string;
    action: 'PROMOTE' | 'REJECT' | 'ROLLBACK';
    reason: string;
    actorUserId: string;
    createdAt: number;
  }): void {
    modelPromotionsStore.unshift(rec);
    if (isDatabasePersistenceEnabled()) {
      runBg(
        safePersistWrite(
          `INSERT INTO ai_model_promotions (id, model_family, from_model_id, to_model_id, action, reason, actor_user_id, created_at)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
          [rec.id, rec.modelFamily, rec.fromModelId ?? null, rec.toModelId, rec.action, rec.reason, rec.actorUserId, rec.createdAt]
        )
      );
    }
  },

  listModelPromotions() {
    return [...modelPromotionsStore];
  },

  saveDriftReport(rep: {
    id: string;
    modelId: string;
    modelFamily: AscentModelFamily;
    psiMax: number;
    driftDetected: boolean;
    featurePsi: Record<string, number>;
    sampleCount: number;
    createdAt: number;
  }): void {
    driftReportsStore.unshift(rep);
    if (isDatabasePersistenceEnabled()) {
      runBg(
        safePersistWrite(
          `INSERT INTO ai_model_drift_reports (id, model_id, model_family, psi_max, drift_detected, feature_psi_json, sample_count, created_at)
           VALUES ($1,$2,$3,$4,$5,$6::jsonb,$7,$8)`,
          [rep.id, rep.modelId, rep.modelFamily, rep.psiMax, rep.driftDetected, JSON.stringify(rep.featurePsi), rep.sampleCount, rep.createdAt]
        )
      );
    }
  },

  listDriftReports() {
    return [...driftReportsStore];
  },

  saveHypothesis(hyp: ResearchHypothesisRecord): void {
    hypothesesStore.set(hyp.id, hyp);
    if (isDatabasePersistenceEnabled()) {
      runBg(
        withDbTransaction(async client => {
          await client.query(
            `INSERT INTO ai_research_hypotheses (id, tenant_id, user_id, title, hypothesis_text, parent_strategy_id, parent_version, proposed_parameters_json, status, reason, created_at, updated_at)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8::jsonb,$9,$10,$11,$12)
             ON CONFLICT (id) DO UPDATE SET status = EXCLUDED.status, updated_at = EXCLUDED.updated_at`,
            [hyp.id, hyp.tenantId, hyp.userId, hyp.title, hyp.hypothesisText, hyp.parentStrategyId, hyp.parentVersion, JSON.stringify(hyp.proposedParameters), hyp.status, hyp.reason, hyp.createdAt, hyp.updatedAt]
          );
          if (hyp.experimentResult) {
            const er = hyp.experimentResult;
            await client.query(
              `INSERT INTO ai_strategy_experiments (id, hypothesis_id, tenant_id, instrument, timeframe, baseline_metrics_json, candidate_metrics_json, oos_passed, promoted_version, rejection_reason, created_at)
               VALUES ($1,$2,$3,$4,$5,$6::jsonb,$7::jsonb,$8,$9,$10,$11) ON CONFLICT (id) DO NOTHING`,
              [er.id, hyp.id, hyp.tenantId, er.instrument, er.timeframe, JSON.stringify(er.baselineMetrics), JSON.stringify(er.candidateMetrics), er.oosPassed, er.promotedVersion ?? null, er.rejectionReason ?? null, Date.now()]
            );
          }
        })
      );
    }
  },

  getHypothesis(id: string): ResearchHypothesisRecord | undefined {
    return hypothesesStore.get(id);
  },

  listHypotheses(tenantId: string): ResearchHypothesisRecord[] {
    return [...hypothesesStore.values()].filter(h => h.tenantId === tenantId).sort((a, b) => b.createdAt - a.createdAt);
  },

  savePostTradeReview(rev: PostTradeReviewRecord): void {
    postTradeReviewsStore.unshift(rev);
    if (isDatabasePersistenceEnabled()) {
      runBg(
        safePersistWrite(
          `INSERT INTO ai_post_trade_reviews (id, tenant_id, user_id, trade_id, instrument, strategy_id, realized_pnl, category, rules_followed, decision_quality, review_summary, hypothesis_suggested, created_at)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)`,
          [rev.id, rev.tenantId, rev.userId, rev.tradeId, rev.instrument, rev.strategyId, rev.realizedPnl, rev.category, rev.rulesFollowed, rev.decisionQuality, rev.reviewSummary, rev.hypothesisSuggested ?? null, rev.createdAt]
        )
      );
    }
  },

  listPostTradeReviews(tenantId: string): PostTradeReviewRecord[] {
    return postTradeReviewsStore.filter(r => r.tenantId === tenantId);
  }
};

export async function hydrateAscentAiFromPostgres(): Promise<{
  learningEvents: number;
  models: number;
  hypotheses: number;
  trainingJobs: number;
  decisions: number;
}> {
  if (!isDatabasePersistenceEnabled()) {
    return { learningEvents: 0, models: 0, hypotheses: 0, trainingJobs: 0, decisions: 0 };
  }
  const [
    snapRows,
    learnRows,
    dsRows,
    jobRows,
    mdlRows,
    promRows,
    driftRows,
    hypRows,
    expRows,
    revRows,
    epiRows,
    decRows,
    audRows
  ] = await Promise.all([
    safePersistQuery<any>(`SELECT * FROM ai_feature_snapshots ORDER BY captured_at DESC LIMIT 300`),
    safePersistQuery<any>(`SELECT * FROM ai_learning_events ORDER BY created_at DESC LIMIT 300`),
    safePersistQuery<any>(`SELECT * FROM ai_dataset_versions ORDER BY created_at DESC LIMIT 100`),
    safePersistQuery<any>(`SELECT * FROM ai_training_jobs ORDER BY created_at DESC LIMIT 100`),
    safePersistQuery<any>(`SELECT * FROM ai_model_registry ORDER BY is_champion DESC, created_at DESC LIMIT 500`),
    safePersistQuery<any>(`SELECT * FROM ai_model_promotions ORDER BY created_at DESC LIMIT 100`),
    safePersistQuery<any>(`SELECT * FROM ai_model_drift_reports ORDER BY created_at DESC LIMIT 100`),
    safePersistQuery<any>(`SELECT * FROM ai_research_hypotheses ORDER BY created_at DESC LIMIT 100`),
    safePersistQuery<any>(`SELECT * FROM ai_strategy_experiments ORDER BY created_at DESC LIMIT 100`),
    safePersistQuery<any>(`SELECT * FROM ai_post_trade_reviews ORDER BY created_at DESC LIMIT 100`),
    safePersistQuery<any>(`SELECT * FROM ai_episodic_memory ORDER BY created_at DESC LIMIT 200`),
    safePersistQuery<any>(`SELECT * FROM ai_agent_decisions ORDER BY created_at DESC LIMIT 100`),
    safePersistQuery<any>(`SELECT * FROM ai_agent_audit_logs ORDER BY created_at DESC LIMIT 200`)
  ]);

  for (const r of snapRows) {
    snapshotsStore.set(r.id, {
      id: r.id,
      tenantId: r.tenant_id,
      instrument: r.instrument,
      assetClass: r.asset_class,
      timeframe: r.timeframe,
      strategyId: r.strategy_id,
      strategyVersion: r.strategy_version,
      marketRegime: r.market_regime,
      featureSchemaVersion: r.feature_schema_version,
      features: r.features_json ?? {},
      featureAvailability: r.feature_availability_json ?? {},
      dataProvider: r.data_provider,
      dataQuality: r.data_quality,
      capturedAt: Number(r.captured_at)
    });
  }
  for (const r of learnRows) {
    if (r.payload_json) {
      learningEventsStore.set(r.id, r.payload_json as LearningEventRecord);
    }
  }
  datasetVersionsStore.length = 0;
  for (const r of dsRows) {
    datasetVersionsStore.push({
      id: r.id,
      name: r.name,
      version: r.version,
      featureSchemaVersion: r.feature_schema_version,
      rowCount: Number(r.row_count),
      checksum: r.checksum,
      parquetPath: r.parquet_path,
      classDistribution: r.class_distribution_json ?? {},
      dataSources: r.data_sources_json ?? [],
      createdAt: Number(r.created_at)
    });
  }
  for (const r of jobRows) {
    trainingJobsStore.set(r.id, {
      id: r.id,
      tenantId: r.tenant_id,
      userId: r.user_id,
      modelFamily: r.model_family,
      state: r.state,
      progressPct: Number(r.progress_pct),
      datasetVersionId: r.dataset_version_id ?? undefined,
      candidateModelId: r.candidate_model_id ?? undefined,
      championModelId: r.champion_model_id ?? undefined,
      logs: r.logs_json ?? [],
      comparison: r.comparison_json ?? undefined,
      error: r.error_text ?? undefined,
      createdAt: Number(r.created_at),
      updatedAt: Number(r.updated_at)
    });
  }
  for (const r of mdlRows) {
    modelRegistryStore.set(r.id, {
      id: r.id,
      modelFamily: r.model_family,
      algorithm: r.algorithm,
      version: r.version,
      status: r.status,
      isChampion: Boolean(r.is_champion),
      datasetVersionId: r.dataset_version_id ?? undefined,
      featureSchemaVersion: r.feature_schema_version,
      artifactPath: r.artifact_path,
      artifactSizeBytes: Number(r.artifact_size_bytes),
      trainingDurationMs: Number(r.training_duration_ms),
      predictionLatencyMs: Number(r.prediction_latency_ms),
      ...r.metrics_json?.research,
      testSamples: r.metrics_json?.sampleCount,
      metrics: r.metrics_json ?? {},
      leakageChecks: r.leakage_checks_json ?? { passed: false, details: [] },
      rejectionReason: r.rejection_reason ?? undefined,
      createdAt: Number(r.created_at),
      updatedAt: Number(r.updated_at)
    });
  }
  modelPromotionsStore.length = 0;
  for (const r of promRows) {
    modelPromotionsStore.push({
      id: r.id,
      modelFamily: r.model_family,
      fromModelId: r.from_model_id ?? undefined,
      toModelId: r.to_model_id,
      action: r.action,
      reason: r.reason,
      actorUserId: r.actor_user_id,
      createdAt: Number(r.created_at)
    });
  }
  driftReportsStore.length = 0;
  for (const r of driftRows) {
    driftReportsStore.push({
      id: r.id,
      modelId: r.model_id,
      modelFamily: r.model_family,
      psiMax: Number(r.psi_max),
      driftDetected: Boolean(r.drift_detected),
      featurePsi: r.feature_psi_json ?? {},
      sampleCount: Number(r.sample_count),
      createdAt: Number(r.created_at)
    });
  }
  const expByHyp = new Map<string, any>();
  for (const er of expRows) {
    if (er.hypothesis_id && !expByHyp.has(er.hypothesis_id)) {
      expByHyp.set(er.hypothesis_id, {
        id: er.id,
        instrument: er.instrument,
        timeframe: er.timeframe,
        baselineMetrics: er.baseline_metrics_json ?? {},
        candidateMetrics: er.candidate_metrics_json ?? {},
        oosPassed: Boolean(er.oos_passed),
        promotedVersion: er.promoted_version ?? undefined,
        rejectionReason: er.rejection_reason ?? undefined
      });
    }
  }
  for (const r of hypRows) {
    hypothesesStore.set(r.id, {
      id: r.id,
      tenantId: r.tenant_id,
      userId: r.user_id,
      title: r.title,
      hypothesisText: r.hypothesis_text,
      parentStrategyId: r.parent_strategy_id,
      parentVersion: r.parent_version,
      proposedParameters: r.proposed_parameters_json ?? {},
      status: r.status,
      reason: r.reason,
      experimentResult: expByHyp.get(r.id),
      createdAt: Number(r.created_at),
      updatedAt: Number(r.updated_at)
    });
  }
  postTradeReviewsStore.length = 0;
  for (const r of revRows) {
    postTradeReviewsStore.push({
      id: r.id,
      tenantId: r.tenant_id,
      userId: r.user_id,
      tradeId: r.trade_id,
      instrument: r.instrument,
      strategyId: r.strategy_id,
      realizedPnl: Number(r.realized_pnl),
      category: r.category,
      rulesFollowed: Boolean(r.rules_followed),
      decisionQuality: r.decision_quality,
      reviewSummary: r.review_summary,
      hypothesisSuggested: r.hypothesis_suggested ?? undefined,
      createdAt: Number(r.created_at)
    });
  }
  episodicStore.length = 0;
  for (const r of epiRows) {
    episodicStore.push({
      id: r.id,
      tenantId: r.tenant_id,
      userId: r.user_id,
      instrument: r.instrument,
      assetClass: r.asset_class,
      timeframe: r.timeframe,
      marketRegime: r.market_regime,
      strategyId: r.strategy_id ?? undefined,
      outcomeType: r.outcome_type,
      mistakeCategory: r.mistake_category ?? undefined,
      lessonText: r.lesson_text,
      evidenceCount: Number(r.evidence_count),
      promotedGeneralization: Boolean(r.promoted_generalization),
      payload: r.payload_json ?? {},
      createdAt: Number(r.created_at)
    });
  }
  for (const r of decRows) {
    if (r.payload_json) {
      decisionsStore.set(r.decision_id, {
        ...(r.payload_json as AscentAIDecision),
        tenantId: r.tenant_id,
        userId: r.user_id
      });
    }
  }
  auditLogsStore.length = 0;
  for (const r of audRows) {
    auditLogsStore.push({
      id: r.id,
      tenantId: r.tenant_id,
      userId: r.user_id,
      eventType: r.event_type,
      severity: r.severity,
      summary: r.summary,
      metadata: r.metadata_json ?? {},
      createdAt: Number(r.created_at)
    });
  }

  return {
    learningEvents: learningEventsStore.size,
    models: modelRegistryStore.size,
    hypotheses: hypothesesStore.size,
    trainingJobs: trainingJobsStore.size,
    decisions: decisionsStore.size
  };
}
