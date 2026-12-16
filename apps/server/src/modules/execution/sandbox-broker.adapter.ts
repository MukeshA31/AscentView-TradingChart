import crypto from 'crypto';
import {
  BrokerAccountInfo,
  BrokerCredentialsInput,
  BrokerExecutionReport,
  BrokerInstrumentSpec,
  BrokerOrderRecord,
  BrokerPositionRecord,
  BrokerQuote,
  BrokerSubmitOrderRequest,
  IBrokerAdapter
} from './execution.types';

const SANDBOX_SPECS: Record<string, BrokerInstrumentSpec> = {
  XAUUSD: {
    instrument: 'XAUUSD',
    tickSize: 0.01,
    minQty: 0.01,
    lotStep: 0.01,
    contractMultiplier: 1,
    supportedOrderTypes: ['MARKET', 'LIMIT', 'STOP', 'STOP_LOSS', 'TAKE_PROFIT', 'TRAILING_STOP']
  },
  EURUSD: {
    instrument: 'EURUSD',
    tickSize: 0.0001,
    minQty: 0.01,
    lotStep: 0.01,
    contractMultiplier: 1000,
    supportedOrderTypes: ['MARKET', 'LIMIT', 'STOP', 'STOP_LIMIT', 'STOP_LOSS', 'TAKE_PROFIT']
  },
  BTCUSDT: {
    instrument: 'BTCUSDT',
    tickSize: 0.01,
    minQty: 0.001,
    lotStep: 0.001,
    contractMultiplier: 1,
    supportedOrderTypes: ['MARKET', 'LIMIT', 'STOP_LOSS', 'TAKE_PROFIT']
  }
};

export class SandboxBrokerAdapter implements IBrokerAdapter {
  readonly brokerId = 'ascentview-sandbox';
  readonly isSandboxOnly = true;

  private connected = false;
  private simulateTimeout = false;
  private simulateOutage = false;
  private partialFillRatio = 1.0;

  private balance = 100_000;
  private usedMargin = 0;
  private readonly orders = new Map<string, BrokerOrderRecord>();
  private readonly idempotencyMap = new Map<string, string>(); // idempotencyKey -> brokerOrderId
  private readonly positions = new Map<string, BrokerPositionRecord>();
  private readonly executions: BrokerExecutionReport[] = [];

  setTestFaultInjection(opts: { simulateTimeout?: boolean; simulateOutage?: boolean; partialFillRatio?: number }): void {
    if (opts.simulateTimeout !== undefined) this.simulateTimeout = opts.simulateTimeout;
    if (opts.simulateOutage !== undefined) this.simulateOutage = opts.simulateOutage;
    if (opts.partialFillRatio !== undefined) this.partialFillRatio = opts.partialFillRatio;
  }

  async authenticate(credentials: BrokerCredentialsInput): Promise<BrokerAccountInfo> {
    if (!credentials.apiKey || !credentials.apiSecret) {
      throw new Error('Missing broker API credentials');
    }
    this.connected = true;
    return this.getAccountInfo();
  }

  async getAccountInfo(): Promise<BrokerAccountInfo> {
    if (this.simulateOutage) {
      throw new Error('Sandbox broker unavailable (simulated outage)');
    }
    const unrealized = Array.from(this.positions.values()).reduce((s, p) => s + p.unrealizedPnl, 0);
    const equity = this.balance + unrealized;
    return {
      brokerAccountId: 'sbx_demo_001',
      brokerName: 'AscentView Sandbox Broker',
      accountType: 'DEMO_SANDBOX',
      currency: 'USD',
      balance: Number(this.balance.toFixed(2)),
      equity: Number(equity.toFixed(2)),
      usedMargin: Number(this.usedMargin.toFixed(2)),
      availableMargin: Number(Math.max(0, equity - this.usedMargin).toFixed(2)),
      supportedInstruments: Object.keys(SANDBOX_SPECS),
      supportedOrderTypes: ['MARKET', 'LIMIT', 'STOP', 'STOP_LIMIT', 'STOP_LOSS', 'TAKE_PROFIT', 'TRAILING_STOP'],
      liveTradingPermitted: false,
      connected: this.connected,
      lastHeartbeatAt: Date.now()
    };
  }

  async getInstrumentSpec(instrument: string): Promise<BrokerInstrumentSpec | null> {
    const key = instrument.replace(/^FX:/i, '').toUpperCase();
    return SANDBOX_SPECS[key] ?? null;
  }

  async getQuote(instrument: string): Promise<BrokerQuote | null> {
    const key = instrument.replace(/^FX:/i, '').toUpperCase();
    if (key === 'XAUUSD') return { instrument: 'XAUUSD', bid: 2000.0, ask: 2000.3, timestamp: Date.now() };
    if (key === 'EURUSD') return { instrument: 'EURUSD', bid: 1.085, ask: 1.0852, timestamp: Date.now() };
    if (key === 'BTCUSDT') return { instrument: 'BTCUSDT', bid: 52000, ask: 52010, timestamp: Date.now() };
    return null;
  }

  async submitOrder(req: BrokerSubmitOrderRequest): Promise<BrokerOrderRecord> {
    if (!this.connected) throw new Error('Broker not authenticated');
    if (this.simulateOutage) throw new Error('Broker connection outage');

    const existingBrokerId = this.idempotencyMap.get(req.idempotencyKey);
    if (existingBrokerId && this.orders.has(existingBrokerId)) {
      return this.orders.get(existingBrokerId)!;
    }

    const spec = await this.getInstrumentSpec(req.instrument);
    if (!spec) {
      throw new Error(`Unsupported broker instrument: ${req.instrument}`);
    }
    if (!spec.supportedOrderTypes.includes(req.orderType)) {
      throw new Error(`Order type ${req.orderType} not supported for ${req.instrument}`);
    }

    const brokerOrderId = `sbo_${crypto.randomUUID().slice(0, 10)}`;
    const now = Date.now();
    const quote = (await this.getQuote(req.instrument))!;
    const fillBase = req.direction === 'LONG' ? quote.ask : quote.bid;
    const filledQty = req.orderType === 'MARKET' ? Number((req.quantity * this.partialFillRatio).toFixed(4)) : 0;

    const record: BrokerOrderRecord = {
      brokerOrderId,
      clientOrderId: req.clientOrderId,
      idempotencyKey: req.idempotencyKey,
      instrument: spec.instrument,
      direction: req.direction,
      orderType: req.orderType,
      quantity: req.quantity,
      filledQty,
      avgFillPrice: filledQty > 0 ? fillBase : undefined,
      status:
        req.orderType === 'MARKET'
          ? this.partialFillRatio < 1
            ? 'PARTIALLY_FILLED'
            : 'FILLED'
          : 'ACKNOWLEDGED',
      submittedAt: now,
      updatedAt: now,
      latencyMs: 12
    };

    this.orders.set(brokerOrderId, record);
    this.idempotencyMap.set(req.idempotencyKey, brokerOrderId);

    if (filledQty > 0) {
      const fee = Number((fillBase * filledQty * spec.contractMultiplier * 0.0005).toFixed(2));
      this.balance -= fee;
      this.usedMargin += Number((fillBase * filledQty * spec.contractMultiplier * 0.1).toFixed(2));
      const pos: BrokerPositionRecord = {
        brokerPositionId: `sbp_${crypto.randomUUID().slice(0, 8)}`,
        instrument: spec.instrument,
        direction: req.direction,
        quantity: filledQty,
        avgEntryPrice: fillBase,
        currentPrice: fillBase,
        unrealizedPnl: 0,
        realizedPnl: -fee,
        stopLoss: req.stopLoss,
        takeProfit: req.takeProfit
      };
      this.positions.set(pos.brokerPositionId, pos);
      this.executions.unshift({
        executionId: `sbx_${crypto.randomUUID().slice(0, 8)}`,
        brokerOrderId,
        clientOrderId: req.clientOrderId,
        instrument: spec.instrument,
        direction: req.direction,
        fillQty: filledQty,
        fillPrice: fillBase,
        slippage: Math.abs(quote.ask - quote.bid) * 0.5,
        fee,
        timestamp: now
      });
    }

    // If timeout fault injection is enabled, order WAS recorded on broker but acknowledgement times out!
    if (this.simulateTimeout) {
      throw new Error('TIMEOUT: Broker submission timed out after dispatch');
    }

    return record;
  }

  async modifyOrder(
    brokerOrderId: string,
    patch: { limitPrice?: number; stopPrice?: number; stopLoss?: number; takeProfit?: number }
  ): Promise<BrokerOrderRecord> {
    const existing = this.orders.get(brokerOrderId);
    if (!existing) throw new Error(`Order ${brokerOrderId} not found`);
    existing.updatedAt = Date.now();
    if (patch.limitPrice !== undefined && existing.avgFillPrice === undefined) {
      existing.avgFillPrice = patch.limitPrice;
    }
    return existing;
  }

  async cancelOrder(brokerOrderId: string): Promise<BrokerOrderRecord> {
    const existing = this.orders.get(brokerOrderId);
    if (!existing) throw new Error(`Order ${brokerOrderId} not found`);
    if (existing.status === 'FILLED') {
      throw new Error(`Cannot cancel already filled order ${brokerOrderId}`);
    }
    existing.status = 'CANCELLED';
    existing.updatedAt = Date.now();
    return existing;
  }

  async getOpenOrders(): Promise<BrokerOrderRecord[]> {
    return Array.from(this.orders.values()).filter(
      o => o.status === 'ACKNOWLEDGED' || o.status === 'SUBMITTED' || o.status === 'PARTIALLY_FILLED'
    );
  }

  async getOpenPositions(): Promise<BrokerPositionRecord[]> {
    return Array.from(this.positions.values());
  }

  async getOrderStatus(clientOrderId: string): Promise<BrokerOrderRecord | null> {
    for (const o of this.orders.values()) {
      if (o.clientOrderId === clientOrderId) return o;
    }
    return null;
  }

  async getExecutionReports(): Promise<BrokerExecutionReport[]> {
    return [...this.executions];
  }

  async getHistoricalTrades(): Promise<BrokerExecutionReport[]> {
    return [...this.executions];
  }

  closePositionLocal(brokerPositionId: string): boolean {
    const pos = this.positions.get(brokerPositionId);
    if (!pos) return false;
    this.positions.delete(brokerPositionId);
    this.usedMargin = Math.max(0, this.usedMargin - pos.avgEntryPrice * pos.quantity * 0.1);
    return true;
  }
}
