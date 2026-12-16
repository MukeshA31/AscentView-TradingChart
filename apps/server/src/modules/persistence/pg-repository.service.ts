import { Pool, PoolClient, QueryResult } from 'pg';
import { Database } from '../../database';

export type QueryExecutor = Pick<Pool | PoolClient, 'query'>;

let dbAvailable = false;

export function isDatabasePersistenceEnabled(): boolean {
  if (process.env.PERSISTENCE_MODE === 'memory') return false;
  if (process.env.PERSISTENCE_MODE === 'postgres') return true;
  return process.env.NODE_ENV !== 'test' && dbAvailable;
}

export async function initializePersistence(): Promise<boolean> {
  if (process.env.PERSISTENCE_MODE === 'memory') {
    dbAvailable = false;
    return false;
  }
  try {
    const pool = Database.getPool();
    await pool.query('SELECT 1');
    dbAvailable = true;
    return true;
  } catch {
    dbAvailable = false;
    return false;
  }
}

export async function withDbTransaction<T>(fn: (client: PoolClient) => Promise<T>, customPool?: Pool): Promise<T> {
  const pool = customPool ?? Database.getPool();
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

export async function safePersistWrite(
  sql: string,
  params: unknown[],
  executor?: QueryExecutor
): Promise<QueryResult | null> {
  if (!executor && !isDatabasePersistenceEnabled()) {
    return null;
  }
  const target = executor ?? Database.getPool();
  return target.query(sql, params);
}

export async function safePersistQuery<T = any>(
  sql: string,
  params: unknown[] = [],
  executor?: QueryExecutor
): Promise<T[]> {
  if (!executor && !isDatabasePersistenceEnabled()) {
    return [];
  }
  const target = executor ?? Database.getPool();
  const res = await target.query(sql, params);
  return res.rows as T[];
}

export async function checkDatabaseHealth(): Promise<{ connected: boolean; latencyMs: number; error?: string }> {
  const start = Date.now();
  try {
    const pool = Database.getPool();
    await pool.query('SELECT 1');
    dbAvailable = true;
    return { connected: true, latencyMs: Date.now() - start };
  } catch (err: any) {
    dbAvailable = false;
    return { connected: false, latencyMs: Date.now() - start, error: err?.message ?? 'PostgreSQL unreachable' };
  }
}
