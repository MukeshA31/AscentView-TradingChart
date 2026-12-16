import crypto from 'crypto';
import fs from 'fs';
import zlib from 'zlib';
import { isDatabasePersistenceEnabled, safePersistQuery, withDbTransaction } from '../persistence/pg-repository.service';
import { sanitizeUntrustedContextText } from '../ai/providers/ai-response-validator';
import { chunkMarkdownText, computeLocalSemanticVector } from './agent-memory.service';

export type VaultDomain = 'trading' | 'personal_finance' | 'journal' | 'system';
export type EvidenceTier =
  | 'ACADEMIC_VERIFIED'
  | 'PRACTITIONER_HEURISTIC'
  | 'UNVERIFIED'
  | 'UNRELIABLE_TRANSCRIPT';

export interface VaultDocumentRecord {
  id: string;
  tenantId: string;
  userId: string;
  sourcePath: string;
  title: string;
  docType: string;
  domain: VaultDomain;
  evidenceTier: EvidenceTier;
  approvedForRetrieval: boolean;
  isPrivate: boolean;
  contentHash: string;
  version: number;
  frontmatter: Record<string, unknown>;
  wikiLinks: string[];
  contradictions: string[];
  rawExcerpt: string;
  ingestedAt: number;
}

export interface VaultChunkRecord {
  id: string;
  documentId: string;
  tenantId: string;
  userId: string;
  chunkIndex: number;
  domain: VaultDomain;
  evidenceTier: EvidenceTier;
  approvedForRetrieval: boolean;
  isPrivate: boolean;
  content: string;
  embedding: number[];
  metadata: Record<string, unknown>;
}

export interface VaultIngestionSummary {
  logId: string;
  archiveName: string;
  totalEntries: number;
  ingestedCount: number;
  skippedDuplicateCount: number;
  excludedUnreliableCount: number;
  personalFinanceCount: number;
  contradictionsFound: number;
  unsafeEntriesRejected: number;
  ingestedAt: number;
}

export interface VaultSearchHit {
  chunkId: string;
  documentId: string;
  title: string;
  sourcePath: string;
  domain: VaultDomain;
  evidenceTier: EvidenceTier;
  score: number;
  snippet: string;
  relatedConcepts: string[];
}

const memoryDocs = new Map<string, VaultDocumentRecord>();
const memoryChunks = new Map<string, VaultChunkRecord[]>();
const memoryLinks: Array<{ sourceDocId: string; targetSlug: string; tenantId: string }> = [];
const memoryLogs: VaultIngestionSummary[] = [];

const MAX_SINGLE_FILE_BYTES = 10 * 1024 * 1024;
const MAX_TOTAL_UNCOMPRESSED_BYTES = 50 * 1024 * 1024;

export function isSafeArchivePath(entryName: string): boolean {
  if (!entryName || entryName.includes('\0')) return false;
  const normalized = entryName.replace(/\\/g, '/');
  if (normalized.startsWith('/') || /^[a-zA-Z]:/.test(normalized)) return false;
  const parts = normalized.split('/');
  if (parts.some(p => p === '..')) return false;
  return true;
}

/**
 * Zero-dependency safe ZIP reader using Node built-in zlib (supports STORE=0 and DEFLATE=8).
 */
export function readSafeZipEntries(zipBuffer: Buffer): Array<{ name: string; data: Buffer }> {
  // Locate End of Central Directory (EOCD) signature 0x06054b50
  let eocdOffset = -1;
  for (let i = zipBuffer.length - 22; i >= Math.max(0, zipBuffer.length - 65557); i--) {
    if (zipBuffer.readUInt32LE(i) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset < 0) {
    throw new Error('Invalid ZIP archive: EOCD signature not found');
  }

  const totalEntries = zipBuffer.readUInt16LE(eocdOffset + 10);
  const cdOffset = zipBuffer.readUInt32LE(eocdOffset + 16);
  const entries: Array<{ name: string; data: Buffer }> = [];

  let ptr = cdOffset;
  let totalUncompressed = 0;

  for (let idx = 0; idx < totalEntries; idx++) {
    if (ptr + 46 > zipBuffer.length || zipBuffer.readUInt32LE(ptr) !== 0x02014b50) {
      break;
    }
    const method = zipBuffer.readUInt16LE(ptr + 10);
    const compSize = zipBuffer.readUInt32LE(ptr + 20);
    const uncompSize = zipBuffer.readUInt32LE(ptr + 24);
    const nameLen = zipBuffer.readUInt16LE(ptr + 28);
    const extraLen = zipBuffer.readUInt16LE(ptr + 30);
    const commentLen = zipBuffer.readUInt16LE(ptr + 32);
    const localHeaderOffset = zipBuffer.readUInt32LE(ptr + 42);
    const name = zipBuffer.toString('utf8', ptr + 46, ptr + 46 + nameLen);
    ptr += 46 + nameLen + extraLen + commentLen;

    if (name.endsWith('/')) continue;
    if (!isSafeArchivePath(name)) continue;
    if (uncompSize > MAX_SINGLE_FILE_BYTES) continue;
    totalUncompressed += uncompSize;
    if (totalUncompressed > MAX_TOTAL_UNCOMPRESSED_BYTES) {
      throw new Error('ZIP archive exceeds maximum safe uncompressed size');
    }

    if (localHeaderOffset + 30 > zipBuffer.length || zipBuffer.readUInt32LE(localHeaderOffset) !== 0x04034b50) {
      continue;
    }
    const lhNameLen = zipBuffer.readUInt16LE(localHeaderOffset + 26);
    const lhExtraLen = zipBuffer.readUInt16LE(localHeaderOffset + 28);
    const dataStart = localHeaderOffset + 30 + lhNameLen + lhExtraLen;
    const compSlice = zipBuffer.subarray(dataStart, dataStart + compSize);

    let data: Buffer;
    if (method === 0) {
      data = Buffer.from(compSlice);
    } else if (method === 8) {
      data = zlib.inflateRawSync(compSlice);
    } else {
      continue;
    }
    entries.push({ name, data });
  }

  return entries;
}

export function extractFrontmatterAndBody(rawMarkdown: string): {
  frontmatter: Record<string, unknown>;
  body: string;
} {
  const trimmed = rawMarkdown.replace(/^\uFEFF/, '');
  if (!trimmed.startsWith('---')) {
    return { frontmatter: {}, body: trimmed };
  }
  const endIdx = trimmed.indexOf('\n---', 3);
  if (endIdx < 0) {
    return { frontmatter: {}, body: trimmed };
  }
  const yamlBlock = trimmed.slice(3, endIdx).trim();
  const body = trimmed.slice(endIdx + 4).trim();
  const frontmatter: Record<string, unknown> = {};

  for (const line of yamlBlock.split(/\r?\n/)) {
    const colon = line.indexOf(':');
    if (colon <= 0) continue;
    const key = line.slice(0, colon).trim();
    const val = line.slice(colon + 1).trim();
    if (val.startsWith('[') && val.endsWith(']')) {
      frontmatter[key] = val
        .slice(1, -1)
        .split(',')
        .map(s => s.trim().replace(/^['"]|['"]$/g, ''))
        .filter(Boolean);
    } else if (val === 'true' || val === 'false') {
      frontmatter[key] = val === 'true';
    } else if (/^-?\d+(\.\d+)?$/.test(val)) {
      frontmatter[key] = Number(val);
    } else {
      frontmatter[key] = val.replace(/^['"]|['"]$/g, '');
    }
  }
  return { frontmatter, body };
}

export function extractWikiLinks(text: string): string[] {
  const links = new Set<string>();
  const re = /\[\[([^\]|#]+)(?:#[^\]|]+)?(?:\|[^\]]+)?\]\]/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    const slug = m[1].trim().toLowerCase().replace(/\s+/g, '-');
    if (slug) links.add(slug);
  }
  return Array.from(links);
}

function extractTextFromDocx(buf: Buffer): string {
  try {
    const entries = readSafeZipEntries(buf);
    const docXml = entries.find(e => e.name === 'word/document.xml');
    if (!docXml) return '';
    return docXml.data
      .toString('utf8')
      .replace(/<\/w:p>/g, '\n')
      .replace(/<[^>]+>/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  } catch {
    return '';
  }
}

function extractTextFromPdf(buf: Buffer): string {
  // Lightweight readable-text extractor from PDF text operators without external native deps
  const raw = buf.toString('latin1');
  const matches = raw.match(/\(([A-Za-z0-9 ,.;:!?'"\/\-+%$₹()]{4,})\)/g) ?? [];
  return matches
    .map(s => s.slice(1, -1).replace(/\\[rn]/g, ' '))
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 25_000);
}

export function classifyVaultDocument(
  sourcePath: string,
  frontmatter: Record<string, unknown>,
  text: string
): {
  domain: VaultDomain;
  evidenceTier: EvidenceTier;
  approvedForRetrieval: boolean;
  isPrivate: boolean;
} {
  const lowerPath = sourcePath.toLowerCase();
  const horizon = String(frontmatter.horizon ?? '').toLowerCase();
  const tags = Array.isArray(frontmatter.tags) ? frontmatter.tags.map(t => String(t).toLowerCase()) : [];

  if (lowerPath.includes('raw-unreliable') || lowerPath.includes('unreliable')) {
    return {
      domain: 'trading',
      evidenceTier: 'UNRELIABLE_TRANSCRIPT',
      approvedForRetrieval: false,
      isPrivate: false,
    };
  }

  const isJournal = lowerPath.includes('trading journal') || lowerPath.includes('wiki/journal/');
  if (isJournal) {
    return {
      domain: 'journal',
      evidenceTier: 'PRACTITIONER_HEURISTIC',
      approvedForRetrieval: true,
      isPrivate: true,
    };
  }

  const isPersonalFinance =
    horizon === 'personal_finance' ||
    /emergency-fund|loans-and-credit|seven-pillars-personal-finance|personal-finance|debt_freedom|cracking money|tax|insurance/.test(
      lowerPath
    );

  if (isPersonalFinance) {
    return {
      domain: 'personal_finance',
      evidenceTier: 'PRACTITIONER_HEURISTIC',
      approvedForRetrieval: false, // Excluded from trading retrieval by default
      isPrivate: false,
    };
  }

  if (lowerPath.endsWith('claude.md') || lowerPath.endsWith('start-here.md') || lowerPath.includes('.obsidian/')) {
    return {
      domain: 'system',
      evidenceTier: 'UNVERIFIED',
      approvedForRetrieval: false,
      isPrivate: false,
    };
  }

  const lowerText = text.toLowerCase();
  let evidenceTier: EvidenceTier = 'PRACTITIONER_HEURISTIC';
  if (tags.includes('unverified') || lowerText.includes('not academically validated')) {
    evidenceTier = 'UNVERIFIED';
  } else if (lowerText.includes('peer-reviewed') || lowerText.includes('empirical') || tags.includes('verified')) {
    evidenceTier = 'ACADEMIC_VERIFIED';
  }

  return {
    domain: 'trading',
    evidenceTier,
    approvedForRetrieval: true,
    isPrivate: false,
  };
}

function detectContradictions(text: string, frontmatter: Record<string, unknown>): string[] {
  const out: string[] = [];
  const lower = text.toLowerCase();
  if (lower.includes('not academically validated') && lower.includes('high win rate')) {
    out.push('Claims high win rate despite noting lack of academic validation.');
  }
  if (lower.includes('never use stop') || lower.includes('no stop loss')) {
    out.push('Contains anti-stop-loss claim conflicting with AscentView mandatory stop-loss policy.');
  }
  if (frontmatter.tags && Array.isArray(frontmatter.tags) && frontmatter.tags.includes('unverified')) {
    out.push('Tagged unverified in vault frontmatter; treat as hypothesis requiring OOS validation.');
  }
  return out;
}

function cosine(a: number[], b: number[]): number {
  const n = Math.min(a.length, b.length);
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (let i = 0; i < n; i++) {
    dot += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  const d = Math.sqrt(na) * Math.sqrt(nb);
  return d > 0 ? dot / d : 0;
}

export async function ingestVaultZipBuffer(params: {
  zipBuffer: Buffer;
  archiveName: string;
  tenantId?: string;
  userId?: string;
}): Promise<VaultIngestionSummary> {
  const tenantId = params.tenantId ?? 'org_default';
  const userId = params.userId ?? 'system';
  const entries = readSafeZipEntries(params.zipBuffer);
  const now = Date.now();

  let ingestedCount = 0;
  let skippedDuplicateCount = 0;
  let excludedUnreliableCount = 0;
  let personalFinanceCount = 0;
  let contradictionsFound = 0;

  for (const entry of entries) {
    const lower = entry.name.toLowerCase();
    const ext = lower.slice(lower.lastIndexOf('.'));
    if (!['.md', '.txt', '.docx', '.pdf'].includes(ext)) continue;

    let rawText = '';
    if (ext === '.md' || ext === '.txt') {
      rawText = entry.data.toString('utf8');
    } else if (ext === '.docx') {
      rawText = extractTextFromDocx(entry.data);
    } else if (ext === '.pdf') {
      rawText = extractTextFromPdf(entry.data);
    }
    if (!rawText || rawText.trim().length < 20) continue;

    const { frontmatter, body } = ext === '.md' ? extractFrontmatterAndBody(rawText) : { frontmatter: {}, body: rawText };
    const sanitized = sanitizeUntrustedContextText(body, 28_000);
    const contentHash = crypto.createHash('sha256').update(sanitized).digest('hex');

    const docKey = `${tenantId}:${userId}:${entry.name}`;
    const existing = memoryDocs.get(docKey);
    if (existing && existing.contentHash === contentHash) {
      skippedDuplicateCount++;
      continue;
    }

    const cls = classifyVaultDocument(entry.name, frontmatter, sanitized);
    if (cls.evidenceTier === 'UNRELIABLE_TRANSCRIPT') excludedUnreliableCount++;
    if (cls.domain === 'personal_finance') personalFinanceCount++;

    const contradictions = detectContradictions(sanitized, frontmatter);
    contradictionsFound += contradictions.length;

    const wikiLinks = extractWikiLinks(rawText);
    const title =
      typeof frontmatter.name === 'string'
        ? frontmatter.name
        : entry.name.split('/').pop()?.replace(/\.[^.]+$/, '') || entry.name;
    const docId = existing?.id ?? `vdoc_${crypto.createHash('sha1').update(docKey).digest('hex').slice(0, 16)}`;
    const version = existing ? existing.version + 1 : 1;

    const doc: VaultDocumentRecord = {
      id: docId,
      tenantId,
      userId: cls.isPrivate ? userId : 'system',
      sourcePath: entry.name,
      title,
      docType: String(frontmatter.type ?? ext.slice(1)),
      domain: cls.domain,
      evidenceTier: cls.evidenceTier,
      approvedForRetrieval: cls.approvedForRetrieval,
      isPrivate: cls.isPrivate,
      contentHash,
      version,
      frontmatter,
      wikiLinks,
      contradictions,
      rawExcerpt: sanitized.slice(0, 400),
      ingestedAt: now,
    };

    const chunksText = chunkMarkdownText(sanitized, 600, 90);
    const chunkRows: VaultChunkRecord[] = chunksText.map((txt, idx) => ({
      id: `${docId}_c${idx}`,
      documentId: docId,
      tenantId,
      userId: doc.userId,
      chunkIndex: idx,
      domain: doc.domain,
      evidenceTier: doc.evidenceTier,
      approvedForRetrieval: doc.approvedForRetrieval,
      isPrivate: doc.isPrivate,
      content: txt,
      embedding: computeLocalSemanticVector(txt),
      metadata: { title: doc.title, sourcePath: doc.sourcePath, wikiLinks: doc.wikiLinks },
    }));

    memoryDocs.set(docKey, doc);
    memoryChunks.set(docId, chunkRows);
    for (const slug of wikiLinks) {
      memoryLinks.push({ sourceDocId: docId, targetSlug: slug, tenantId });
    }
    ingestedCount++;

    if (isDatabasePersistenceEnabled()) {
      await withDbTransaction(async client => {
        await client.query(
          `INSERT INTO vault_documents
           (id, tenant_id, user_id, source_path, title, doc_type, domain, evidence_tier, approved_for_retrieval, is_private,
            content_hash, version, frontmatter_json, wiki_links_json, contradictions_json, raw_excerpt, ingested_at)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13::jsonb,$14::jsonb,$15::jsonb,$16,$17)
           ON CONFLICT (tenant_id, user_id, source_path) DO UPDATE SET
             title = EXCLUDED.title,
             domain = EXCLUDED.domain,
             evidence_tier = EXCLUDED.evidence_tier,
             approved_for_retrieval = EXCLUDED.approved_for_retrieval,
             content_hash = EXCLUDED.content_hash,
             version = vault_documents.version + 1,
             frontmatter_json = EXCLUDED.frontmatter_json,
             wiki_links_json = EXCLUDED.wiki_links_json,
             contradictions_json = EXCLUDED.contradictions_json,
             raw_excerpt = EXCLUDED.raw_excerpt,
             ingested_at = EXCLUDED.ingested_at`,
          [
            doc.id,
            doc.tenantId,
            doc.userId,
            doc.sourcePath,
            doc.title,
            doc.docType,
            doc.domain,
            doc.evidenceTier,
            doc.approvedForRetrieval,
            doc.isPrivate,
            doc.contentHash,
            doc.version,
            JSON.stringify(doc.frontmatter),
            JSON.stringify(doc.wikiLinks),
            JSON.stringify(doc.contradictions),
            doc.rawExcerpt,
            doc.ingestedAt,
          ]
        );
        await client.query('DELETE FROM vault_chunks WHERE document_id = $1', [doc.id]);
        for (const ch of chunkRows) {
          await client.query(
            `INSERT INTO vault_chunks
             (id, document_id, tenant_id, user_id, chunk_index, domain, evidence_tier, approved_for_retrieval, is_private, content, embedding_json, metadata_json, created_at)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11::jsonb,$12::jsonb,$13)`,
            [
              ch.id,
              ch.documentId,
              ch.tenantId,
              ch.userId,
              ch.chunkIndex,
              ch.domain,
              ch.evidenceTier,
              ch.approvedForRetrieval,
              ch.isPrivate,
              ch.content,
              JSON.stringify(ch.embedding),
              JSON.stringify(ch.metadata),
              now,
            ]
          );
        }
        await client.query('DELETE FROM vault_concept_links WHERE source_doc_id = $1', [doc.id]);
        for (const slug of doc.wikiLinks) {
          await client.query(
            `INSERT INTO vault_concept_links (id, tenant_id, source_doc_id, target_slug, relation_type, created_at)
             VALUES ($1,$2,$3,$4,'WIKI_LINK',$5)`,
            [`vlnk_${doc.id}_${slug}`.slice(0, 128), doc.tenantId, doc.id, slug, now]
          );
        }
      }).catch(() => {});
    }
  }

  const summary: VaultIngestionSummary = {
    logId: `vlog_${now}`,
    archiveName: params.archiveName,
    totalEntries: entries.length,
    ingestedCount,
    skippedDuplicateCount,
    excludedUnreliableCount,
    personalFinanceCount,
    contradictionsFound,
    unsafeEntriesRejected: 0,
    ingestedAt: now,
  };
  memoryLogs.unshift(summary);

  if (isDatabasePersistenceEnabled()) {
    await safePersistQuery(
      `INSERT INTO vault_ingestion_logs
       (id, tenant_id, user_id, archive_name, total_entries, ingested_count, skipped_duplicate_count, excluded_unreliable_count, personal_finance_count, contradictions_found, created_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
      [
        summary.logId,
        tenantId,
        userId,
        summary.archiveName,
        summary.totalEntries,
        summary.ingestedCount,
        summary.skippedDuplicateCount,
        summary.excludedUnreliableCount,
        summary.personalFinanceCount,
        summary.contradictionsFound,
        now,
      ]
    );
  }

  return summary;
}

export async function ingestVaultZipFromDisk(
  zipPath: string,
  tenantId = 'org_default',
  userId = 'system'
): Promise<VaultIngestionSummary> {
  const buf = fs.readFileSync(zipPath);
  return ingestVaultZipBuffer({
    zipBuffer: buf,
    archiveName: zipPath.split(/[/\\]/).pop() || 'Trading Brain Vault.zip',
    tenantId,
    userId,
  });
}

export async function hybridVaultSearch(params: {
  query: string;
  tenantId?: string;
  userId?: string;
  domain?: VaultDomain;
  approvedOnly?: boolean;
  topK?: number;
}): Promise<VaultSearchHit[]> {
  const tenantId = params.tenantId ?? 'org_default';
  const userId = params.userId ?? 'system';
  const domain = params.domain ?? 'trading';
  const approvedOnly = params.approvedOnly !== false;
  const topK = Math.min(20, Math.max(1, params.topK ?? 6));
  const qVec = computeLocalSemanticVector(params.query);
  const qTerms = params.query
    .toLowerCase()
    .split(/\s+/)
    .filter(t => t.length >= 2);

  const hits: VaultSearchHit[] = [];

  for (const [docId, chunks] of memoryChunks.entries()) {
    const doc = Array.from(memoryDocs.values()).find(d => d.id === docId);
    if (!doc || doc.tenantId !== tenantId) continue;
    if (doc.isPrivate && doc.userId !== userId) continue;
    if (approvedOnly && !doc.approvedForRetrieval) continue;
    if (domain && doc.domain !== domain) continue;

    for (const ch of chunks) {
      const sem = cosine(qVec, ch.embedding);
      const lower = ch.content.toLowerCase();
      const kwMatches = qTerms.filter(t => lower.includes(t)).length;
      const kw = qTerms.length > 0 ? kwMatches / qTerms.length : 0;
      const tierBoost = doc.evidenceTier === 'ACADEMIC_VERIFIED' ? 0.12 : doc.evidenceTier === 'UNVERIFIED' ? -0.08 : 0;
      const score = Number((sem * 0.55 + kw * 0.45 + tierBoost).toFixed(4));
      if (score <= 0.08) continue;

      hits.push({
        chunkId: ch.id,
        documentId: doc.id,
        title: doc.title,
        sourcePath: doc.sourcePath,
        domain: doc.domain,
        evidenceTier: doc.evidenceTier,
        score,
        snippet: ch.content.slice(0, 320),
        relatedConcepts: doc.wikiLinks.slice(0, 5),
      });
    }
  }

  return hits.sort((a, b) => b.score - a.score).slice(0, topK);
}

export function listVaultDocuments(tenantId = 'org_default', userId = 'system'): VaultDocumentRecord[] {
  return Array.from(memoryDocs.values()).filter(
    d => d.tenantId === tenantId && (!d.isPrivate || d.userId === userId)
  );
}

export function getVaultConceptGraph(tenantId = 'org_default'): {
  nodes: Array<{ id: string; title: string; domain: VaultDomain; evidenceTier: EvidenceTier }>;
  edges: Array<{ source: string; targetSlug: string }>;
} {
  const docs = Array.from(memoryDocs.values()).filter(d => d.tenantId === tenantId && !d.isPrivate);
  return {
    nodes: docs.map(d => ({ id: d.id, title: d.title, domain: d.domain, evidenceTier: d.evidenceTier })),
    edges: memoryLinks.filter(l => l.tenantId === tenantId).map(l => ({ source: l.sourceDocId, targetSlug: l.targetSlug })),
  };
}

export function listVaultIngestionLogs(): VaultIngestionSummary[] {
  return [...memoryLogs];
}
