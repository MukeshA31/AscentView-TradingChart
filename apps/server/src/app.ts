import http from 'http';
import crypto from 'crypto';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import { WebSocketServer, WebSocket } from 'ws';
import { config } from './config';
import { checkDatabaseHealth } from './modules/persistence/pg-repository.service';
import { pingRedis } from './modules/distributed/redis-distributed.service';
import { marketRouter } from './modules/market/market.router';
import { indicatorsRouter } from './modules/indicators/indicators.router';
import { ensureLiveSymbol, stepMarketTicks, refreshLiveQuotesBatch, pollAndEmitXauUsdTick } from './modules/market/market.service';
import { canonicalizeInstrumentSymbol } from './modules/market/instrument-mapping.service';
import { getLatestXauUsdSnapshot, XauUsdQuoteSnapshot } from './modules/market/xauusd-provider.service';
import { authRouter } from './modules/auth/auth.router';
import { adminRouter } from './modules/admin/admin.router';
import { analysisRouter } from './modules/analysis/analysis.router';
import { strategiesRouter } from './modules/strategies/strategies.router';
import { strategiesV2Router } from './modules/strategies-v2/strategies-v2.router';
import { riskPaperRouter } from './modules/risk-paper/risk-paper.router';
import { getRiskDashboardSnapshot, onPaperEvent, processPaperQuoteTick } from './modules/risk-paper/paper-trading.service';
import { notesRouter } from './modules/notes/notes.router';
import { orderflowRouter } from './modules/orderflow/orderflow.router';
import { footprintRouter, permitted } from './modules/orderflow/footprint.router';
import { sharedStore } from './modules/orderflow/trade-store';
import { getInstrumentSpecification } from './modules/market/instrument-registry.service';
import { authStore } from './modules/auth/auth.store';
import { checkFeatureAccess } from './modules/auth/entitlement.service';
import { breakoutRouter } from './modules/breakout/breakout.router';
import { executionRouter } from './modules/execution/execution.router';
import { saasRouter } from './modules/saas/saas.router';
import { protectedRouter } from './modules/protected/protected.router';
import { verifyAccessToken } from './modules/auth/token.service';
import { isSessionActive, onSessionRevoked } from './modules/auth/session.service';
import { rateLimiter } from './middleware/rate-limiter';
import { errorHandler } from './middleware/error-handler';

export function createApp(): { app: express.Application; server: http.Server; wss: WebSocketServer; close: () => void } {
  const app = express();
  const server = http.createServer(app);
  const wss = new WebSocketServer({ server });

  // Security & Global Middlewares
  app.use(helmet({ contentSecurityPolicy: false }));
  app.use(cors({ origin: config.corsOrigin, credentials: true }));
  app.use(express.json());
  app.use((req, res, next) => {
    const reqId = String(req.header('x-request-id') || `req_${crypto.randomUUID().slice(0, 12)}`);
    res.setHeader('x-request-id', reqId);
    next();
  });
  app.use(rateLimiter({ capacity: 120, refillPerSecond: 20 }));

  // Healthcheck endpoints
  app.get('/health', (req, res) => {
    res.json({
      status: 'ok',
      health: 'healthy',
      timestamp: Date.now(),
      service: 'ascentview-server',
      environment: config.nodeEnv,
      version: '1.0.0',
      uptimeSeconds: Math.floor(process.uptime()),
      memoryUsage: {
        rssMB: Math.round(process.memoryUsage().rss / 1024 / 1024),
        heapUsedMB: Math.round(process.memoryUsage().heapUsed / 1024 / 1024)
      },
      webSocketClients: wss.clients.size
    });
  });

  app.get('/health/liveness', (req, res) => {
    res.status(200).send('OK');
  });

  app.get('/health/readiness', async (_req, res) => {
    const isReady = !!server && !!wss;
    if (!isReady) {
      res.status(503).json({ status: 'unavailable' });
      return;
    }
    const [dbHealth, redisHealth] = await Promise.all([
      config.nodeEnv === 'test' ? Promise.resolve({ connected: false, latencyMs: 0, error: 'skipped-in-test' }) : checkDatabaseHealth(),
      config.nodeEnv === 'test' ? Promise.resolve({ connected: false, latencyMs: 0, error: 'skipped-in-test' }) : pingRedis()
    ]);
    res.status(200).json({
      status: 'ready',
      wsReady: true,
      postgres: dbHealth,
      redis: redisHealth
    });
  });

  // REST API Routes
  app.use(`${config.apiPrefix}/auth`, authRouter);
  app.use(`${config.apiPrefix}/admin`, adminRouter);
  app.get(`${config.apiPrefix}/features`, (_req,res) => {
    res.set('Cache-Control','no-store').json({aiEnabled:config.aiEnabled});
  });
  if (config.aiEnabled) {
    const { ascentAiRouter } = require('./modules/ascent-ai/ascent-ai.router') as typeof import('./modules/ascent-ai/ascent-ai.router');
    app.use(`${config.apiPrefix}/ascent-ai`, ascentAiRouter);
  } else {
    app.use(['/ascent-ai','/ai','/ml','/order-flow/ml-features','/strategies/v2/timemachine',
      '/breakouts/setups/:id/simulate'].map(path=>config.apiPrefix+path), (_req,res) => {
      res.status(404).json({code:'AI_DISABLED',error:'AI and ML are disabled'});
    });
  }
  app.use(`${config.apiPrefix}/analysis`, analysisRouter);
  app.use(`${config.apiPrefix}/strategies/v2`, strategiesV2Router);
  app.use(`${config.apiPrefix}/strategies`, strategiesRouter);
  app.use(`${config.apiPrefix}/paper`, riskPaperRouter);
  app.use(`${config.apiPrefix}/notes`, notesRouter);
  app.use(`${config.apiPrefix}/orderflow`, orderflowRouter);
  app.use(`${config.apiPrefix}/order-flow`, footprintRouter);
  app.use(`${config.apiPrefix}/breakouts`, breakoutRouter);
  app.use('/api/orderflow', orderflowRouter);
  app.use(`${config.apiPrefix}/execution`, executionRouter);
  app.use(`${config.apiPrefix}/saas`, saasRouter);
  app.use(`${config.apiPrefix}/market`, marketRouter);
  app.use(`${config.apiPrefix}/indicators`, indicatorsRouter);
  app.use(`${config.apiPrefix}`, protectedRouter);

  // Centralized Error Handling
  app.use(errorHandler);

  // Real-time WebSocket Hub with Active Symbol Tick Streaming & Session Enforcement
  const subscriptions = new Map<WebSocket, Set<string>>();
  const socketSessions = new Map<WebSocket, { userId: string; sessionId: string }>();

  const unsubscribeRevoked = onSessionRevoked((revokedSessionId, _userId, reason) => {
    for (const [client, meta] of socketSessions.entries()) {
      if (meta.sessionId === revokedSessionId) {
        if (client.readyState === WebSocket.OPEN) {
          client.send(JSON.stringify({ type: 'SESSION_REVOKED', reason }));
          client.close(4001, 'Session revoked');
        }
        subscriptions.delete(client);
        socketSessions.delete(client);
      }
    }
  });

  const unsubscribePaper = onPaperEvent(event => {
    if (wss.clients.size === 0) return;
    const msg = JSON.stringify(event);
    for (const client of wss.clients) {
      if (client.readyState === WebSocket.OPEN) {
        const meta = socketSessions.get(client);
        if (meta && meta.userId === event.userId) {
          client.send(msg);
        }
      }
    }
  });

  // Periodic external quote refresh (Yahoo Finance / Binance) outside unit tests
  let quoteRefreshInterval: NodeJS.Timeout | undefined;
  if (config.nodeEnv !== 'test' && process.env.NODE_ENV !== 'test') {
    refreshLiveQuotesBatch().catch(() => {});
    quoteRefreshInterval = setInterval(() => {
      refreshLiveQuotesBatch().catch(() => {});
    }, 5000);
  }

  // High-frequency Real-Time Tick Broadcast Loop (every 1000ms / 1s)
  const broadcastInterval = setInterval(() => {
    const updates = stepMarketTicks(Date.now());
    for (const tick of updates) {
      if (tick.symbol !== 'FX:XAUUSD') {
        processPaperQuoteTick({
          symbol: tick.symbol,
          bid: tick.price,
          ask: tick.price,
          mid: tick.price,
          last: tick.price,
          spread: 0,
          provider: 'market-feed',
          freshness: 'LIVE',
          timestamp: tick.timestamp,
          marketOpen: true,
          isModeledQuote: true
        });
      }
    }
    if (wss.clients.size === 0) return;

    for (const tick of updates) {
      const tickPayload = JSON.stringify({
        type: 'TICK',
        symbol: tick.symbol,
        wsPublishedTimestamp: Date.now(),
        candle: {
          timestamp: tick.timestamp,
          open: tick.price,
          high: tick.price,
          low: tick.price,
          close: tick.price,
          volume: tick.volume
        }
      });

      for (const client of wss.clients) {
        if (client.readyState === WebSocket.OPEN) {
          const clientSubs = subscriptions.get(client);
          if (!clientSubs || clientSubs.has(tick.symbol) || clientSubs.has('*')) {
            client.send(tickPayload);
          }
        }
      }
    }
  }, 1000);

  function serializeXauWsMessage(
    snapshot: XauUsdQuoteSnapshot,
    msgType: 'TICK' | 'QUOTE_STATUS',
    volume: number,
    wsPublishedTimestamp: number = Date.now()
  ): string {
    return JSON.stringify({
      type: msgType,
      symbol: 'FX:XAUUSD',
      provider: snapshot.provider,
      providerName: snapshot.providerName,
      providerSymbol: snapshot.providerSymbol,
      priceSemantics: snapshot.priceSemantics,
      pricePrecision: snapshot.pricePrecision,
      bid: snapshot.bid,
      ask: snapshot.ask,
      mid: snapshot.mid,
      spread: snapshot.spread,
      freshness: snapshot.freshness,
      marketOpen: snapshot.marketOpen,
      providerEventTimestamp: snapshot.providerEventTimestamp,
      backendReceivedTimestamp: snapshot.backendReceivedTimestamp,
      backendProcessedTimestamp: snapshot.backendProcessedTimestamp,
      wsPublishedTimestamp,
      candle: {
        timestamp: snapshot.providerEventTimestamp,
        open: snapshot.mid,
        high: snapshot.mid,
        low: snapshot.mid,
        close: snapshot.mid,
        volume,
      },
    });
  }

  // Real-Time Spot XAU/USD Provider Stream Loop (Swissquote Live5 BBO, no synthetic noise)
  let xauPollInterval: NodeJS.Timeout | undefined;
  let lastXauStatusPush = 0;
  if (config.nodeEnv !== 'test' && process.env.NODE_ENV !== 'test') {
    xauPollInterval = setInterval(async () => {
      let hasXauSubscriber = false;
      for (const client of wss.clients) {
        if (client.readyState === WebSocket.OPEN) {
          const subs = subscriptions.get(client);
          if (subs && (subs.has('FX:XAUUSD') || subs.has('*'))) {
            hasXauSubscriber = true;
            break;
          }
        }
      }
      const paperSnap = getRiskDashboardSnapshot();
      const hasPaperXau =
        paperSnap.openPositions.some(p => p.instrument === 'XAUUSD') ||
        paperSnap.pendingOrders.some(o => o.instrument === 'XAUUSD');

      if (!hasXauSubscriber && !hasPaperXau) return;

      const { snapshot, changed } = await pollAndEmitXauUsdTick().catch(() => ({
        snapshot: getLatestXauUsdSnapshot(),
        changed: false,
      }));
      if (!snapshot) return;

      processPaperQuoteTick({
        symbol: 'XAUUSD',
        bid: snapshot.bid,
        ask: snapshot.ask,
        mid: snapshot.mid,
        last: snapshot.mid,
        spread: snapshot.spread,
        provider: snapshot.providerName ?? snapshot.provider,
        freshness: snapshot.freshness,
        timestamp: snapshot.backendProcessedTimestamp ?? Date.now(),
        marketOpen: snapshot.marketOpen,
        isModeledQuote: false
      });

      if (!hasXauSubscriber || wss.clients.size === 0) return;

      const now = Date.now();
      if (!changed && now - lastXauStatusPush < 3000) return;
      lastXauStatusPush = now;

      const msgPayload = serializeXauWsMessage(snapshot, changed ? 'TICK' : 'QUOTE_STATUS', changed ? 1 : 0, now);

      for (const client of wss.clients) {
        if (client.readyState === WebSocket.OPEN) {
          const subs = subscriptions.get(client);
          if (subs && (subs.has('FX:XAUUSD') || subs.has('*'))) {
            client.send(msgPayload);
          }
        }
      }
    }, 1000);
  }

  wss.on('connection', (ws: WebSocket, req: http.IncomingMessage) => {
    subscriptions.set(ws, new Set());
    try {
      const url = new URL(req.url || '/', 'http://localhost');
      const token = url.searchParams.get('token');
      if (token) {
        const payload = verifyAccessToken(token);
        if (!payload || !isSessionActive(payload.sid)) {
          ws.send(JSON.stringify({ type: 'SESSION_REVOKED', reason: 'INVALID_OR_REVOKED_SESSION' }));
          ws.close(4001, 'Invalid or revoked session');
          return;
        }
        socketSessions.set(ws, { userId: payload.sub, sessionId: payload.sid });
      }
    } catch {
      // Public guest connection
    }

    ws.send(JSON.stringify({ type: 'WELCOME', message: 'Connected to AscentView Market Stream' }));

    let flowTimer: NodeJS.Timeout | undefined;
    let lastSubscribe = 0;
    ws.on('message', (message: string) => {
      try {
        const data = JSON.parse(message.toString());
        if (data.type === 'AUTH' && data.token) {
          const payload = verifyAccessToken(String(data.token));
          if (!payload || !isSessionActive(payload.sid)) {
            ws.send(JSON.stringify({ type: 'SESSION_REVOKED', reason: 'INVALID_OR_REVOKED_SESSION' }));
            ws.close(4001, 'Invalid or revoked session');
            return;
          }
          socketSessions.set(ws, { userId: payload.sub, sessionId: payload.sid });
          ws.send(JSON.stringify({ type: 'AUTHENTICATED', sessionId: payload.sid }));
          return;
        }
        if (data.type === 'UNSUBSCRIBE_ORDERFLOW') {
          clearInterval(flowTimer);
          return;
        }
        if (data.type === 'SUBSCRIBE_ORDERFLOW') {
          if (Date.now()-lastSubscribe < 1000) return;
          lastSubscribe = Date.now();
          clearInterval(flowTimer);
          const symbol = data.symbol;
          if (!permitted() || typeof symbol !== 'string' || symbol.length>64 ||
              !getInstrumentSpecification(symbol)?.orderFlow.footprint || !/^BINANCE:[A-Z]+$/.test(symbol)) return;
          const token = String(data.token ?? '');
          const publish = () => {
            const claim = verifyAccessToken(token);
            const session = claim && isSessionActive(claim.sid);
            const user = claim && authStore.users.find(u=>u.id===claim.sub);
            if (!user || !session || session.userId !== user.id || user.accountStatus !== 'active' ||
                !checkFeatureAccess(user,'maxChartsPerWorkspace',0).allowed) {
              clearInterval(flowTimer);
              ws.send(JSON.stringify({type:'AUTH_ERROR'}));
              return;
            }
            if (ws.bufferedAmount > 65536) return;
            const feed = sharedStore(symbol).feed;
            const last = feed.snapshot().at(-1);
            ws.send(JSON.stringify({type:'orderflow:quality:update',symbol,provider:'binance',
              status:feed.status(),sequence:last?.tradeId,timestamp:Date.now(),gap:feed.gap()}));
          };
          flowTimer = setInterval(publish,1000);
          publish();
          return;
        }
        if (data.type === 'SUBSCRIBE_PRIVATE') {
          const meta = socketSessions.get(ws);
          if (!meta || !isSessionActive(meta.sessionId)) {
            ws.send(JSON.stringify({ type: 'AUTH_ERROR', error: 'Active authenticated session required' }));
            return;
          }
          ws.send(JSON.stringify({ type: 'PRIVATE_SUBSCRIBED', channel: data.channel || 'account' }));
          return;
        }
        if (data.type === 'PING') {
          ws.send(JSON.stringify({ type: 'PONG', ts: Date.now() }));
          return;
        }
        if (data.type === 'UNSUBSCRIBE' && data.symbol) {
          const sym = canonicalizeInstrumentSymbol(String(data.symbol));
          const subs = subscriptions.get(ws);
          if (subs) subs.delete(sym);
          ws.send(JSON.stringify({ type: 'UNSUBSCRIBED', symbol: sym }));
          return;
        }
        if (data.type === 'SUBSCRIBE' && data.symbol) {
          const sym = canonicalizeInstrumentSymbol(String(data.symbol));
          ensureLiveSymbol(sym);
          let subs = subscriptions.get(ws);
          if (!subs) {
            subs = new Set();
            subscriptions.set(ws, subs);
          }
          if (data.replace === true) {
            subs.clear();
          }
          subs.add(sym);
          ws.send(JSON.stringify({ type: 'SUBSCRIBED', symbol: sym }));
          if (sym === 'FX:XAUUSD') {
            pollAndEmitXauUsdTick()
              .then(({ snapshot }) => {
                if (!snapshot || ws.readyState !== WebSocket.OPEN) return;
                ws.send(serializeXauWsMessage(snapshot, 'TICK', 0));
              })
              .catch(() => {});
          }
        }
      } catch (err) {
        // Ignore malformed client messages
      }
    });

    ws.on('close', () => {
      clearInterval(flowTimer);
      subscriptions.delete(ws);
      socketSessions.delete(ws);
    });
  });

  const close = () => {
    unsubscribeRevoked();
    unsubscribePaper();
    clearInterval(broadcastInterval);
    if (xauPollInterval) clearInterval(xauPollInterval);
    if (quoteRefreshInterval) clearInterval(quoteRefreshInterval);
    for (const client of wss.clients) {
      client.terminate();
    }
    wss.close();
  };

  return { app, server, wss, close };
}
