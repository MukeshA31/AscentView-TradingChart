import crypto from 'crypto';
import { EpisodicMemoryRecord, MemoryChunkMatch, MemoryDocumentRecord } from './ascent-ai.types';
import { AscentAiPersistence } from './agent-persistence.service';
import { sanitizeUntrustedContextText } from '../ai/providers/ai-response-validator';
import { sharedOllamaProvider } from '../ai/providers/ollama.provider';

const EMBED_DIM = 96;

/**
 * Computes a deterministic L2-normalized dense semantic hashing vector from unigrams + character trigrams
 * so hybrid semantic+keyword search works in ~1ms on CPU-only machines even when Ollama embed isn't active.
 */
export function computeLocalSemanticVector(text: string): number[] {
  const vec = new Array<number>(EMBED_DIM).fill(0);
  const tokens = String(text ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9_:\s]/g, ' ')
    .split(/\s+/)
    .filter(t => t.length >= 2);

  for (const tok of tokens) {
    let h = 2166136261;
    for (let i = 0; i < tok.length; i++) {
      h ^= tok.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    const idx = Math.abs(h) % EMBED_DIM;
    const sign = (h & 1) === 0 ? 1 : -1;
    vec[idx] += sign * 1.0;

    for (let j = 0; j + 3 <= tok.length; j++) {
      const tri = tok.slice(j, j + 3);
      let ht = 2166136261;
      for (let k = 0; k < tri.length; k++) {
        ht ^= tri.charCodeAt(k);
        ht = Math.imul(ht, 16777619);
      }
      vec[Math.abs(ht) % EMBED_DIM] += 0.45;
    }
  }

  let norm = 0;
  for (let i = 0; i < EMBED_DIM; i++) norm += vec[i] * vec[i];
  const inv = norm > 0 ? 1 / Math.sqrt(norm) : 0;
  return vec.map(v => Number((v * inv).toFixed(5)));
}

function cosineSimilarity(a: number[], b: number[]): number {
  const len = Math.min(a.length, b.length);
  if (len === 0) return 0;
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (let i = 0; i < len; i++) {
    dot += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  const denom = Math.sqrt(na) * Math.sqrt(nb);
  return denom > 0 ? dot / denom : 0;
}

export function chunkMarkdownText(raw: string, chunkSize = 550, overlap = 80): string[] {
  const clean = sanitizeUntrustedContextText(raw, 24_000);
  if (!clean) return [];
  const paragraphs = clean.split(/\n{2,}/);
  const chunks: string[] = [];
  let buf = '';
  for (const para of paragraphs) {
    if ((buf + '\n\n' + para).length <= chunkSize) {
      buf = buf ? `${buf}\n\n${para}` : para;
    } else {
      if (buf) chunks.push(buf.trim());
      if (para.length > chunkSize) {
        let start = 0;
        while (start < para.length) {
          chunks.push(para.slice(start, start + chunkSize).trim());
          start += chunkSize - overlap;
        }
        buf = '';
      } else {
        buf = para;
      }
    }
  }
  if (buf.trim()) chunks.push(buf.trim());
  return chunks;
}

// Working memory bounded TTL map
const workingMemory = new Map<string, { value: unknown; expiresAt: number }>();

export function setWorkingMemory(key: string, value: unknown, ttlMs = 300_000): void {
  workingMemory.set(key, { value, expiresAt: Date.now() + ttlMs });
  if (workingMemory.size > 400) {
    const now = Date.now();
    for (const [k, v] of workingMemory.entries()) {
      if (v.expiresAt < now) workingMemory.delete(k);
    }
  }
}

export function getWorkingMemory<T = unknown>(key: string): T | null {
  const hit = workingMemory.get(key);
  if (!hit || hit.expiresAt < Date.now()) {
    if (hit) workingMemory.delete(key);
    return null;
  }
  return hit.value as T;
}

export async function ingestKnowledgeDocument(params: {
  tenantId: string;
  userId: string;
  title: string;
  category?: string;
  content: string;
}): Promise<MemoryDocumentRecord> {
  const rawContent = sanitizeUntrustedContextText(params.content, 24_000);
  const contentHash = crypto.createHash('sha256').update(`${params.tenantId}:${rawContent}`).digest('hex');

  const existingDocs = await AscentAiPersistence.listMemoryDocuments(params.tenantId);
  const dup = existingDocs.find(d => d.contentHash === contentHash);
  if (dup) {
    return dup;
  }

  const now = Date.now();
  const docId = `memdoc_${crypto.randomUUID().slice(0, 10)}`;
  const chunkTexts = chunkMarkdownText(rawContent);
  const chunks = await Promise.all(
    chunkTexts.map(async (text, idx) => {
      const ollamaVec = await sharedOllamaProvider.embed(text);
      const vector = ollamaVec.supported && ollamaVec.vector ? ollamaVec.vector : computeLocalSemanticVector(text);
      return {
        id: `memchk_${crypto.randomUUID().slice(0, 10)}`,
        documentId: docId,
        tenantId: params.tenantId,
        chunkIndex: idx,
        chunkText: text,
        embedding: vector
      };
    })
  );

  const doc: MemoryDocumentRecord = {
    id: docId,
    tenantId: params.tenantId,
    userId: params.userId,
    title: params.title.trim().slice(0, 200),
    category: params.category ?? 'research',
    version: 1,
    contentHash,
    rawContent,
    chunkCount: chunks.length,
    createdAt: now,
    updatedAt: now
  };

  await AscentAiPersistence.saveMemoryDocument(doc, chunks);
  AscentAiPersistence.recordAuditLog({
    tenantId: params.tenantId,
    userId: params.userId,
    eventType: 'MEMORY_INGESTED',
    summary: `Indexed knowledge document "${doc.title}" (${doc.chunkCount} chunks)`
  });
  return doc;
}

export async function searchHybridKnowledge(
  tenantId: string,
  query: string,
  topK = 5
): Promise<MemoryChunkMatch[]> {
  await AscentAiPersistence.listMemoryDocuments(tenantId);
  const chunks = AscentAiPersistence.getAllChunksForTenant(tenantId);
  if (chunks.length === 0) return [];

  const qClean = sanitizeUntrustedContextText(query, 500).toLowerCase();
  const qVec = computeLocalSemanticVector(qClean);
  const qTerms = qClean.split(/\s+/).filter(t => t.length >= 2);

  const scored: MemoryChunkMatch[] = chunks.map(c => {
    const textLower = c.chunkText.toLowerCase();
    let keywordHits = 0;
    for (const term of qTerms) {
      if (textLower.includes(term)) keywordHits++;
    }
    const keywordScore = qTerms.length > 0 ? keywordHits / qTerms.length : 0;
    const semanticScore = Math.max(0, cosineSimilarity(qVec, c.embedding));
    const hybridScore = Number((0.55 * semanticScore + 0.45 * keywordScore).toFixed(4));
    return {
      chunkId: c.id,
      documentId: c.documentId,
      documentTitle: c.docTitle,
      category: c.category,
      chunkText: sanitizeUntrustedContextText(c.chunkText, 600),
      semanticScore: Number(semanticScore.toFixed(4)),
      keywordScore: Number(keywordScore.toFixed(4)),
      hybridScore
    };
  });

  return scored
    .filter(s => s.hybridScore > 0.08)
    .sort((a, b) => b.hybridScore - a.hybridScore)
    .slice(0, topK);
}

export function recordResearchExperience(params: {
  tenantId: string;
  userId: string;
  instrument: string;
  assetClass: string;
  timeframe: string;
  marketRegime: string;
  strategyId?: string;
  outcomeType: EpisodicMemoryRecord['outcomeType'];
  mistakeCategory?: string;
  lessonText: string;
  payload?: Record<string, unknown>;
}): EpisodicMemoryRecord {
  const existing = AscentAiPersistence.listEpisodicMemory(params.tenantId, params.instrument).filter(
    e => e.strategyId === params.strategyId && e.mistakeCategory === params.mistakeCategory
  );
  const evidenceCount = existing.length + 1;
  const rec: EpisodicMemoryRecord = {
    id: `epi_${crypto.randomUUID().slice(0, 10)}`,
    tenantId: params.tenantId,
    userId: params.userId,
    instrument: params.instrument,
    assetClass: params.assetClass,
    timeframe: params.timeframe,
    marketRegime: params.marketRegime,
    strategyId: params.strategyId,
    outcomeType: params.outcomeType,
    mistakeCategory: params.mistakeCategory,
    lessonText: sanitizeUntrustedContextText(params.lessonText, 800),
    evidenceCount,
    // Only promote generalized lessons after >= 3 supporting observations
    promotedGeneralization: evidenceCount >= 3,
    payload: params.payload ?? {},
    createdAt: Date.now()
  };
  AscentAiPersistence.saveEpisodicMemory(rec);
  return rec;
}
