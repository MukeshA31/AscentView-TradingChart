import { createApp } from './app';
import { config } from './config';
import { runMigrations } from './migrations/migration.runner';
import { initializePersistence as initPg } from './modules/persistence/pg-repository.service';
import { DomainPersistence as DP } from './modules/persistence/domain-persistence.service';
import { initializeAuthFromPostgres } from './modules/auth/auth.store';
import { hydrateSignalsFromPostgres } from './modules/strategies/signal-manager.service';
import { hydrateAscentAiFromPostgres } from './modules/ascent-ai/agent-persistence.service';
import { hydratePaperTradingFromDb } from './modules/risk-paper/paper-trading.service';

async function bootstrap() {
  const dbReady = await initPg();
  if (dbReady) {
    try {
      await runMigrations();
      const authCounts = await initializeAuthFromPostgres();
      const sigCount = await hydrateSignalsFromPostgres();
      const tenantData = await DP.hydrateTenantsFromDb();
      const paperAcctCount = await hydratePaperTradingFromDb();
      const mlModels = await DP.hydrateMlModelsFromDb();
      const execOrders = await DP.hydrateExecutionOrdersFromDb();
      const aiCounts = await hydrateAscentAiFromPostgres();
      console.log(
        `[Bootstrap] Hydrated PG state: users=${authCounts.users}, sessions=${authCounts.sessions}, signals=${sigCount}, tenants=${tenantData.orgs.length}, paperAccounts=${paperAcctCount}, mlModels=${mlModels.length}, execOrders=${execOrders.length}, ascentAiModels=${aiCounts.models}, learningEvents=${aiCounts.learningEvents}`
      );
    } catch (err: any) {
      console.error('[Bootstrap] Critical PostgreSQL initialization failed:', err?.message ?? err);
      if (process.env.PERSISTENCE_MODE === 'postgres') {
        process.exit(1);
      }
    }
  } else {
    console.log('[Bootstrap] PostgreSQL offline; running with in-memory fallback.');
  }

  const { server } = createApp();
  server.listen(config.port, () => {
    console.log(`[AscentView Server] Running in ${config.nodeEnv} on port ${config.port}`);
    console.log(`[AscentView Server] API Gateway mounted at ${config.apiPrefix}`);
  });
}

bootstrap().catch(err => {
  console.error('[Bootstrap] Fatal startup error:', err);
  process.exit(1);
});
