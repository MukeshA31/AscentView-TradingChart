import { Database } from '../../database';
import { initializePersistence } from '../persistence/pg-repository.service';
import { AscentAiPersistence, hydrateAscentAiFromPostgres } from './agent-persistence.service';
import { focus, intervals, readiness } from './history.service';
import { runCandidateTrainingJob } from './learning-pipeline.service';
import { AscentModelFamily } from './ascent-ai.types';

const families: AscentModelFamily[] = ['AscentAI-Breakout','AscentAI-Strategy','AscentAI-Regime',
  'AscentAI-Volatility','AscentAI-Risk','AscentAI-Flow'];

async function run() {
  const timeframe = process.argv[2] || '5m';
  if (!intervals.includes(timeframe) || !await initializePersistence()) throw Error('Check database and interval');
  await hydrateAscentAiFromPostgres();
  for (const instrument of focus) {
    if (process.argv[3] && process.argv[3] !== instrument) continue;
    const check = await readiness(instrument, timeframe, 12);
    console.log(JSON.stringify(check));
    if (!check.ready) continue;
    for (const modelFamily of families) {
      if (process.argv[4] && process.argv[4] !== modelFamily) continue;
      const job = await runCandidateTrainingJob({ instrument, timeframe, modelFamily,
        userId: 'research-batch', tenantId: 'org_default' });
      const candidate = AscentAiPersistence.getModelEntry(job.candidateModelId || '');
      console.log(JSON.stringify({instrument, timeframe, modelFamily, state:job.state,
        id:candidate?.id, samples:candidate?.testSamples, algorithm:candidate?.algorithm,
        pf:candidate?.metrics.oosProfitFactor, reason:job.error ?? candidate?.rejectionReason}));
      if (job.state === 'FAILED') process.exitCode = 1;
    }
  }
}

if (require.main === module) run().catch(e => { console.error(e.message); process.exitCode=1; })
  .finally(() => Database.close());
