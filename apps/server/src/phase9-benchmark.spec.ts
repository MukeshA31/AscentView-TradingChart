import { AddressInfo } from 'net';
import { createApp } from './app';

describe('Phase 9.10: In-Process Concurrency Load & Latency Benchmark', () => {
  const { server, close } = createApp();
  let baseUrl = '';

  beforeAll(async () => {
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
    const addr = server.address() as AddressInfo;
    baseUrl = `http://127.0.0.1:${addr.port}`;
  });

  afterAll(() => {
    close();
  });

  test('benchmarks concurrent /health, /api/v1/strategies, and /api/v1/paper/dashboard requests (P50/P95/P99)', async () => {
    const endpoints = ['/health', '/health/readiness', '/api/v1/strategies', '/api/v1/paper/dashboard', '/api/v1/saas/overview'];
    const totalRequests = 100;
    const latencies: number[] = [];
    let failures = 0;

    const startAll = Date.now();
    await Promise.all(
      Array.from({ length: totalRequests }, async (_, i) => {
        const ep = endpoints[i % endpoints.length];
        const t0 = performance.now();
        const resp = await fetch(`${baseUrl}${ep}`);
        const dt = performance.now() - t0;
        latencies.push(dt);
        if (!resp.ok) failures++;
      })
    );
    const totalMs = Math.max(1, Date.now() - startAll);

    latencies.sort((a, b) => a - b);
    const p50 = latencies[Math.floor(latencies.length * 0.5)];
    const p95 = latencies[Math.floor(latencies.length * 0.95)];
    const p99 = latencies[Math.floor(latencies.length * 0.99)];
    const rps = Number(((totalRequests / totalMs) * 1000).toFixed(1));
    const memMb = Math.round(process.memoryUsage().rss / 1024 / 1024);

    console.log(
      `[LOAD BENCHMARK] requests=${totalRequests} failures=${failures} throughput=${rps} req/s P50=${p50.toFixed(1)}ms P95=${p95.toFixed(1)}ms P99=${p99.toFixed(1)}ms rss=${memMb}MB`
    );

    expect(failures).toBe(0);
    expect(p95).toBeLessThan(1000);
  });
});
