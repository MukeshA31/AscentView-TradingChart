import {
  OllamaChatRequest,
  OllamaChatResult,
  OllamaHealthStatus,
  OllamaModelInfo,
  OllamaStreamEvent
} from './ollama.types';

export interface IAiProvider {
  readonly providerId: string;
  healthCheck(forceRefresh?: boolean): Promise<OllamaHealthStatus>;
  listModels(): Promise<OllamaModelInfo[]>;
  chat(req: OllamaChatRequest): Promise<OllamaChatResult>;
  streamChat(
    req: OllamaChatRequest,
    onEvent: (event: OllamaStreamEvent) => void
  ): Promise<OllamaChatResult>;
  embed(text: string): Promise<{ supported: boolean; vector: number[] | null; error?: string }>;
  cancelTask(taskId: string): boolean;
  getQueueState(): { queueLength: number; activeRequests: number };
}
