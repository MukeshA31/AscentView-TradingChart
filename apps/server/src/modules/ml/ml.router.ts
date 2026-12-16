import { Router, Request, Response } from 'express';
import { getCandlesWithLiveFallback } from '../market/market.service';
import { trainChronologicalModel } from './ml-training.service';
import {
  getMlMonitoringSnapshot,
  listModels,
  promoteModel,
  registerModel,
  rollbackModel,
  runMlInference
} from './ml-registry.service';
import { MlServiceHttpClient, MlServiceUnavailableError } from './ml-client.service';

export const mlRouter = Router();

mlRouter.get('/health', async (_req: Request, res: Response) => {
  const client = new MlServiceHttpClient();
  if (!client.isConfigured()) {
    res.json({ ok: true, mode: 'embedded-ts', pythonConfigured: false });
    return;
  }
  try {
    const h = await client.checkHealth();
    res.json({ ok: true, mode: 'python-fastapi', pythonConfigured: true, upstream: h });
  } catch (err: any) {
    res.status(503).json({
      ok: false,
      mode: 'python-fastapi',
      pythonConfigured: true,
      error: err?.message ?? 'Python ML service unavailable'
    });
  }
});

mlRouter.get('/models', (_req: Request, res: Response) => {
  res.json({ ok: true, models: listModels() });
});

mlRouter.post('/train', async (req: Request, res: Response) => {
  try {
    const instrument = String(req.body?.instrument ?? 'XAUUSD');
    const timeframe = String(req.body?.timeframe ?? '15m');
    const name = String(req.body?.name ?? `${instrument}-${timeframe}-direction`);
    const version = String(req.body?.version ?? `v${Date.now()}`);
    const taskType = req.body?.taskType ?? 'DIRECTION_CLASSIFICATION';
    const horizonBars = Number(req.body?.horizonBars ?? 4);
    let candles = Array.isArray(req.body?.candles) ? req.body.candles : [];

    if (candles.length === 0) {
      const history = await getCandlesWithLiveFallback(instrument, timeframe, 300);
      candles = history.candles;
    }

    const client = new MlServiceHttpClient();
    if (client.isConfigured()) {
      const remote = await client.trainRemote({
        instrument,
        timeframe,
        horizon_bars: horizonBars,
        candles
      });
      res.json({ ok: true, source: 'python-fastapi', model: remote.model });
      return;
    }

    const model = trainChronologicalModel({
      name,
      version,
      taskType,
      instrument,
      timeframe,
      candles,
      horizonBars
    });

    registerModel(model);
    res.json({ ok: true, source: 'embedded-ts', model });
  } catch (err: any) {
    const code = err instanceof MlServiceUnavailableError ? 503 : 400;
    res.status(code).json({ ok: false, error: err?.message ?? 'Training failed' });
  }
});

mlRouter.post('/models/:id/promote', (req: Request, res: Response) => {
  try {
    const model = promoteModel(String(req.params.id));
    res.json({ ok: true, model });
  } catch (err: any) {
    res.status(400).json({ ok: false, error: err?.message ?? 'Promote failed' });
  }
});

mlRouter.post('/models/:id/rollback', (req: Request, res: Response) => {
  try {
    const model = rollbackModel(String(req.params.id));
    res.json({ ok: true, model });
  } catch (err: any) {
    res.status(400).json({ ok: false, error: err?.message ?? 'Rollback failed' });
  }
});

mlRouter.post('/predict', async (req: Request, res: Response) => {
  try {
    const modelId = String(req.body?.modelId ?? '');
    const instrument = String(req.body?.instrument ?? 'XAUUSD');
    const timeframe = String(req.body?.timeframe ?? '15m');
    let candles = Array.isArray(req.body?.candles) ? req.body.candles : [];

    if (candles.length === 0) {
      const history = await getCandlesWithLiveFallback(instrument, timeframe, 100);
      candles = history.candles;
    }

    const client = new MlServiceHttpClient();
    if (client.isConfigured()) {
      const remote = await client.predictRemote({
        model_id: modelId,
        model_version: typeof req.body?.modelVersion === 'string' ? req.body.modelVersion : undefined,
        candles
      });
      res.json({ ok: true, source: 'python-fastapi', prediction: remote.prediction });
      return;
    }

    const prediction = runMlInference({ modelId, instrument, timeframe, candles });
    res.json({ ok: true, source: 'embedded-ts', prediction });
  } catch (err: any) {
    const code = err instanceof MlServiceUnavailableError ? 503 : 400;
    res.status(code).json({ ok: false, error: err?.message ?? 'Inference failed' });
  }
});

mlRouter.get('/monitoring', (_req: Request, res: Response) => {
  res.json({ ok: true, monitoring: getMlMonitoringSnapshot() });
});
