import { safePersistQuery, safePersistWrite, withDbTransaction, isDatabasePersistenceEnabled } from './pg-repository.service';
import { StrategySignal } from '../strategies/strategy.types';
import { PaperAccount, PaperOrder, PaperPosition, PaperTradeRecord } from '../risk-paper/risk.types';
import { MlModelRecord, MlPredictionResponse } from '../ml/ml.types';
import { BrokerOrderRecord, BrokerPositionRecord, EncryptedSecretEnvelope, ExecutionAuditEntry } from '../execution/execution.types';
import { Organization, TenantMembership, TenantSubscription, UsageMetrics, NotificationItem, NotificationPreference, InvoiceRecord, ComplianceConsentRecord } from '../saas/saas.types';

function runAsyncPersist(task: Promise<unknown>): void {
  task.catch(err => {
    if (process.env.NODE_ENV !== 'test') {
      console.warn('[PG Persistence Warning]', err?.message ?? err);
    }
  });
}

export const DomainPersistence = {
  // 1. Signals
  saveSignal(signal: StrategySignal, tenantId = 'org_default'): void {
    if (!isDatabasePersistenceEnabled()) return;
    runAsyncPersist(
      safePersistWrite(
        `INSERT INTO trading_signals (
           id, tenant_id, dedup_key, instrument, timeframe, strategy_id, strategy_version,
           direction, entry_price, stop_loss, take_profits_json, risk_reward_ratio,
           confirmation_status, payload_json, signal_timestamp
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11::jsonb,$12,$13,$14::jsonb,$15)
         ON CONFLICT (dedup_key) DO NOTHING`,
        [
          signal.id,
          tenantId,
          signal.dedupKey,
          signal.instrument,
          signal.timeframe,
          signal.strategyId,
          signal.strategyVersion,
          signal.direction,
          signal.entryPrice,
          signal.stopLoss,
          JSON.stringify(signal.takeProfits),
          signal.riskRewardRatio,
          signal.confirmationStatus,
          JSON.stringify(signal),
          signal.timestamp
        ]
      )
    );
  },

  updateSignalStatus(signalId: string, status: string, reason: string): void {
    if (!isDatabasePersistenceEnabled()) return;
    runAsyncPersist(
      withDbTransaction(async client => {
        await client.query(`UPDATE trading_signals SET confirmation_status = $1, updated_at = NOW() WHERE id = $2`, [status, signalId]);
        await client.query(`INSERT INTO signal_events (signal_id, event_type, reason) VALUES ($1, $2, $3)`, [signalId, status, reason]);
      })
    );
  },

  // 2. Paper Trading (transactional for balances, orders, positions & trades)
  upsertPaperAccount(acct: PaperAccount, tenantId = 'org_default'): void {
    if (!isDatabasePersistenceEnabled()) return;
    runAsyncPersist(
      safePersistWrite(
        `INSERT INTO paper_accounts (
          id, tenant_id, label, starting_capital, balance, equity, used_margin, available_margin,
          realized_pnl, unrealized_pnl, daily_pnl, weekly_pnl, peak_equity, drawdown_pct
        ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)
        ON CONFLICT (id) DO UPDATE SET
          balance = EXCLUDED.balance, equity = EXCLUDED.equity, used_margin = EXCLUDED.used_margin,
          available_margin = EXCLUDED.available_margin, realized_pnl = EXCLUDED.realized_pnl,
          unrealized_pnl = EXCLUDED.unrealized_pnl, daily_pnl = EXCLUDED.daily_pnl,
          weekly_pnl = EXCLUDED.weekly_pnl, peak_equity = EXCLUDED.peak_equity,
          drawdown_pct = EXCLUDED.drawdown_pct, updated_at = NOW()`,
        [
          acct.id,
          tenantId,
          acct.label,
          acct.startingCapital,
          acct.balance,
          acct.equity,
          acct.usedMargin,
          acct.availableMargin,
          acct.realizedPnl,
          acct.unrealizedPnl,
          acct.dailyPnl,
          acct.weeklyPnl,
          acct.peakEquity,
          acct.drawdownPct
        ]
      )
    );
  },

  recordPaperExecutionTx(params: { account: PaperAccount; order: PaperOrder; position?: PaperPosition }): void {
    if (!isDatabasePersistenceEnabled()) return;
    runAsyncPersist(
      withDbTransaction(async client => {
        await client.query(
          `INSERT INTO paper_orders (id, account_id, dedup_key, instrument, direction, order_type, quantity, requested_price, fill_price, filled_qty, status, fees)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) ON CONFLICT (id) DO NOTHING`,
          [
            params.order.id,
            params.account.id,
            params.order.dedupKey ?? null,
            params.order.instrument,
            params.order.direction,
            params.order.orderType,
            params.order.quantity,
            params.order.requestedPrice,
            params.order.fillPrice ?? null,
            params.order.filledQty,
            params.order.status,
            params.order.fees
          ]
        );
        if (params.position) {
          const p = params.position;
          await client.query(
            `INSERT INTO paper_positions (id, account_id, instrument, asset_class, correlation_group, direction, quantity, entry_price, stop_loss, take_profit, risk_amount, margin_used, opened_at)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) ON CONFLICT (id) DO NOTHING`,
            [p.id, params.account.id, p.instrument, p.assetClass, p.correlationGroup, p.direction, p.quantity, p.entryPrice, p.stopLoss, p.takeProfit, p.riskAmount, p.marginUsed, p.openedAt]
          );
          await client.query(
            `INSERT INTO paper_transactions (account_id, tx_type, amount, balance_after, reference_id) VALUES ($1,$2,$3,$4,$5)`,
            [params.account.id, 'ORDER_FEE', -params.order.fees, params.account.balance, params.order.id]
          );
        }
        await client.query(
          `UPDATE paper_accounts SET balance=$1, equity=$2, used_margin=$3, available_margin=$4, updated_at=NOW() WHERE id=$5`,
          [params.account.balance, params.account.equity, params.account.usedMargin, params.account.availableMargin, params.account.id]
        );
      })
    );
  },

  recordPaperCloseTx(params: { account: PaperAccount; positionId: string; trade: PaperTradeRecord }): void {
    if (!isDatabasePersistenceEnabled()) return;
    runAsyncPersist(
      withDbTransaction(async client => {
        const t = params.trade;
        await client.query(`UPDATE paper_positions SET closed_at = $1 WHERE id = $2`, [t.closedAt, params.positionId]);
        await client.query(
          `INSERT INTO paper_trades (id, account_id, instrument, direction, quantity, entry_price, exit_price, gross_pnl, fees, net_pnl, close_reason, opened_at, closed_at)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)`,
          [t.id, params.account.id, t.instrument, t.direction, t.quantity, t.entryPrice, t.exitPrice, t.grossPnl, t.fees, t.netPnl, t.closeReason, t.openedAt, t.closedAt]
        );
        await client.query(
          `INSERT INTO paper_transactions (account_id, tx_type, amount, balance_after, reference_id) VALUES ($1,$2,$3,$4,$5)`,
          [params.account.id, 'REALIZED_PNL', t.netPnl, params.account.balance, t.id]
        );
        await client.query(
          `UPDATE paper_accounts SET balance=$1, equity=$2, realized_pnl=$3, daily_pnl=$4, weekly_pnl=$5, drawdown_pct=$6, updated_at=NOW() WHERE id=$7`,
          [params.account.balance, params.account.equity, params.account.realizedPnl, params.account.dailyPnl, params.account.weeklyPnl, params.account.drawdownPct, params.account.id]
        );
      })
    );
  },

  // 3. ML Registry
  saveMlModel(model: MlModelRecord, artifactPath?: string): void {
    if (!isDatabasePersistenceEnabled()) return;
    runAsyncPersist(
      withDbTransaction(async client => {
        await client.query(
          `INSERT INTO ml_models (id, name, task_type, instrument, timeframe) VALUES ($1,$2,$3,$4,$5) ON CONFLICT (id) DO NOTHING`,
          [model.id, model.name, model.taskType, model.instrument, model.timeframe]
        );
        await client.query(
          `INSERT INTO ml_model_versions (id, model_id, version, feature_schema_version, artifact_path, status, deployment_status, weights_json)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8::jsonb)
           ON CONFLICT (model_id, version) DO UPDATE SET status=EXCLUDED.status, deployment_status=EXCLUDED.deployment_status`,
          [
            `${model.id}_${model.version}`,
            model.id,
            model.version,
            model.featureSchemaVersion,
            artifactPath ?? null,
            model.status,
            model.deploymentStatus,
            JSON.stringify({ bias: model.bias, weights: model.weights, featureMeans: model.featureMeans })
          ]
        );
        await client.query(
          `INSERT INTO ml_evaluations (model_version_id, metrics_json) VALUES ($1,$2::jsonb)`,
          [`${model.id}_${model.version}`, JSON.stringify(model.metrics)]
        );
      })
    );
  },

  saveMlPrediction(pred: MlPredictionResponse): void {
    if (!isDatabasePersistenceEnabled()) return;
    runAsyncPersist(
      safePersistWrite(
        `INSERT INTO ml_predictions (model_id, model_version, instrument, timeframe, prediction_output, probabilities_json, input_quality_status, predicted_at)
         VALUES ($1,$2,$3,$4,$5,$6::jsonb,$7,$8)`,
        [pred.modelId, pred.modelVersion, pred.instrument, pred.timeframe, pred.predictionOutput, JSON.stringify(pred.probabilities), pred.inputQualityStatus, pred.predictionTimestamp]
      )
    );
  },

  // 4. Execution & Encrypted Broker Vault
  saveBrokerConnection(params: {
    id: string;
    brokerType: string;
    encrypted: EncryptedSecretEnvelope;
    masked: string;
    brokerAccountId: string;
    accountType: string;
    liveAuthorized: boolean;
    balance: number;
    equity: number;
  }): void {
    if (!isDatabasePersistenceEnabled()) return;
    runAsyncPersist(
      withDbTransaction(async client => {
        await client.query(
          `INSERT INTO broker_connections (id, broker_type, encrypted_iv, encrypted_auth_tag, encrypted_ciphertext, credentials_masked)
           VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT (id) DO NOTHING`,
          [params.id, params.brokerType, params.encrypted.iv, params.encrypted.authTag, params.encrypted.ciphertext, params.masked]
        );
        await client.query(
          `INSERT INTO broker_accounts (id, broker_account_id, account_type, live_authorized, balance, equity)
           VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT (id) DO UPDATE SET balance=EXCLUDED.balance, equity=EXCLUDED.equity, updated_at=NOW()`,
          [params.id, params.brokerAccountId, params.accountType, params.liveAuthorized, params.balance, params.equity]
        );
      })
    );
  },

  saveExecutionOrderAndAudit(accountId: string, order: BrokerOrderRecord, positions: BrokerPositionRecord[], audit: ExecutionAuditEntry): void {
    if (!isDatabasePersistenceEnabled()) return;
    runAsyncPersist(
      withDbTransaction(async client => {
        await client.query(
          `INSERT INTO execution_orders (client_order_id, account_id, idempotency_key, broker_order_id, instrument, direction, order_type, quantity, filled_qty, status)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
           ON CONFLICT (client_order_id) DO UPDATE SET status=EXCLUDED.status, filled_qty=EXCLUDED.filled_qty, broker_order_id=EXCLUDED.broker_order_id, updated_at=NOW()`,
          [order.clientOrderId, accountId, order.idempotencyKey, order.brokerOrderId, order.instrument, order.direction, order.orderType, order.quantity, order.filledQty, order.status]
        );
        await client.query(
          `INSERT INTO execution_events (client_order_id, event_status, payload_json) VALUES ($1,$2,$3::jsonb)`,
          [order.clientOrderId, order.status, JSON.stringify(order)]
        );
        for (const p of positions) {
          await client.query(
            `INSERT INTO execution_positions (broker_position_id, account_id, instrument, direction, quantity, avg_entry_price)
             VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT (broker_position_id) DO UPDATE SET quantity=EXCLUDED.quantity, updated_at=NOW()`,
            [p.brokerPositionId, accountId, p.instrument, p.direction, p.quantity, p.avgEntryPrice]
          );
        }
        await client.query(
          `INSERT INTO execution_audit_logs (id, account_id, client_order_id, step, execution_mode, status, detail)
           VALUES ($1,$2,$3,$4,$5,$6,$7) ON CONFLICT (id) DO NOTHING`,
          [audit.id, audit.accountId, audit.clientOrderId ?? null, audit.step, audit.mode, audit.status, audit.detail]
        );
      })
    );
  },

  // 5. SaaS: Tenants, Billing, Metering, Notifications, Compliance
  saveOrganizationAndOwner(org: Organization, member: TenantMembership): void {
    if (!isDatabasePersistenceEnabled()) return;
    runAsyncPersist(
      withDbTransaction(async client => {
        await client.query(`INSERT INTO tenants (id, name, owner_user_id) VALUES ($1,$2,$3) ON CONFLICT (id) DO NOTHING`, [org.id, org.name, org.ownerUserId]);
        await client.query(
          `INSERT INTO tenant_members (tenant_id, user_id, role_name) VALUES ($1,$2,$3)
           ON CONFLICT (tenant_id, user_id) DO UPDATE SET role_name=EXCLUDED.role_name, updated_at=NOW()`,
          [member.tenantId, member.userId, member.role]
        );
      })
    );
  },

  saveSubscriptionAndInvoice(sub: TenantSubscription, inv?: InvoiceRecord, auditDetail?: string): void {
    if (!isDatabasePersistenceEnabled()) return;
    runAsyncPersist(
      withDbTransaction(async client => {
        await client.query(
          `INSERT INTO subscriptions (tenant_id, plan_id, status, billing_cycle, trial_ends_at, grace_ends_at, current_period_end)
           VALUES ($1,$2,$3,$4,$5,$6,$7)
           ON CONFLICT (tenant_id) DO UPDATE SET plan_id=EXCLUDED.plan_id, status=EXCLUDED.status, billing_cycle=EXCLUDED.billing_cycle, grace_ends_at=EXCLUDED.grace_ends_at, updated_at=NOW()`,
          [
            sub.tenantId,
            sub.planId,
            sub.status,
            sub.billingCycle,
            sub.trialEndsAt ? new Date(sub.trialEndsAt) : null,
            sub.graceEndsAt ? new Date(sub.graceEndsAt) : null,
            new Date(sub.currentPeriodEnd)
          ]
        );
        if (inv) {
          await client.query(
            `INSERT INTO billing_transactions (id, tenant_id, plan_id, amount_usd, status, detail) VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT (id) DO NOTHING`,
            [inv.id, inv.tenantId, inv.planId, inv.amountUsd, inv.status, auditDetail ?? 'Subscription transaction']
          );
        }
      })
    );
  },

  saveUsage(usage: UsageMetrics): void {
    if (!isDatabasePersistenceEnabled()) return;
    runAsyncPersist(
      safePersistWrite(
        `INSERT INTO usage_records (tenant_id, ai_requests, ai_tokens, backtest_executions, historical_bars_fetched, api_calls, active_alerts, saved_strategies, connected_brokers)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
         ON CONFLICT (tenant_id) DO UPDATE SET ai_requests=EXCLUDED.ai_requests, ai_tokens=EXCLUDED.ai_tokens, backtest_executions=EXCLUDED.backtest_executions, api_calls=EXCLUDED.api_calls, updated_at=NOW()`,
        [usage.tenantId, usage.aiRequests, usage.aiTokens, usage.backtestExecutions, usage.historicalBarsFetched, usage.apiCalls, usage.activeAlerts, usage.savedStrategies, usage.connectedBrokers]
      )
    );
  },

  saveNotification(item: NotificationItem): void {
    if (!isDatabasePersistenceEnabled()) return;
    runAsyncPersist(
      safePersistWrite(
        `INSERT INTO notifications (id, tenant_id, user_id, category, title, message, is_read) VALUES ($1,$2,$3,$4,$5,$6,$7) ON CONFLICT (id) DO NOTHING`,
        [item.id, item.tenantId, item.userId, item.category, item.title, item.message, item.read]
      )
    );
  },

  saveNotificationPreference(pref: NotificationPreference): void {
    if (!isDatabasePersistenceEnabled()) return;
    runAsyncPersist(
      safePersistWrite(
        `INSERT INTO notification_preferences (user_id, in_app, email, browser_push, throttle_window_ms, enabled_categories_json)
         VALUES ($1,$2,$3,$4,$5,$6::jsonb)
         ON CONFLICT (user_id) DO UPDATE SET in_app=EXCLUDED.in_app, email=EXCLUDED.email, browser_push=EXCLUDED.browser_push, throttle_window_ms=EXCLUDED.throttle_window_ms, enabled_categories_json=EXCLUDED.enabled_categories_json, updated_at=NOW()`,
        [pref.userId, pref.inApp, pref.email, pref.browserPush, pref.throttleWindowMs, JSON.stringify(pref.enabledCategories)]
      )
    );
  },

  saveComplianceConsent(rec: ComplianceConsentRecord): void {
    if (!isDatabasePersistenceEnabled()) return;
    runAsyncPersist(
      safePersistWrite(
        `INSERT INTO compliance_consents (tenant_id, user_id, privacy_policy_version, terms_version) VALUES ($1,$2,$3,$4)`,
        [rec.tenantId, rec.userId, rec.privacyPolicyVersion, rec.termsOfServiceVersion]
      )
    );
  },

  async hydrateSignalsFromDb(): Promise<StrategySignal[]> {
    const rows = await safePersistQuery<{ payload_json: StrategySignal }>(`SELECT payload_json FROM trading_signals ORDER BY created_at DESC LIMIT 200`);
    return rows.map(r => r.payload_json);
  },

  async hydrateTenantsFromDb(): Promise<{ orgs: Organization[]; members: TenantMembership[] }> {
    const orgRows = await safePersistQuery<{ id: string; name: string; owner_user_id: string; created_at: Date }>(`SELECT id, name, owner_user_id, created_at FROM tenants WHERE deleted_at IS NULL`);
    const memRows = await safePersistQuery<{ tenant_id: string; user_id: string; role_name: any; added_at: Date }>(`SELECT tenant_id, user_id, role_name, added_at FROM tenant_members`);
    return {
      orgs: orgRows.map(r => ({ id: r.id, name: r.name, ownerUserId: r.owner_user_id, createdAt: new Date(r.created_at).getTime() })),
      members: memRows.map(r => ({ tenantId: r.tenant_id, userId: r.user_id, role: r.role_name, addedAt: new Date(r.added_at).getTime() }))
    };
  },

  async hydratePaperAccountsFromDb(): Promise<PaperAccount[]> {
    const rows = await safePersistQuery<any>(`SELECT * FROM paper_accounts ORDER BY updated_at DESC LIMIT 10`);
    return rows.map(r => ({
      id: r.id,
      label: r.label,
      startingCapital: Number(r.starting_capital),
      balance: Number(r.balance),
      equity: Number(r.equity),
      usedMargin: Number(r.used_margin),
      availableMargin: Number(r.available_margin),
      realizedPnl: Number(r.realized_pnl),
      unrealizedPnl: Number(r.unrealized_pnl),
      dailyPnl: Number(r.daily_pnl),
      weeklyPnl: Number(r.weekly_pnl),
      peakEquity: Number(r.peak_equity),
      drawdownPct: Number(r.drawdown_pct),
      isPaper: true as const
    }));
  },

  async hydrateMlModelsFromDb(): Promise<MlModelRecord[]> {
    const rows = await safePersistQuery<any>(
      `SELECT m.id, m.name, m.task_type, m.instrument, m.timeframe,
              v.version, v.feature_schema_version, v.status, v.deployment_status, v.weights_json, v.trained_at
       FROM ml_models m
       JOIN ml_model_versions v ON v.model_id = m.id
       ORDER BY v.trained_at DESC LIMIT 50`
    );
    return rows.map(r => ({
      id: r.id,
      name: r.name,
      version: r.version,
      taskType: r.task_type,
      instrument: r.instrument,
      timeframe: r.timeframe,
      horizonBars: 4,
      featureSchemaVersion: r.feature_schema_version,
      targetDefinition: 'hydrated',
      trainingDatasetPeriod: { start: 0, end: 0, sampleCount: 0 },
      trainedAt: new Date(r.trained_at).getTime(),
      metrics: { precision: 0, recall: 0, f1: 0, rocAuc: 0.5, prAuc: 0.5, brierScore: 0.25, calibrationError: 0, confusionMatrix: { tp: 0, fp: 0, tn: 0, fn: 0 }, netReturnAfterCostsPct: 0, maxDrawdownPct: 0, expectancyR: 0 },
      featureImportance: [],
      featureMeans: r.weights_json?.featureMeans ?? {},
      weights: r.weights_json?.weights ?? {},
      bias: Number(r.weights_json?.bias ?? 0),
      status: r.status,
      deploymentStatus: r.deployment_status
    }));
  },

  async hydrateExecutionOrdersFromDb(): Promise<BrokerOrderRecord[]> {
    const rows = await safePersistQuery<any>(`SELECT * FROM execution_orders ORDER BY created_at DESC LIMIT 100`);
    return rows.map(r => ({
      brokerOrderId: r.broker_order_id ?? 'UNKNOWN',
      clientOrderId: r.client_order_id,
      idempotencyKey: r.idempotency_key,
      instrument: r.instrument,
      direction: r.direction,
      orderType: r.order_type,
      quantity: Number(r.quantity),
      filledQty: Number(r.filled_qty),
      status: r.status,
      submittedAt: new Date(r.created_at).getTime(),
      updatedAt: new Date(r.updated_at).getTime(),
      latencyMs: 0
    }));
  }
};
