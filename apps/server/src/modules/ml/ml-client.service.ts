import { ICandle } from '../market/market.service';

export class MlServiceUnavailableError extends Error {
  readonly statusCode = 503;
  constructor(message: string) {
    super(message);
    this.name = 'MlServiceUnavailableError';
  }
}

export interface MlClientOptions {
  baseUrl?: string;
  token?: string;
  timeoutMs?: number;
  maxRetries?: number;
}

export class MlServiceHttpClient {
  private readonly baseUrl: string;
  private readonly token: string;
  private readonly timeoutMs: number;
  private readonly maxRetries: number;

  constructor(opts: MlClientOptions = {}) {
    this.baseUrl = (opts.baseUrl ?? process.env.ML_SERVICE_URL ?? '').replace(/\/$/, '');
    this.token = opts.token ?? process.env.ML_SERVICE_TOKEN ?? '';
    this.timeoutMs = opts.timeoutMs ?? 8000;
    this.maxRetries = opts.maxRetries ?? 1;
  }

  isConfigured(): boolean {
    return this.baseUrl.length > 0;
  }

  private async requestJson<T>(path: string, init: RequestInit = {}): Promise<T> {
    if (!this.baseUrl) {
      throw new MlServiceUnavailableError('ML_SERVICE_URL is not configured');
    }

    let lastErr: unknown;
    for (let attempt = 0; attempt <= this.maxRetries; attempt++) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), this.timeoutMs);
      try {
        const headers: Record<string, string> = {
          'content-type': 'application/json',
          ...(this.token ? { 'x-ml-token': this.token } : {})
        };
        const resp = await fetch(`${this.baseUrl}${path}`, {
          ...init,
          headers: { ...headers, ...(init.headers as Record<string, string> | undefined) },
          signal: controller.signal
        });
        clearTimeout(timer);

        if (resp.status >= 500) {
          lastErr = new MlServiceUnavailableError(`ML service returned ${resp.status}`);
          continue; // Retry transient 5xx
        }
        const data = (await resp.json()) as any;
        if (!resp.ok) {
          throw new Error(data?.detail ?? `ML service error (${resp.status})`);
        }
        return data as T;
      } catch (err: any) {
        clearTimeout(timer);
        if (err instanceof MlServiceUnavailableError) {
          lastErr = err;
          continue;
        }
        if (err?.name === 'AbortError' || err?.cause?.code === 'ECONNREFUSED' || err?.message?.includes('fetch failed')) {
          lastErr = new MlServiceUnavailableError(`Python ML service unavailable: ${err?.message ?? 'connection failed'}`);
          continue;
        }
        throw err; // 4xx validation errors are not retried
      }
    }

    throw lastErr instanceof Error
      ? lastErr
      : new MlServiceUnavailableError('Python ML service unavailable');
  }

  async checkHealth(): Promise<{ ok: boolean; service: string; schema_version?: string }> {
    return this.requestJson('/health', { method: 'GET' });
  }

  alignSpotFeatures(rows:unknown[],predictionMs:number) {
    return this.requestJson('/ascent-ai/flow-features?prediction_ms='+predictionMs,{
      method:'POST',body:JSON.stringify(rows)
    });
  }

  async trainRemote(payload: {
    instrument: string;
    timeframe: string;
    horizon_bars: number;
    candles: ICandle[];
  }): Promise<{ ok: boolean; model: any }> {
    return this.requestJson('/train', {
      method: 'POST',
      body: JSON.stringify(payload)
    });
  }

  async predictRemote(payload: {
    model_id: string;
    model_version?: string;
    candles: ICandle[];
  }): Promise<{ ok: boolean; prediction: any }> {
    return this.requestJson('/predict', {
      method: 'POST',
      body: JSON.stringify(payload)
    });
  }
}

export const defaultMlHttpClient = new MlServiceHttpClient();
