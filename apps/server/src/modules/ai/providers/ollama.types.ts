export interface OllamaToolFunction {
  name: string;
  description: string;
  parameters: {
    type: 'object';
    properties: Record<string, { type: string; description?: string; enum?: string[] }>;
    required?: string[];
  };
}

export interface OllamaToolDefinition {
  type: 'function';
  function: OllamaToolFunction;
}

export interface OllamaToolCall {
  id?: string;
  function: {
    index?: number;
    name: string;
    arguments: Record<string, unknown> | string;
  };
}

export interface OllamaChatMessage {
  role: 'system' | 'user' | 'assistant' | 'tool';
  content: string;
  tool_name?: string;
  tool_calls?: OllamaToolCall[];
}

export interface OllamaChatRequest {
  model?: string;
  messages: OllamaChatMessage[];
  tools?: OllamaToolDefinition[];
  format?: Record<string, unknown> | 'json';
  think?: boolean;
  temperature?: number;
  maxTokens?: number;
  contextLength?: number;
  taskId?: string;
  dedupKey?: string;
  skipQueue?: boolean;
}

export interface OllamaInferenceMetrics {
  model: string;
  totalMs: number;
  ttftMs: number | null;
  queueWaitMs: number;
  loadMs: number;
  promptTokens: number;
  evalTokens: number;
  tokensPerSec: number;
  measuredAt: number;
}

export interface OllamaChatResult {
  provider: 'ollama';
  model: string;
  content: string;
  toolCalls: Array<{ id?: string; name: string; arguments: Record<string, unknown> }>;
  metrics: OllamaInferenceMetrics;
  cached?: boolean;
}

export interface OllamaStreamEvent {
  type: 'queued' | 'token' | 'tool_calls' | 'done' | 'error';
  delta?: string;
  toolCalls?: Array<{ id?: string; name: string; arguments: Record<string, unknown> }>;
  metrics?: OllamaInferenceMetrics;
  error?: string;
}

export interface OllamaModelInfo {
  name: string;
  sizeBytes: number;
  parameterSize: string;
  quantizationLevel: string;
  contextLength: number;
  capabilities: string[];
  isLoaded: boolean;
  loadedVramBytes?: number;
}

export interface SystemResourceSnapshot {
  platform: string;
  cpuModel: string;
  cpuCores: number;
  loadAvg1m: number;
  totalRamMB: number;
  freeRamMB: number;
  usedRamPct: number;
  diskFreeGB: number | null;
  gpuName: string | null;
  gpuVramTotalMB: number | null;
  gpuVramUsedMB: number | null;
  gpuUtilPct: number | null;
  memoryPressureHigh: boolean;
  measuredAt: number;
}

export interface OllamaHealthStatus {
  online: boolean;
  baseUrl: string;
  configuredModel: string;
  installedModels: string[];
  loadedModels: Array<{ name: string; sizeMB: number; processor: string; context: number }>;
  modelAvailable: boolean;
  toolsSupported: boolean;
  queueLength: number;
  activeRequests: number;
  lastError: string | null;
  lastMetrics: OllamaInferenceMetrics | null;
  system: SystemResourceSnapshot;
  checkedAt: number;
}
