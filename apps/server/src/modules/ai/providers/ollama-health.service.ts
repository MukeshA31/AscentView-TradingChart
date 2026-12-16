import fs from 'fs';
import os from 'os';
import { exec } from 'child_process';
import { promisify } from 'util';
import { config } from '../../../config';
import { OllamaHealthStatus, OllamaInferenceMetrics, OllamaModelInfo, SystemResourceSnapshot } from './ollama.types';

const execAsync = promisify(exec);

export function resolveOllamaBaseUrl(explicit?: string): string {
  if (explicit && explicit.trim()) {
    return explicit.trim().replace(/\/$/, '');
  }
  if (config.ascentAi.ollamaBaseUrl) {
    return config.ascentAi.ollamaBaseUrl.replace(/\/$/, '');
  }
  const inDocker = fs.existsSync('/.dockerenv');
  return inDocker ? 'http://host.docker.internal:11434' : 'http://127.0.0.1:11434';
}

let cachedGpu: { ts: number; name: string | null; totalMB: number | null; usedMB: number | null; utilPct: number | null } = {
  ts: 0,
  name: null,
  totalMB: null,
  usedMB: null,
  utilPct: null
};

async function probeNvidiaGpu(): Promise<typeof cachedGpu> {
  if (Date.now() - cachedGpu.ts < 15_000) return cachedGpu;
  try {
    const { stdout } = await execAsync(
      'nvidia-smi --query-gpu=name,memory.total,memory.used,utilization.gpu --format=csv,noheader,nounits',
      { timeout: 1500 }
    );
    const line = stdout.trim().split('\n')[0];
    if (line) {
      const [name, total, used, util] = line.split(',').map(s => s.trim());
      cachedGpu = {
        ts: Date.now(),
        name: name || null,
        totalMB: Number.isFinite(Number(total)) ? Number(total) : null,
        usedMB: Number.isFinite(Number(used)) ? Number(used) : null,
        utilPct: Number.isFinite(Number(util)) ? Number(util) : null
      };
      return cachedGpu;
    }
  } catch {
    // nvidia-smi unavailable inside Linux container or CPU-only machine
  }
  cachedGpu = { ts: Date.now(), name: null, totalMB: null, usedMB: null, utilPct: null };
  return cachedGpu;
}

export async function collectSystemResources(): Promise<SystemResourceSnapshot> {
  const totalRamMB = Math.round(os.totalmem() / (1024 * 1024));
  const freeRamMB = Math.round(os.freemem() / (1024 * 1024));
  const usedRamPct = totalRamMB > 0 ? Number((((totalRamMB - freeRamMB) / totalRamMB) * 100).toFixed(1)) : 0;
  const cpus = os.cpus();
  let diskFreeGB: number | null = null;
  try {
    if (typeof fs.statfsSync === 'function') {
      const stat = fs.statfsSync(process.cwd());
      diskFreeGB = Number(((stat.bavail * stat.bsize) / (1024 * 1024 * 1024)).toFixed(2));
    }
  } catch {
    diskFreeGB = null;
  }

  const gpu = await probeNvidiaGpu();
  return {
    platform: os.platform(),
    cpuModel: cpus[0]?.model ?? 'Unknown CPU',
    cpuCores: cpus.length,
    loadAvg1m: Number((os.loadavg()[0] ?? 0).toFixed(2)),
    totalRamMB,
    freeRamMB,
    usedRamPct,
    diskFreeGB,
    gpuName: gpu.name,
    gpuVramTotalMB: gpu.totalMB,
    gpuVramUsedMB: gpu.usedMB,
    gpuUtilPct: gpu.utilPct,
    memoryPressureHigh: freeRamMB < 900 || usedRamPct > 92,
    measuredAt: Date.now()
  };
}

export async function inspectOllamaServer(
  baseUrl: string,
  configuredModel: string,
  queueState: { queueLength: number; activeRequests: number },
  lastMetrics: OllamaInferenceMetrics | null
): Promise<OllamaHealthStatus> {
  const system = await collectSystemResources();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 3500);
  try {
    const [tagsResp, psResp] = await Promise.all([
      fetch(`${baseUrl}/api/tags`, { signal: controller.signal }),
      fetch(`${baseUrl}/api/ps`, { signal: controller.signal })
    ]);
    if (!tagsResp.ok) {
      throw new Error(`Ollama /api/tags HTTP ${tagsResp.status}`);
    }
    const tagsJson = (await tagsResp.json()) as { models?: Array<{ name: string }> };
    const psJson = psResp.ok ? ((await psResp.json()) as { models?: Array<any> }) : { models: [] };

    const installedModels = (tagsJson.models ?? []).map(m => m.name);
    const loadedModels = (psJson.models ?? []).map(m => ({
      name: String(m.name ?? ''),
      sizeMB: Math.round(Number(m.size ?? 0) / (1024 * 1024)),
      processor: String(m.details?.format ?? (Number(m.size_vram ?? 0) > 0 ? 'CPU/GPU' : 'CPU')),
      context: Number(m.context_length ?? config.ascentAi.contextLength)
    }));

    const modelAvailable = installedModels.includes(configuredModel);
    let toolsSupported = false;
    if (modelAvailable) {
      try {
        const showResp = await fetch(`${baseUrl}/api/show`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ model: configuredModel }),
          signal: controller.signal
        });
        if (showResp.ok) {
          const showJson = (await showResp.json()) as { capabilities?: string[] };
          toolsSupported = Array.isArray(showJson.capabilities) && showJson.capabilities.includes('tools');
        }
      } catch {
        toolsSupported = false;
      }
    }

    return {
      online: true,
      baseUrl,
      configuredModel,
      installedModels,
      loadedModels,
      modelAvailable,
      toolsSupported,
      queueLength: queueState.queueLength,
      activeRequests: queueState.activeRequests,
      lastError: modelAvailable ? null : `Configured model "${configuredModel}" not found in Ollama tags`,
      lastMetrics,
      system,
      checkedAt: Date.now()
    };
  } catch (err: any) {
    return {
      online: false,
      baseUrl,
      configuredModel,
      installedModels: [],
      loadedModels: [],
      modelAvailable: false,
      toolsSupported: false,
      queueLength: queueState.queueLength,
      activeRequests: queueState.activeRequests,
      lastError: err?.message ?? 'Ollama unreachable',
      lastMetrics,
      system,
      checkedAt: Date.now()
    };
  } finally {
    clearTimeout(timer);
  }
}

export async function fetchOllamaModelInventory(baseUrl: string): Promise<OllamaModelInfo[]> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 3500);
  try {
    const [tagsResp, psResp] = await Promise.all([
      fetch(`${baseUrl}/api/tags`, { signal: controller.signal }),
      fetch(`${baseUrl}/api/ps`, { signal: controller.signal })
    ]);
    if (!tagsResp.ok) return [];
    const tags = (await tagsResp.json()) as { models?: Array<any> };
    const ps = psResp.ok ? ((await psResp.json()) as { models?: Array<any> }) : { models: [] };
    const loadedMap = new Map((ps.models ?? []).map(m => [String(m.name), m]));

    return (tags.models ?? []).map(m => {
      const loaded = loadedMap.get(String(m.name));
      return {
        name: String(m.name),
        sizeBytes: Number(m.size ?? 0),
        parameterSize: String(m.details?.parameter_size ?? 'unknown'),
        quantizationLevel: String(m.details?.quantization_level ?? 'unknown'),
        contextLength: Number(loaded?.context_length ?? config.ascentAi.contextLength),
        capabilities: Array.isArray(m.capabilities) ? m.capabilities : [],
        isLoaded: Boolean(loaded),
        loadedVramBytes: loaded?.size_vram ? Number(loaded.size_vram) : undefined
      };
    });
  } catch {
    return [];
  } finally {
    clearTimeout(timer);
  }
}
