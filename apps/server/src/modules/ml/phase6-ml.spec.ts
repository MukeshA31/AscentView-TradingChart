import http from 'http';
import { ICandle } from '../market/market.service';
import { MlServiceHttpClient, MlServiceUnavailableError } from './ml-client.service';
import { buildMlFeatures } from './ml-features.service';
import { splitChronologically, trainChronologicalModel } from './ml-training.service';
import {
  clearMlRegistryForTests,
  listModels,
  promoteModel,
  registerModel,
  rollbackModel,
  runMlInference
} from './ml-registry.service';

function makeSeries(count: number, endTime = Date.now()): ICandle[] {
  const step = 15 * 60 * 1000;
  const start = endTime - count * step;
  const out: ICandle[] = [];
  let price = 2000;
  for (let i = 0; i < count; i++) {
    const open = price;
    const close = Number((open + Math.sin(i * 0.4) * 3 + 0.2).toFixed(2));
    out.push({
      timestamp: start + i * step,
      open,
      high: Math.max(open, close) + 1.5,
      low: Math.min(open, close) - 1.5,
      close,
      volume: 1000 + i
    });
    price = close;
  }
  return out;
}

describe('Phase 6: Machine Learning & Predictive Analytics', () => {
  beforeEach(() => {
    clearMlRegistryForTests();
  });

  test('prevents future data leakage in feature construction', () => {
    const candles = makeSeries(50);
    const f1 = buildMlFeatures(candles.slice(0, 40));
    const f2 = buildMlFeatures(candles);
    // Feature row at index 10 (bar 30) must be identical regardless of future bars 40..49
    expect(f1[10]).toEqual(f2[10]);
  });

  test('splits time-series chronologically without shuffling', () => {
    const items = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
    const { train, val, test } = splitChronologically(items, 0.6, 0.2);
    expect(train).toEqual([1, 2, 3, 4, 5, 6]);
    expect(val).toEqual([7, 8]);
    expect(test).toEqual([9, 10]);
  });

  test('trains reproducible chronological model and enforces validation-gated promotion & rollback', () => {
    const candles = makeSeries(120);
    const m1 = registerModel(
      trainChronologicalModel({
        name: 'xau-dir',
        version: 'v1',
        taskType: 'DIRECTION_CLASSIFICATION',
        instrument: 'XAUUSD',
        timeframe: '15m',
        candles
      })
    );
    const m2 = registerModel(
      trainChronologicalModel({
        name: 'xau-dir',
        version: 'v2',
        taskType: 'DIRECTION_CLASSIFICATION',
        instrument: 'XAUUSD',
        timeframe: '15m',
        candles
      })
    );

    expect(m1.metrics.brierScore).toBe(m2.metrics.brierScore);
    expect(m1.status).toBe('VALIDATED');

    promoteModel(m1.id);
    promoteModel(m2.id);
    expect(listModels().find(m => m.id === m2.id)!.deploymentStatus).toBe('DEPLOYED');

    rollbackModel(m2.id);
    expect(listModels().find(m => m.id === m2.id)!.deploymentStatus).toBe('ROLLED_BACK');
    expect(listModels().find(m => m.id === m1.id)!.deploymentStatus).toBe('DEPLOYED');
  });

  test('rejects stale or incomplete data during inference', () => {
    const candles = makeSeries(120);
    const model = registerModel(
      trainChronologicalModel({
        name: 'xau-dir',
        version: 'v1',
        taskType: 'DIRECTION_CLASSIFICATION',
        instrument: 'XAUUSD',
        timeframe: '15m',
        candles
      })
    );
    promoteModel(model.id);

    const pred = runMlInference({ modelId: model.id, instrument: 'XAUUSD', timeframe: '15m', candles });
    expect(pred.inputQualityStatus).toBe('OK');

    expect(() =>
      runMlInference({ modelId: model.id, instrument: 'XAUUSD', timeframe: '15m', candles: candles.slice(0, 10) })
    ).toThrow(/Incomplete input data/);

    const staleCandles = makeSeries(50, Date.now() - 48 * 3600 * 1000);
    expect(() =>
      runMlInference({ modelId: model.id, instrument: 'XAUUSD', timeframe: '15m', candles: staleCandles })
    ).toThrow(/Stale input data/);
  });

  test('MlServiceHttpClient calls FastAPI over HTTP, retries transient 5xx, and raises 503 when down without fake predictions', async () => {
    let attempts = 0;
    const server = http.createServer((req, res) => {
      if (req.url === '/health') {
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ ok: true, service: 'ascentview-ml-service' }));
        return;
      }
      if (req.url === '/predict') {
        attempts++;
        if (attempts === 1) {
          res.writeHead(503, { 'content-type': 'application/json' });
          res.end(JSON.stringify({ detail: 'Temporary overload' }));
          return;
        }
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ ok: true, prediction: { prediction_output: 'UP', probabilities: { up: 0.65, down: 0.35, sideways: 0 } } }));
        return;
      }
      res.writeHead(404);
      res.end();
    });

    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
    const addr = server.address() as any;
    const client = new MlServiceHttpClient({ baseUrl: `http://127.0.0.1:${addr.port}`, token: 'secret-tok', maxRetries: 1 });

    const h = await client.checkHealth();
    expect(h.ok).toBe(true);

    const pred = await client.predictRemote({ model_id: 'm1', candles: makeSeries(30) });
    expect(attempts).toBe(2);
    expect(pred.prediction.prediction_output).toBe('UP');

    await new Promise<void>(resolve => server.close(() => resolve()));

    // Now server is down: must throw MlServiceUnavailableError (statusCode 503), never fake a result
    await expect(client.predictRemote({ model_id: 'm1', candles: makeSeries(30) })).rejects.toThrow(MlServiceUnavailableError);
  });
});
