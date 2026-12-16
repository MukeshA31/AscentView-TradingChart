import http from 'http';
import { check, sleep } from 'k6';

export const options = {
  vus: 20,
  duration: '30s',
  thresholds: {
    http_req_failed: ['rate<0.01'],
    http_req_duration: ['p(95)<500']
  }
};

const BASE = __ENV.BASE_URL || 'http://localhost:4000';

export default function () {
  const r1 = http.get(`${BASE}/health`);
  check(r1, { 'health 200': r => r.status === 200 });

  const r2 = http.get(`${BASE}/api/v1/market/candles?symbol=FX:XAUUSD&timeframe=5m&count=60`);
  check(r2, { 'candles 200': r => r.status === 200 });

  const r3 = http.get(`${BASE}/api/v1/analysis/overview?symbol=FX:XAUUSD&timeframe=5m&count=80`);
  check(r3, { 'analysis 200': r => r.status === 200 });

  const r4 = http.get(`${BASE}/api/v1/strategies`);
  check(r4, { 'strategies 200': r => r.status === 200 });

  sleep(0.2);
}
