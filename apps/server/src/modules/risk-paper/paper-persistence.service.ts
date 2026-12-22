import { isDatabasePersistenceEnabled, safePersistQuery, safePersistWrite, withDbTransaction } from '../persistence/pg-repository.service';
import {
  KillSwitchState,
  PaperAccount,
  PaperActivityLogEntry,
  PaperLedgerEntry,
  PaperOrder,
  PaperOrderEvent,
  PaperPosition,
  PaperTradeRecord,
  RiskConfig
} from './risk.types';

function runAsyncPersist(task: Promise<unknown>): void {
  task.catch(err => {
    if (process.env.NODE_ENV !== 'test') {
      console.warn('[Paper PG Persistence Warning]', err?.message ?? err);
    }
  });
}

export interface HydratedPaperState {
  accounts: PaperAccount[];
  orders: PaperOrder[];
  positions: PaperPosition[];
  trades: PaperTradeRecord[];
  ledger: PaperLedgerEntry[];
  activities: PaperActivityLogEntry[];
  riskConfigs: Array<{ accountId: string; config: RiskConfig; killSwitch: KillSwitchState }>;
}

export const PaperPersistence = {
  upsertAccount(acct: PaperAccount, tenantId = 'org_default'): void {
    if (!isDatabasePersistenceEnabled()) return;
    runAsyncPersist(
      safePersistWrite(
        `INSERT INTO paper_accounts (
          id, tenant_id, user_id, label, currency, starting_capital, balance, equity,
          used_margin, reserved_margin, available_margin, margin_level,
          realized_pnl, unrealized_pnl, daily_pnl, weekly_pnl, peak_equity, drawdown_pct
        ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18)
        ON CONFLICT (id) DO UPDATE SET
          label = EXCLUDED.label,
          balance = EXCLUDED.balance,
          equity = EXCLUDED.equity,
          used_margin = EXCLUDED.used_margin,
          reserved_margin = EXCLUDED.reserved_margin,
          available_margin = EXCLUDED.available_margin,
          margin_level = EXCLUDED.margin_level,
          realized_pnl = EXCLUDED.realized_pnl,
          unrealized_pnl = EXCLUDED.unrealized_pnl,
          daily_pnl = EXCLUDED.daily_pnl,
          weekly_pnl = EXCLUDED.weekly_pnl,
          peak_equity = EXCLUDED.peak_equity,
          drawdown_pct = EXCLUDED.drawdown_pct,
          updated_at = NOW()`,
        [
          acct.id,
          tenantId,
          acct.userId,
          acct.label,
          acct.currency,
          acct.startingCapital,
          acct.balance,
          acct.equity,
          acct.usedMargin,
          acct.reservedMargin,
          acct.availableMargin,
          acct.marginLevel,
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

  saveRiskConfigAndKillSwitch(accountId: string, config: RiskConfig, killSwitch: KillSwitchState): void {
    if (!isDatabasePersistenceEnabled()) return;
    runAsyncPersist(
      safePersistWrite(
        `INSERT INTO paper_risk_configs (
          account_id, config_json, kill_switch_active, kill_switch_reason, kill_switch_updated_at, kill_switch_audit_json, updated_at
        ) VALUES ($1,$2::jsonb,$3,$4,$5,$6::jsonb,NOW())
        ON CONFLICT (account_id) DO UPDATE SET
          config_json = EXCLUDED.config_json,
          kill_switch_active = EXCLUDED.kill_switch_active,
          kill_switch_reason = EXCLUDED.kill_switch_reason,
          kill_switch_updated_at = EXCLUDED.kill_switch_updated_at,
          kill_switch_audit_json = EXCLUDED.kill_switch_audit_json,
          updated_at = NOW()`,
        [
          accountId,
          JSON.stringify(config),
          killSwitch.active,
          killSwitch.reason ?? null,
          killSwitch.updatedAt,
          JSON.stringify(killSwitch.auditLog)
        ]
      )
    );
  },

  saveOrderAndEvent(account: PaperAccount, order: PaperOrder, event: PaperOrderEvent): void {
    if (!isDatabasePersistenceEnabled()) return;
    runAsyncPersist(
      withDbTransaction(async client => {
        await client.query(
          `INSERT INTO paper_accounts (
            id, tenant_id, user_id, label, currency, starting_capital, balance, equity,
            used_margin, reserved_margin, available_margin, margin_level,
            realized_pnl, unrealized_pnl, daily_pnl, weekly_pnl, peak_equity, drawdown_pct
          ) VALUES ($1,'org_default',$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17)
          ON CONFLICT (id) DO UPDATE SET
            balance=EXCLUDED.balance, equity=EXCLUDED.equity, used_margin=EXCLUDED.used_margin,
            reserved_margin=EXCLUDED.reserved_margin, available_margin=EXCLUDED.available_margin,
            margin_level=EXCLUDED.margin_level, updated_at=NOW()`,
          [
            account.id,
            account.userId,
            account.label,
            account.currency,
            account.startingCapital,
            account.balance,
            account.equity,
            account.usedMargin,
            account.reservedMargin,
            account.availableMargin,
            account.marginLevel,
            account.realizedPnl,
            account.unrealizedPnl,
            account.dailyPnl,
            account.weeklyPnl,
            account.peakEquity,
            account.drawdownPct
          ]
        );
        await client.query(
          `INSERT INTO paper_orders (
            id, account_id, user_id, dedup_key, idempotency_key, instrument, direction, order_type, time_in_force,
            quantity, requested_price, stop_price, limit_price, fill_price, filled_qty, stop_loss, take_profit,
            leverage, status, fees, slippage_cost, rejection_reason, quote_provider, quote_timestamp, execution_timestamp,
            source, strategy_id, signal_id, model_version, confidence_score, decision_reason, version
          ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,$26,$27,$28,$29,$30,$31,$32)
          ON CONFLICT (id) DO UPDATE SET
            limit_price=EXCLUDED.limit_price, stop_price=EXCLUDED.stop_price, requested_price=EXCLUDED.requested_price,
            fill_price=EXCLUDED.fill_price, filled_qty=EXCLUDED.filled_qty, stop_loss=EXCLUDED.stop_loss, take_profit=EXCLUDED.take_profit,
            status=EXCLUDED.status, fees=EXCLUDED.fees, slippage_cost=EXCLUDED.slippage_cost,
            rejection_reason=EXCLUDED.rejection_reason, execution_timestamp=EXCLUDED.execution_timestamp,
            version=EXCLUDED.version, updated_at=NOW()`,
          [
            order.id,
            order.accountId,
            order.userId,
            order.dedupKey ?? null,
            order.idempotencyKey ?? null,
            order.instrument,
            order.direction,
            order.orderType,
            order.timeInForce,
            order.quantity,
            order.requestedPrice,
            order.stopPrice ?? null,
            order.limitPrice ?? null,
            order.fillPrice ?? null,
            order.filledQty,
            order.stopLoss,
            order.takeProfit,
            order.leverage,
            order.status,
            order.fees,
            order.slippageCost,
            order.rejectionReason ?? null,
            order.quoteProvider ?? null,
            order.quoteTimestamp ?? null,
            order.executionTimestamp ?? null,
            order.source,
            order.strategyId ?? null,
            order.signalId ?? null,
            order.modelVersion ?? null,
            order.confidenceScore ?? null,
            order.decisionReason ?? null,
            order.version
          ]
        );
        await client.query(
          `INSERT INTO paper_order_events (id, order_id, account_id, from_status, to_status, reason, payload_json, created_at)
           VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb,$8) ON CONFLICT (id) DO NOTHING`,
          [
            event.id,
            event.orderId,
            event.accountId,
            event.fromStatus,
            event.toStatus,
            event.reason ?? null,
            JSON.stringify(event.payload ?? {}),
            event.timestamp
          ]
        );
      })
    );
  },

  upsertPosition(position: PaperPosition): void {
    if (!isDatabasePersistenceEnabled()) return;
    runAsyncPersist(
      safePersistWrite(
        `INSERT INTO paper_positions (
          id, account_id, instrument, asset_class, correlation_group, direction, quantity, entry_price,
          stop_loss, take_profit, risk_amount, margin_used, leverage, contract_multiplier,
          realized_pnl, commission, source, strategy_id, signal_id, model_version, opened_at, updated_at
        ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22)
        ON CONFLICT (id) DO UPDATE SET
          direction=EXCLUDED.direction, quantity=EXCLUDED.quantity, entry_price=EXCLUDED.entry_price,
          stop_loss=EXCLUDED.stop_loss, take_profit=EXCLUDED.take_profit, risk_amount=EXCLUDED.risk_amount,
          margin_used=EXCLUDED.margin_used, realized_pnl=EXCLUDED.realized_pnl,
          commission=EXCLUDED.commission, updated_at=EXCLUDED.updated_at`,
        [
          position.id,
          position.accountId,
          position.instrument,
          position.assetClass,
          position.correlationGroup,
          position.direction,
          position.quantity,
          position.entryPrice,
          position.stopLoss,
          position.takeProfit,
          position.riskAmount,
          position.marginUsed,
          position.leverage,
          position.contractMultiplier,
          position.realizedPnl,
          position.commission,
          position.source,
          position.strategyId ?? null,
          position.signalId ?? null,
          position.modelVersion ?? null,
          position.openedAt,
          position.updatedAt
        ]
      )
    );
  },

  recordExecutionTx(params: {
    account: PaperAccount;
    order: PaperOrder;
    event: PaperOrderEvent;
    position?: PaperPosition;
    ledger?: PaperLedgerEntry;
    trade?: PaperTradeRecord;
    closedPositionId?: string;
  }): void {
    if (!isDatabasePersistenceEnabled()) return;
    this.saveOrderAndEvent(params.account, params.order, params.event);
    if (params.position) this.upsertPosition(params.position);
    if (params.closedPositionId && params.trade) {
      this.recordCloseTx({
        account: params.account,
        positionId: params.closedPositionId,
        trade: params.trade
      });
    }
    if (params.ledger) {
      this.saveLedgerEntry(params.ledger);
    }
  },

  recordCloseTx(params: { account: PaperAccount; positionId: string; trade: PaperTradeRecord }): void {
    if (!isDatabasePersistenceEnabled()) return;
    runAsyncPersist(
      withDbTransaction(async client => {
        const t = params.trade;
        await client.query(`UPDATE paper_positions SET closed_at = $1, updated_at = $1 WHERE id = $2`, [t.closedAt, params.positionId]);
        await client.query(
          `INSERT INTO paper_trades (
            id, account_id, instrument, direction, quantity, entry_price, exit_price,
            gross_pnl, fees, net_pnl, close_reason, opened_at, closed_at, holding_duration_ms,
            source, strategy_id, signal_id, model_version
          ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18)
          ON CONFLICT (id) DO NOTHING`,
          [
            t.id,
            params.account.id,
            t.instrument,
            t.direction,
            t.quantity,
            t.entryPrice,
            t.exitPrice,
            t.grossPnl,
            t.fees,
            t.netPnl,
            t.closeReason,
            t.openedAt,
            t.closedAt,
            t.holdingDurationMs,
            t.source,
            t.strategyId ?? null,
            t.signalId ?? null,
            t.modelVersion ?? null
          ]
        );
        await client.query(
          `INSERT INTO paper_transactions (account_id, tx_type, amount, balance_after, reference_id)
           VALUES ($1,$2,$3,$4,$5)`,
          [params.account.id, 'REALIZED_PNL', t.netPnl, params.account.balance, t.id]
        );
        await client.query(
          `UPDATE paper_accounts SET balance=$1, equity=$2, used_margin=$3, reserved_margin=$4, available_margin=$5,
           margin_level=$6, realized_pnl=$7, unrealized_pnl=$8, daily_pnl=$9, weekly_pnl=$10, peak_equity=$11, drawdown_pct=$12, updated_at=NOW()
           WHERE id=$13`,
          [
            params.account.balance,
            params.account.equity,
            params.account.usedMargin,
            params.account.reservedMargin,
            params.account.availableMargin,
            params.account.marginLevel,
            params.account.realizedPnl,
            params.account.unrealizedPnl,
            params.account.dailyPnl,
            params.account.weeklyPnl,
            params.account.peakEquity,
            params.account.drawdownPct,
            params.account.id
          ]
        );
      })
    );
  },

  saveLedgerEntry(entry: PaperLedgerEntry): void {
    if (!isDatabasePersistenceEnabled()) return;
    runAsyncPersist(
      safePersistWrite(
        `INSERT INTO paper_transactions (account_id, tx_type, amount, balance_after, reference_id)
         VALUES ($1,$2,$3,$4,$5)`,
        [entry.accountId, entry.txType, entry.amount, entry.balanceAfter, entry.referenceId ?? null]
      )
    );
  },

  saveActivityLog(entry: PaperActivityLogEntry): void {
    if (!isDatabasePersistenceEnabled()) return;
    runAsyncPersist(
      safePersistWrite(
        `INSERT INTO paper_activity_logs (id, account_id, user_id, category, instrument, message, metadata_json, created_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb,$8) ON CONFLICT (id) DO NOTHING`,
        [
          entry.id,
          entry.accountId,
          entry.userId,
          entry.category,
          entry.instrument ?? null,
          entry.message,
          JSON.stringify(entry.metadata ?? {}),
          entry.timestamp
        ]
      )
    );
  },

  async hydrateAllFromDb(): Promise<HydratedPaperState> {
    if (!isDatabasePersistenceEnabled()) {
      return { accounts: [], orders: [], positions: [], trades: [], ledger: [], activities: [], riskConfigs: [] };
    }

    const acctRows = await safePersistQuery<any>(`SELECT * FROM paper_accounts ORDER BY created_at ASC LIMIT 100`);
    const posRows = await safePersistQuery<any>(`SELECT * FROM paper_positions WHERE closed_at IS NULL ORDER BY opened_at DESC`);
    const ordRows = await safePersistQuery<any>(`SELECT * FROM paper_orders ORDER BY created_at DESC LIMIT 500`);
    const trdRows = await safePersistQuery<any>(`SELECT * FROM paper_trades ORDER BY closed_at DESC LIMIT 500`);
    const txRows = await safePersistQuery<any>(`SELECT * FROM paper_transactions ORDER BY created_at DESC LIMIT 500`);
    const actRows = await safePersistQuery<any>(`SELECT * FROM paper_activity_logs ORDER BY created_at DESC LIMIT 500`);
    const cfgRows = await safePersistQuery<any>(`SELECT * FROM paper_risk_configs`);

    const accounts: PaperAccount[] = acctRows.map(r => ({
      id: r.id,
      userId: r.user_id ?? 'local-admin',
      label: r.label,
      currency: r.currency ?? 'USD',
      nettingModel: 'HEDGING',
      startingCapital: Number(r.starting_capital),
      balance: Number(r.balance),
      equity: Number(r.equity),
      usedMargin: Number(r.used_margin),
      reservedMargin: Number(r.reserved_margin ?? 0),
      availableMargin: Number(r.available_margin),
      marginLevel: r.margin_level != null ? Number(r.margin_level) : null,
      realizedPnl: Number(r.realized_pnl),
      unrealizedPnl: Number(r.unrealized_pnl),
      dailyPnl: Number(r.daily_pnl),
      weeklyPnl: Number(r.weekly_pnl),
      peakEquity: Number(r.peak_equity),
      drawdownPct: Number(r.drawdown_pct),
      isPaper: true as const,
      createdAt: r.created_at ? new Date(r.created_at).getTime() : Date.now(),
      updatedAt: r.updated_at ? new Date(r.updated_at).getTime() : Date.now()
    }));

    const positions: PaperPosition[] = posRows.map(r => {
      const qty = Number(r.quantity);
      const entry = Number(r.entry_price);
      const mult = Number(r.contract_multiplier ?? 1);
      return {
        id: r.id,
        accountId: r.account_id,
        instrument: r.instrument,
        assetClass: r.asset_class,
        correlationGroup: r.correlation_group,
        direction: r.direction,
        quantity: qty,
        entryPrice: entry,
        currentPrice: entry,
        currentExecutablePrice: entry,
        stopLoss: Number(r.stop_loss ?? 0),
        takeProfit: Number(r.take_profit ?? 0),
        leverage: Number(r.leverage ?? 1),
        contractMultiplier: mult,
        tradeValue: Number((entry * qty * mult).toFixed(6)),
        marketValue: Number((entry * qty * mult).toFixed(6)),
        riskAmount: Number(r.risk_amount ?? 0),
        marginUsed: Number(r.margin_used ?? 0),
        unrealizedPnl: 0,
        unrealizedPnlPct: 0,
        realizedPnl: Number(r.realized_pnl ?? 0),
        commission: Number(r.commission ?? 0),
        source: r.source ?? 'MANUAL',
        strategyId: r.strategy_id ?? undefined,
        signalId: r.signal_id ?? undefined,
        modelVersion: r.model_version ?? undefined,
        openedAt: Number(r.opened_at),
        updatedAt: Number(r.updated_at ?? r.opened_at),
        isPaper: true as const
      };
    });

    const orders: PaperOrder[] = ordRows.map(r => ({
      id: r.id,
      accountId: r.account_id,
      userId: r.user_id ?? 'local-admin',
      dedupKey: r.dedup_key ?? undefined,
      idempotencyKey: r.idempotency_key ?? undefined,
      instrument: r.instrument,
      direction: r.direction,
      orderType: r.order_type,
      timeInForce: r.time_in_force ?? 'GTC',
      quantity: Number(r.quantity),
      requestedPrice: Number(r.requested_price),
      stopPrice: r.stop_price != null ? Number(r.stop_price) : undefined,
      limitPrice: r.limit_price != null ? Number(r.limit_price) : undefined,
      fillPrice: r.fill_price != null ? Number(r.fill_price) : undefined,
      filledQty: Number(r.filled_qty ?? 0),
      stopLoss: Number(r.stop_loss ?? 0),
      takeProfit: Number(r.take_profit ?? 0),
      leverage: Number(r.leverage ?? 1),
      status: r.status,
      fees: Number(r.fees ?? 0),
      slippageCost: Number(r.slippage_cost ?? 0),
      rejectionReason: r.rejection_reason ?? undefined,
      quoteProvider: r.quote_provider ?? undefined,
      quoteTimestamp: r.quote_timestamp != null ? Number(r.quote_timestamp) : undefined,
      executionTimestamp: r.execution_timestamp != null ? Number(r.execution_timestamp) : undefined,
      source: r.source ?? 'MANUAL',
      strategyId: r.strategy_id ?? undefined,
      signalId: r.signal_id ?? undefined,
      modelVersion: r.model_version ?? undefined,
      confidenceScore: r.confidence_score != null ? Number(r.confidence_score) : undefined,
      decisionReason: r.decision_reason ?? undefined,
      version: Number(r.version ?? 1),
      createdAt: r.created_at ? new Date(r.created_at).getTime() : Date.now(),
      updatedAt: r.updated_at ? new Date(r.updated_at).getTime() : Date.now(),
      isPaper: true as const
    }));

    const trades: PaperTradeRecord[] = trdRows.map(r => ({
      id: r.id,
      accountId: r.account_id,
      instrument: r.instrument,
      direction: r.direction,
      quantity: Number(r.quantity),
      entryPrice: Number(r.entry_price),
      exitPrice: Number(r.exit_price),
      grossPnl: Number(r.gross_pnl),
      fees: Number(r.fees),
      netPnl: Number(r.net_pnl),
      openedAt: Number(r.opened_at),
      closedAt: Number(r.closed_at),
      holdingDurationMs: Number(r.holding_duration_ms ?? Math.max(0, Number(r.closed_at) - Number(r.opened_at))),
      closeReason: r.close_reason,
      source: r.source ?? 'MANUAL',
      strategyId: r.strategy_id ?? undefined,
      signalId: r.signal_id ?? undefined,
      modelVersion: r.model_version ?? undefined,
      isPaper: true as const
    }));

    const ledger: PaperLedgerEntry[] = txRows.map(r => ({
      id: r.id,
      accountId: r.account_id,
      txType: r.tx_type,
      amount: Number(r.amount),
      balanceAfter: Number(r.balance_after),
      referenceId: r.reference_id ?? undefined,
      description: `${r.tx_type} (${r.reference_id ?? ''})`,
      timestamp: r.created_at ? new Date(r.created_at).getTime() : Date.now()
    }));

    const activities: PaperActivityLogEntry[] = actRows.map(r => ({
      id: r.id,
      accountId: r.account_id,
      userId: r.user_id,
      category: r.category,
      instrument: r.instrument ?? undefined,
      message: r.message,
      metadata: r.metadata_json ?? {},
      timestamp: Number(r.created_at)
    }));

    const riskConfigs = cfgRows.map(r => ({
      accountId: r.account_id as string,
      config: r.config_json as RiskConfig,
      killSwitch: {
        active: Boolean(r.kill_switch_active),
        reason: r.kill_switch_reason ?? undefined,
        updatedAt: Number(r.kill_switch_updated_at ?? Date.now()),
        auditLog: Array.isArray(r.kill_switch_audit_json) ? r.kill_switch_audit_json : []
      }
    }));

    return { accounts, orders, positions, trades, ledger, activities, riskConfigs };
  }
};
