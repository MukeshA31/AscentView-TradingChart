import { sharedOllamaProvider } from './providers/ollama.provider';

export type LlmProviderName = 'ollama' | 'openai' | 'gemini' | 'claude' | 'grounded-fallback';

export interface LlmCompletionResult {
  provider: LlmProviderName;
  model: string;
  content: string;
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
}

export class LlmProviderAdapter {
  readonly provider: LlmProviderName;
  readonly model: string;
  private readonly apiKey: string;
  private readonly timeoutMs: number;

  constructor(opts?: { provider?: LlmProviderName; model?: string; apiKey?: string; timeoutMs?: number }) {
    this.provider = opts?.provider ?? ((process.env.AI_PROVIDER as LlmProviderName) || 'grounded-fallback');
    this.timeoutMs = opts?.timeoutMs ?? 8000;

    if (this.provider === 'ollama') {
      this.apiKey = '';
      this.model = opts?.model ?? process.env.OLLAMA_MODEL ?? sharedOllamaProvider.defaultModel;
    } else if (this.provider === 'openai') {
      this.apiKey = opts?.apiKey ?? process.env.OPENAI_API_KEY ?? '';
      this.model = opts?.model ?? process.env.OPENAI_MODEL ?? 'gpt-4o-mini';
    } else if (this.provider === 'gemini') {
      this.apiKey = opts?.apiKey ?? process.env.GEMINI_API_KEY ?? '';
      this.model = opts?.model ?? process.env.GEMINI_MODEL ?? 'gemini-2.0-flash';
    } else if (this.provider === 'claude') {
      this.apiKey = opts?.apiKey ?? process.env.ANTHROPIC_API_KEY ?? '';
      this.model = opts?.model ?? process.env.ANTHROPIC_MODEL ?? 'claude-3-5-sonnet-latest';
    } else {
      this.apiKey = '';
      this.model = 'grounded-context-v1';
    }
  }

  hasCredentials(): boolean {
    if (this.provider === 'ollama') return true;
    return this.provider !== 'grounded-fallback' && this.apiKey.length > 0;
  }

  async healthCheck(): Promise<{ configured: boolean; provider: LlmProviderName; model: string }> {
    if (this.provider === 'ollama') {
      const h = await sharedOllamaProvider.healthCheck();
      return { configured: h.online && h.modelAvailable, provider: 'ollama', model: h.configuredModel };
    }
    return {
      configured: this.hasCredentials(),
      provider: this.hasCredentials() ? this.provider : 'grounded-fallback',
      model: this.model
    };
  }

  async completeGroundedPrompt(systemPrompt: string, userPrompt: string): Promise<LlmCompletionResult | null> {
    if (this.provider === 'ollama') {
      try {
        const res = await sharedOllamaProvider.chat({
          model: this.model,
          think: false,
          messages: [
            { role: 'system', content: systemPrompt },
            { role: 'user', content: userPrompt }
          ]
        });
        return {
          provider: 'ollama',
          model: res.model,
          content: res.content,
          promptTokens: res.metrics.promptTokens,
          completionTokens: res.metrics.evalTokens,
          totalTokens: res.metrics.promptTokens + res.metrics.evalTokens
        };
      } catch {
        return null;
      }
    }
    if (!this.hasCredentials()) return null;

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    try {
      if (this.provider === 'openai') {
        const resp = await fetch('https://api.openai.com/v1/chat/completions', {
          method: 'POST',
          headers: { 'content-type': 'application/json', authorization: `Bearer ${this.apiKey}` },
          body: JSON.stringify({
            model: this.model,
            messages: [
              { role: 'system', content: systemPrompt },
              { role: 'user', content: userPrompt }
            ],
            temperature: 0.1
          }),
          signal: controller.signal
        });
        if (!resp.ok) throw new Error(`OpenAI HTTP ${resp.status}`);
        const json = (await resp.json()) as any;
        return {
          provider: 'openai',
          model: this.model,
          content: String(json.choices?.[0]?.message?.content ?? ''),
          promptTokens: Number(json.usage?.prompt_tokens ?? 0),
          completionTokens: Number(json.usage?.completion_tokens ?? 0),
          totalTokens: Number(json.usage?.total_tokens ?? 0)
        };
      }

      if (this.provider === 'gemini') {
        const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(this.model)}:generateContent?key=${encodeURIComponent(this.apiKey)}`;
        const resp = await fetch(url, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            contents: [{ parts: [{ text: `${systemPrompt}\n\n${userPrompt}` }] }]
          }),
          signal: controller.signal
        });
        if (!resp.ok) throw new Error(`Gemini HTTP ${resp.status}`);
        const json = (await resp.json()) as any;
        const text = String(json.candidates?.[0]?.content?.parts?.[0]?.text ?? '');
        const pTok = Number(json.usageMetadata?.promptTokenCount ?? 0);
        const cTok = Number(json.usageMetadata?.candidatesTokenCount ?? 0);
        return {
          provider: 'gemini',
          model: this.model,
          content: text,
          promptTokens: pTok,
          completionTokens: cTok,
          totalTokens: pTok + cTok
        };
      }

      if (this.provider === 'claude') {
        const resp = await fetch('https://api.anthropic.com/v1/messages', {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            'x-api-key': this.apiKey,
            'anthropic-version': '2023-06-01'
          },
          body: JSON.stringify({
            model: this.model,
            max_tokens: 512,
            system: systemPrompt,
            messages: [{ role: 'user', content: userPrompt }]
          }),
          signal: controller.signal
        });
        if (!resp.ok) throw new Error(`Claude HTTP ${resp.status}`);
        const json = (await resp.json()) as any;
        const text = String(json.content?.[0]?.text ?? '');
        const pTok = Number(json.usage?.input_tokens ?? 0);
        const cTok = Number(json.usage?.output_tokens ?? 0);
        return {
          provider: 'claude',
          model: this.model,
          content: text,
          promptTokens: pTok,
          completionTokens: cTok,
          totalTokens: pTok + cTok
        };
      }

      return null;
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
    }
  }
}
