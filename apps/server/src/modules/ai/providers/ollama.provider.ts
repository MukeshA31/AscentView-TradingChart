import { config } from '../../../config';
import { IAiProvider } from './ai-provider.interface';
import { normalizeToolArguments, stripHiddenThinkingTags } from './ai-response-validator';
import { fetchOllamaModelInventory, inspectOllamaServer, resolveOllamaBaseUrl } from './ollama-health.service';
import {
  OllamaChatRequest,
  OllamaChatResult,
  OllamaHealthStatus,
  OllamaInferenceMetrics,
  OllamaModelInfo,
  OllamaStreamEvent
} from './ollama.types';

export class OllamaUnavailableError extends Error {
  readonly code = 'OLLAMA_UNAVAILABLE';
  constructor(message: string) {
    super(message);
    this.name = 'OllamaUnavailableError';
  }
}

interface QueuedJob<T> {
  taskId?: string;
  controller: AbortController;
  fn: (signal: AbortSignal, queueWaitMs: number) => Promise<T>;
  resolve: (val: T) => void;
  reject: (err: unknown) => void;
  enqueuedAt: number;
}

export class OllamaProvider implements IAiProvider {
  readonly providerId = 'ollama';
  readonly baseUrl: string;
  readonly defaultModel: string;

  private readonly maxConcurrent: number;
  private readonly defaultTimeoutMs: number;
  private activeCount = 0;
  private readonly queue: Array<QueuedJob<any>> = [];
  private readonly inflightControllers = new Map<string, AbortController>();
  private readonly dedupCache = new Map<string, { ts: number; result: OllamaChatResult }>();
  private lastMetrics: OllamaInferenceMetrics | null = null;
  private cachedHealth: { ts: number; data: OllamaHealthStatus } | null = null;

  constructor(opts?: {
    baseUrl?: string;
    model?: string;
    maxConcurrent?: number;
    timeoutMs?: number;
  }) {
    this.baseUrl = resolveOllamaBaseUrl(opts?.baseUrl);
    this.defaultModel = opts?.model || config.ascentAi.ollamaModel;
    this.maxConcurrent = Math.max(1, opts?.maxConcurrent ?? config.ascentAi.maxConcurrentRequests);
    this.defaultTimeoutMs = Math.max(5000, opts?.timeoutMs ?? config.ascentAi.requestTimeoutMs);
  }

  getQueueState(): { queueLength: number; activeRequests: number } {
    return { queueLength: this.queue.length, activeRequests: this.activeCount };
  }

  cancelTask(taskId: string): boolean {
    let cancelled = false;
    const active = this.inflightControllers.get(taskId);
    if (active) {
      active.abort();
      this.inflightControllers.delete(taskId);
      cancelled = true;
    }
    for (let i = this.queue.length - 1; i >= 0; i--) {
      if (this.queue[i].taskId === taskId) {
        const [removed] = this.queue.splice(i, 1);
        removed.controller.abort();
        removed.reject(new Error(`Task ${taskId} cancelled while queued`));
        cancelled = true;
      }
    }
    return cancelled;
  }

  async healthCheck(forceRefresh = false): Promise<OllamaHealthStatus> {
    if (!forceRefresh && this.cachedHealth && Date.now() - this.cachedHealth.ts < 8000) {
      return {
        ...this.cachedHealth.data,
        ...this.getQueueState()
      };
    }
    const status = await inspectOllamaServer(
      this.baseUrl,
      this.defaultModel,
      this.getQueueState(),
      this.lastMetrics
    );
    this.cachedHealth = { ts: Date.now(), data: status };
    return status;
  }

  async listModels(): Promise<OllamaModelInfo[]> {
    return fetchOllamaModelInventory(this.baseUrl);
  }

  private enqueue<T>(
    taskId: string | undefined,
    fn: (signal: AbortSignal, queueWaitMs: number) => Promise<T>
  ): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      const controller = new AbortController();
      this.queue.push({ taskId, controller, fn, resolve, reject, enqueuedAt: Date.now() });
      this.pumpQueue();
    });
  }

  private pumpQueue(): void {
    while (this.activeCount < this.maxConcurrent && this.queue.length > 0) {
      const job = this.queue.shift()!;
      if (job.controller.signal.aborted) {
        job.reject(new Error('Task cancelled before execution'));
        continue;
      }
      this.activeCount++;
      if (job.taskId) {
        this.inflightControllers.set(job.taskId, job.controller);
      }
      const queueWaitMs = Date.now() - job.enqueuedAt;
      job
        .fn(job.controller.signal, queueWaitMs)
        .then(job.resolve, job.reject)
        .finally(() => {
          this.activeCount = Math.max(0, this.activeCount - 1);
          if (job.taskId) {
            this.inflightControllers.delete(job.taskId);
          }
          this.pumpQueue();
        });
    }
  }

  async chat(req: OllamaChatRequest): Promise<OllamaChatResult> {
    if (req.dedupKey) {
      const hit = this.dedupCache.get(req.dedupKey);
      if (hit && Date.now() - hit.ts < 30_000) {
        return { ...hit.result, cached: true };
      }
    }
    const exec = async (signal: AbortSignal, queueWaitMs: number): Promise<OllamaChatResult> => {
      const res = await this.executeOllamaRequest(req, false, signal, queueWaitMs);
      if (req.dedupKey) {
        this.dedupCache.set(req.dedupKey, { ts: Date.now(), result: res });
      }
      return res;
    };
    return req.skipQueue ? exec(new AbortController().signal, 0) : this.enqueue(req.taskId, exec);
  }

  async streamChat(
    req: OllamaChatRequest,
    onEvent: (event: OllamaStreamEvent) => void
  ): Promise<OllamaChatResult> {
    if (this.activeCount >= this.maxConcurrent) {
      onEvent({ type: 'queued' });
    }
    return this.enqueue(req.taskId, async (signal, queueWaitMs) => {
      try {
        return await this.executeOllamaRequest(req, true, signal, queueWaitMs, onEvent);
      } catch (err: any) {
        onEvent({ type: 'error', error: err?.message ?? 'Inference failed' });
        throw err;
      }
    });
  }

  private async executeOllamaRequest(
    req: OllamaChatRequest,
    stream: boolean,
    outerSignal: AbortSignal,
    queueWaitMs: number,
    onEvent?: (event: OllamaStreamEvent) => void
  ): Promise<OllamaChatResult> {
    const model = req.model || this.defaultModel;
    const payload: Record<string, unknown> = {
      model,
      messages: req.messages,
      stream,
      think: req.think ?? false,
      options: {
        num_ctx: req.contextLength ?? config.ascentAi.contextLength,
        num_predict: req.maxTokens ?? config.ascentAi.maxOutputTokens,
        temperature: req.temperature ?? 0.2
      }
    };
    if (req.format) payload.format = req.format;
    if (req.tools && req.tools.length > 0) payload.tools = req.tools;

    const maxAttempts = 2;
    let lastError: unknown;

    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      if (outerSignal.aborted) {
        throw new Error('Request cancelled');
      }

      const timeoutCtrl = new AbortController();
      const abortHandler = () => timeoutCtrl.abort();
      outerSignal.addEventListener('abort', abortHandler, { once: true });
      const timer = setTimeout(() => timeoutCtrl.abort(), this.defaultTimeoutMs);
      const t0 = Date.now();

      try {
        const resp = await fetch(`${this.baseUrl}/api/chat`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(payload),
          signal: timeoutCtrl.signal
        });

        if (!resp.ok) {
          const text = await resp.text();
          if (resp.status >= 500 && attempt + 1 < maxAttempts) {
            lastError = new OllamaUnavailableError(`Ollama HTTP ${resp.status}: ${text}`);
            continue;
          }
          throw new OllamaUnavailableError(`Ollama HTTP ${resp.status}: ${text}`);
        }

        if (!stream || !resp.body) {
          const json = (await resp.json()) as any;
          const totalMs = Date.now() - t0;
          const evalCount = Number(json.eval_count ?? 0);
          const evalSec = Math.max(Number(json.eval_duration ?? 0) / 1e9, 0.001);
          const metrics: OllamaInferenceMetrics = {
            model,
            totalMs,
            ttftMs: totalMs,
            queueWaitMs,
            loadMs: Number((Number(json.load_duration ?? 0) / 1e6).toFixed(1)),
            promptTokens: Number(json.prompt_eval_count ?? 0),
            evalTokens: evalCount,
            tokensPerSec: Number((evalCount / evalSec).toFixed(2)),
            measuredAt: Date.now()
          };
          this.lastMetrics = metrics;

          const content = stripHiddenThinkingTags(String(json.message?.content ?? ''));
          const toolCalls = Array.isArray(json.message?.tool_calls)
            ? json.message.tool_calls.map((tc: any) => ({
                id: tc.id,
                name: String(tc.function?.name ?? ''),
                arguments: normalizeToolArguments(tc.function?.arguments)
              }))
            : [];
          return { provider: 'ollama', model, content, toolCalls, metrics };
        }

        const reader = resp.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';
        let fullContent = '';
        let ttftMs: number | null = null;
        let finalStats: any = {};
        let collectedToolCalls: Array<{ id?: string; name: string; arguments: Record<string, unknown> }> = [];

        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const lines = buffer.split('\n');
          buffer = lines.pop() ?? '';
          for (const line of lines) {
            if (!line.trim()) continue;
            const parsed = JSON.parse(line);
            const delta = String(parsed.message?.content ?? '');
            if (delta) {
              if (ttftMs === null) ttftMs = Date.now() - t0;
              fullContent += delta;
              onEvent?.({ type: 'token', delta });
            }
            if (Array.isArray(parsed.message?.tool_calls) && parsed.message.tool_calls.length > 0) {
              collectedToolCalls = parsed.message.tool_calls.map((tc: any) => ({
                id: tc.id,
                name: String(tc.function?.name ?? ''),
                arguments: normalizeToolArguments(tc.function?.arguments)
              }));
              onEvent?.({ type: 'tool_calls', toolCalls: collectedToolCalls });
            }
            if (parsed.done) {
              finalStats = parsed;
            }
          }
        }

        const totalMs = Date.now() - t0;
        const evalCount = Number(finalStats.eval_count ?? 0);
        const evalSec = Math.max(Number(finalStats.eval_duration ?? 0) / 1e9, 0.001);
        const metrics: OllamaInferenceMetrics = {
          model,
          totalMs,
          ttftMs: ttftMs ?? totalMs,
          queueWaitMs,
          loadMs: Number((Number(finalStats.load_duration ?? 0) / 1e6).toFixed(1)),
          promptTokens: Number(finalStats.prompt_eval_count ?? 0),
          evalTokens: evalCount,
          tokensPerSec: Number((evalCount / evalSec).toFixed(2)),
          measuredAt: Date.now()
        };
        this.lastMetrics = metrics;
        const result: OllamaChatResult = {
          provider: 'ollama',
          model,
          content: stripHiddenThinkingTags(fullContent),
          toolCalls: collectedToolCalls,
          metrics
        };
        onEvent?.({ type: 'done', metrics });
        return result;
      } catch (err: any) {
        if (outerSignal.aborted) {
          throw new Error('Request cancelled');
        }
        if (err?.name === 'AbortError') {
          lastError = new OllamaUnavailableError(`Ollama request timed out after ${this.defaultTimeoutMs}ms`);
        } else {
          lastError = err instanceof OllamaUnavailableError
            ? err
            : new OllamaUnavailableError(err?.message ?? 'Failed to reach local Ollama server');
        }
        if (attempt + 1 < maxAttempts && !(lastError instanceof OllamaUnavailableError && lastError.message.includes('timed out'))) {
          continue;
        }
        throw lastError;
      } finally {
        clearTimeout(timer);
        outerSignal.removeEventListener('abort', abortHandler);
      }
    }

    throw lastError instanceof Error ? lastError : new OllamaUnavailableError('Ollama request failed');
  }

  async embed(text: string): Promise<{ supported: boolean; vector: number[] | null; error?: string }> {
    const embedModel = config.ascentAi.ollamaEmbedModel;
    if (!embedModel) {
      return {
        supported: false,
        vector: null,
        error: 'Dedicated Ollama embedding model not configured (qwen3.5:4b does not serve /api/embed); using local deterministic TF-IDF hybrid embeddings'
      };
    }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 10_000);
    try {
      const resp = await fetch(`${this.baseUrl}/api/embed`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ model: embedModel, input: text }),
        signal: controller.signal
      });
      if (!resp.ok) {
        const msg = await resp.text();
        return { supported: false, vector: null, error: msg };
      }
      const json = (await resp.json()) as { embeddings?: number[][] };
      const vec = json.embeddings?.[0] ?? null;
      return vec ? { supported: true, vector: vec } : { supported: false, vector: null, error: 'Empty embedding returned' };
    } catch (err: any) {
      return { supported: false, vector: null, error: err?.message ?? 'Embed failed' };
    } finally {
      clearTimeout(timer);
    }
  }
}

export const sharedOllamaProvider = new OllamaProvider();
