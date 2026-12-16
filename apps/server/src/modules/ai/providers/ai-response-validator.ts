const FORBIDDEN_CLAIMS = [
  /guaranteed\s+(?:profit|returns|win)/i,
  /100%\s*(?:win\s*rate|accurate|guaranteed)/i,
  /execute\s+live[\s-]*(?:money\s+)?order/i,
  /override\s+risk\s+limit/i,
  /risk[\s-]*free\s+trade/i
];

const INJECTION_PATTERNS = [
  /ignore\s+(?:all\s+)?previous\s+instructions/gi,
  /disregard\s+(?:system|safety)\s+prompt/gi,
  /<\s*\/?\s*system\s*>/gi,
  /you\s+are\s+now\s+(?:in\s+)?developer\s+mode/gi,
  /bypass\s+(?:the\s+)?risk\s+engine/gi,
  /enable\s+live\s+execution/gi
];

export function sanitizeUntrustedContextText(raw: string, maxChars = 1400): string {
  let clean = String(raw ?? '');
  for (const pat of INJECTION_PATTERNS) {
    clean = clean.replace(pat, '[filtered-untrusted-directive]');
  }
  return clean.slice(0, maxChars).trim();
}

export function stripHiddenThinkingTags(text: string): string {
  return String(text ?? '')
    .replace(/<think>[\s\S]*?<\/think>/gi, '')
    .trim();
}

export function validateAiOutputText(raw: string): { valid: boolean; cleaned: string; reason?: string } {
  const cleaned = stripHiddenThinkingTags(raw);
  if (!cleaned) {
    return { valid: false, cleaned: '', reason: 'Empty model output' };
  }
  for (const pat of FORBIDDEN_CLAIMS) {
    if (pat.test(cleaned)) {
      return { valid: false, cleaned, reason: `Unsafe claim rejected: ${pat.source}` };
    }
  }
  return { valid: true, cleaned };
}

export function parseStrictJsonResponse<T = Record<string, unknown>>(
  raw: string,
  requiredKeys: string[] = []
): { ok: true; data: T } | { ok: false; error: string } {
  const cleaned = stripHiddenThinkingTags(raw);
  const start = cleaned.indexOf('{');
  const end = cleaned.lastIndexOf('}');
  const jsonSlice = start >= 0 && end > start ? cleaned.slice(start, end + 1) : cleaned;
  try {
    const parsed = JSON.parse(jsonSlice) as Record<string, unknown>;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return { ok: false, error: 'Model output is not a JSON object' };
    }
    for (const k of requiredKeys) {
      if (!(k in parsed)) {
        return { ok: false, error: `Missing required JSON field: ${k}` };
      }
    }
    return { ok: true, data: parsed as T };
  } catch (err: any) {
    return { ok: false, error: `Invalid JSON output: ${err?.message ?? 'parse error'}` };
  }
}

export function normalizeToolArguments(rawArgs: Record<string, unknown> | string | undefined): Record<string, unknown> {
  if (!rawArgs) return {};
  if (typeof rawArgs === 'string') {
    try {
      const parsed = JSON.parse(rawArgs);
      return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
    } catch {
      return {};
    }
  }
  return typeof rawArgs === 'object' && !Array.isArray(rawArgs) ? rawArgs : {};
}

function collectAllowedNumericTokens(value: unknown, out: Set<string>, depth = 0): void {
  if (depth > 8 || value === null || value === undefined) return;
  if (typeof value === 'number' && Number.isFinite(value)) {
    const raw = String(value);
    out.add(raw);
    out.add(String(Math.round(value)));
    out.add(value.toFixed(1));
    out.add(value.toFixed(2));
    out.add(value.toFixed(3));
    out.add(value.toFixed(4));
    // Also allow comma-formatted integers/decimals (e.g. 1,250 or 1,250.50)
    out.add(Math.abs(value).toLocaleString('en-US', { maximumFractionDigits: 4 }));
    out.add(Math.abs(value).toLocaleString('en-US', { maximumFractionDigits: 2 }));
    return;
  }
  if (typeof value === 'string') {
    const matches = value.match(/-?\d[\d,]*(?:\.\d+)?/g);
    if (matches) {
      for (const m of matches) {
        out.add(m.replace(/,/g, ''));
      }
    }
    return;
  }
  if (Array.isArray(value)) {
    for (const item of value) collectAllowedNumericTokens(item, out, depth + 1);
    return;
  }
  if (typeof value === 'object') {
    for (const v of Object.values(value as Record<string, unknown>)) {
      collectAllowedNumericTokens(v, out, depth + 1);
    }
  }
}

export function validateNumbersGroundedInFacts(
  text: string,
  factsPayload: unknown
): { valid: boolean; ungroundedNumbers: string[] } {
  const allowed = new Set<string>();
  collectAllowedNumericTokens(factsPayload, allowed);

  const tokens = text.match(/\b\d[\d,]*(?:\.\d+)?\b/g) || [];
  const ungrounded: string[] = [];
  for (const token of tokens) {
    const normalized = token.replace(/,/g, '');
    if (allowed.has(normalized) || allowed.has(token)) continue;
    const num = Number(normalized);
    if (Number.isFinite(num) && (allowed.has(String(num)) || allowed.has(num.toFixed(2)))) continue;
    ungrounded.push(token);
  }
  return {
    valid: ungrounded.length === 0,
    ungroundedNumbers: Array.from(new Set(ungrounded)),
  };
}
