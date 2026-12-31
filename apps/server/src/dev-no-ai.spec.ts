import request from 'supertest';
import { createApp } from './app';
import { config } from './config';

test('dev keeps the scanner online without contacting ML or exposing AI routes', async () => {
  const previous = config.aiEnabled;
  config.aiEnabled = false;
  const { app, close } = createApp();
  const fetchMock = jest.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('unexpected network call'));
  try {
    const api = request(app);
    await api.get('/health').expect(200);
    await api.get('/api/v1/features').expect(200, { aiEnabled: false });
    const health = await api.get('/api/v1/breakouts/health').expect(200);
    expect(health.body).toMatchObject({ scannerReady: true, mlServiceReachable: false });
    for (const path of ['/ascent-ai', '/ai/summary', '/ml', '/order-flow/ml-features',
      '/strategies/v2/timemachine', '/breakouts/setups/123/simulate']) {
      const result = await api.post('/api/v1' + path).expect(404);
      expect(result.body.code).toBe('AI_DISABLED');
    }
    expect(fetchMock).not.toHaveBeenCalled();
  } finally {
    fetchMock.mockRestore();
    close();
    config.aiEnabled = previous;
  }
});
