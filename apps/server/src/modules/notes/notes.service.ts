import { randomUUID } from 'crypto';
import { isDatabasePersistenceEnabled, safePersistQuery, withDbTransaction } from '../persistence/pg-repository.service';

export interface TradingNoteRecord {
  id: string;
  userId: string;
  title: string;
  content: string;
  category: string;
  symbol: string;
  timeframe: string;
  price?: number | null;
  tags: string[];
  favorite: boolean;
  archived: boolean;
  tradeId?: string | null;
  strategyId?: string | null;
  createdAt: number;
  updatedAt: number;
}

const memoryNotes = new Map<string, TradingNoteRecord>();
let tableEnsured = false;

async function ensureNotesTable(): Promise<void> {
  if (tableEnsured || !isDatabasePersistenceEnabled()) return;
  await withDbTransaction(async client => {
    await client.query(`
      CREATE TABLE IF NOT EXISTS trading_notes (
        id UUID PRIMARY KEY,
        user_id VARCHAR(128) NOT NULL,
        title VARCHAR(255) NOT NULL,
        content TEXT NOT NULL DEFAULT '',
        category VARCHAR(64) NOT NULL DEFAULT 'Market Analysis',
        symbol VARCHAR(64) NOT NULL DEFAULT '',
        timeframe VARCHAR(24) NOT NULL DEFAULT '15m',
        price DOUBLE PRECISION,
        tags_json JSONB NOT NULL DEFAULT '[]'::jsonb,
        favorite BOOLEAN NOT NULL DEFAULT FALSE,
        archived BOOLEAN NOT NULL DEFAULT FALSE,
        trade_id VARCHAR(128),
        strategy_id VARCHAR(128),
        created_at BIGINT NOT NULL,
        updated_at BIGINT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_trading_notes_user ON trading_notes(user_id, updated_at DESC);
    `);
  });
  tableEnsured = true;
}

export async function listUserNotes(userId: string, filters?: {
  search?: string;
  category?: string;
  symbol?: string;
  archived?: boolean;
}): Promise<TradingNoteRecord[]> {
  if (isDatabasePersistenceEnabled()) {
    await ensureNotesTable();
    const rows = await safePersistQuery<any>(
      `SELECT id, user_id, title, content, category, symbol, timeframe, price,
              tags_json, favorite, archived, trade_id, strategy_id, created_at, updated_at
       FROM trading_notes WHERE user_id = $1 ORDER BY updated_at DESC`,
      [userId]
    );
    for (const r of rows) {
      memoryNotes.set(r.id, {
        id: r.id,
        userId: r.user_id,
        title: r.title,
        content: r.content,
        category: r.category,
        symbol: r.symbol,
        timeframe: r.timeframe,
        price: r.price ?? null,
        tags: Array.isArray(r.tags_json) ? r.tags_json : [],
        favorite: Boolean(r.favorite),
        archived: Boolean(r.archived),
        tradeId: r.trade_id ?? null,
        strategyId: r.strategy_id ?? null,
        createdAt: Number(r.created_at),
        updatedAt: Number(r.updated_at)
      });
    }
  }

  let items = Array.from(memoryNotes.values()).filter(n => n.userId === userId);
  if (filters?.archived !== undefined) {
    items = items.filter(n => n.archived === filters.archived);
  }
  if (filters?.category) {
    items = items.filter(n => n.category === filters.category);
  }
  if (filters?.symbol) {
    const s = filters.symbol.toLowerCase();
    items = items.filter(n => n.symbol.toLowerCase().includes(s));
  }
  if (filters?.search) {
    const q = filters.search.toLowerCase();
    items = items.filter(n =>
      n.title.toLowerCase().includes(q) ||
      n.content.toLowerCase().includes(q) ||
      n.tags.some(t => t.toLowerCase().includes(q))
    );
  }
  return items.sort((a, b) => b.updatedAt - a.updatedAt);
}

export async function saveUserNote(
  userId: string,
  payload: Partial<TradingNoteRecord> & { id?: string }
): Promise<TradingNoteRecord> {
  const now = Date.now();
  const existing = payload.id ? memoryNotes.get(payload.id) : undefined;
  if (existing && existing.userId !== userId) {
    throw new Error('FORBIDDEN_NOTE_ACCESS');
  }

  const record: TradingNoteRecord = {
    id: existing?.id ?? payload.id ?? randomUUID(),
    userId,
    title: (payload.title ?? existing?.title ?? 'Untitled Note').trim() || 'Untitled Note',
    content: payload.content ?? existing?.content ?? '',
    category: payload.category ?? existing?.category ?? 'Market Analysis',
    symbol: payload.symbol ?? existing?.symbol ?? '',
    timeframe: payload.timeframe ?? existing?.timeframe ?? '15m',
    price: payload.price !== undefined ? payload.price : (existing?.price ?? null),
    tags: Array.isArray(payload.tags) ? payload.tags : (existing?.tags ?? []),
    favorite: payload.favorite !== undefined ? Boolean(payload.favorite) : (existing?.favorite ?? false),
    archived: payload.archived !== undefined ? Boolean(payload.archived) : (existing?.archived ?? false),
    tradeId: payload.tradeId !== undefined ? payload.tradeId : (existing?.tradeId ?? null),
    strategyId: payload.strategyId !== undefined ? payload.strategyId : (existing?.strategyId ?? null),
    createdAt: existing?.createdAt ?? now,
    updatedAt: now
  };

  memoryNotes.set(record.id, record);

  if (isDatabasePersistenceEnabled()) {
    await ensureNotesTable();
    await withDbTransaction(async client => {
      await client.query(
        `INSERT INTO trading_notes (
          id, user_id, title, content, category, symbol, timeframe, price,
          tags_json, favorite, archived, trade_id, strategy_id, created_at, updated_at
        ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)
        ON CONFLICT (id) DO UPDATE SET
          title = EXCLUDED.title,
          content = EXCLUDED.content,
          category = EXCLUDED.category,
          symbol = EXCLUDED.symbol,
          timeframe = EXCLUDED.timeframe,
          price = EXCLUDED.price,
          tags_json = EXCLUDED.tags_json,
          favorite = EXCLUDED.favorite,
          archived = EXCLUDED.archived,
          trade_id = EXCLUDED.trade_id,
          strategy_id = EXCLUDED.strategy_id,
          updated_at = EXCLUDED.updated_at`,
        [
          record.id, record.userId, record.title, record.content, record.category,
          record.symbol, record.timeframe, record.price ?? null, JSON.stringify(record.tags),
          record.favorite, record.archived, record.tradeId ?? null, record.strategyId ?? null,
          record.createdAt, record.updatedAt
        ]
      );
    });
  }

  return record;
}

export async function deleteUserNote(userId: string, id: string): Promise<boolean> {
  const existing = memoryNotes.get(id);
  if (existing && existing.userId !== userId) {
    throw new Error('FORBIDDEN_NOTE_ACCESS');
  }
  memoryNotes.delete(id);
  if (isDatabasePersistenceEnabled()) {
    await ensureNotesTable();
    await withDbTransaction(async client => {
      await client.query('DELETE FROM trading_notes WHERE id = $1 AND user_id = $2', [id, userId]);
    });
  }
  return true;
}
