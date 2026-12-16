import net from 'net';
import crypto from 'crypto';
import { config } from '../../config';

export interface DistributedEventEnvelope<T = unknown> {
  eventId: string;
  originInstanceId: string;
  channel: string;
  payload: T;
  timestamp: number;
}

export interface PubSubTransport {
  publish(channel: string, rawMessage: string): Promise<void>;
  subscribe(channel: string, handler: (rawMessage: string) => void): () => void;
}

function encodeRespCommand(args: string[]): string {
  const parts = [`*${args.length}\r\n`];
  for (const a of args) {
    parts.push(`$${Buffer.byteLength(a)}\r\n${a}\r\n`);
  }
  return parts.join('');
}

export async function pingRedis(host = config.redis.host, port = config.redis.port, timeoutMs = 800): Promise<{
  connected: boolean;
  latencyMs: number;
  error?: string;
}> {
  const start = Date.now();
  return new Promise(resolve => {
    const socket = net.createConnection({ host, port });
    let done = false;
    const finish = (connected: boolean, error?: string) => {
      if (done) return;
      done = true;
      socket.destroy();
      resolve({ connected, latencyMs: Date.now() - start, error });
    };

    socket.setTimeout(timeoutMs);
    socket.on('connect', () => {
      socket.write(encodeRespCommand(['PING']));
    });
    socket.on('data', chunk => {
      const text = chunk.toString('utf8');
      if (text.includes('+PONG')) {
        finish(true);
      } else {
        finish(false, `Unexpected Redis response: ${text.trim()}`);
      }
    });
    socket.on('timeout', () => finish(false, 'Redis ping timeout'));
    socket.on('error', err => finish(false, err.message));
  });
}

/**
 * Sends a single Redis command gracefully; returns null if Redis is offline.
 */
export async function execRedisCommand(
  args: string[],
  host = config.redis.host,
  port = config.redis.port,
  timeoutMs = 800
): Promise<string | null> {
  return new Promise(resolve => {
    const socket = net.createConnection({ host, port });
    let done = false;
    const finish = (val: string | null) => {
      if (done) return;
      done = true;
      socket.destroy();
      resolve(val);
    };
    socket.setTimeout(timeoutMs);
    socket.on('connect', () => socket.write(encodeRespCommand(args)));
    socket.on('data', chunk => finish(chunk.toString('utf8')));
    socket.on('timeout', () => finish(null));
    socket.on('error', () => finish(null));
  });
}

/**
 * In-process shared broker fallback for single-instance/offline-Redis dev & test runs.
 */
export class InMemoryBrokerTransport implements PubSubTransport {
  private readonly subs = new Map<string, Set<(raw: string) => void>>();

  async publish(channel: string, rawMessage: string): Promise<void> {
    const set = this.subs.get(channel);
    if (!set) return;
    for (const cb of set) {
      cb(rawMessage);
    }
  }

  subscribe(channel: string, handler: (rawMessage: string) => void): () => void {
    let set = this.subs.get(channel);
    if (!set) {
      set = new Set();
      this.subs.set(channel, set);
    }
    set.add(handler);
    return () => set!.delete(handler);
  }
}

export class DistributedStateService {
  readonly instanceId: string;
  private readonly transport: PubSubTransport;
  private readonly seenEvents = new Set<string>();
  private readonly localCache = new Map<string, { value: unknown; expiresAt: number }>();
  private readonly localLocks = new Map<string, { token: string; expiresAt: number }>();
  private readonly localRateLimits = new Map<string, { count: number; resetAt: number }>();

  constructor(transport?: PubSubTransport, instanceId?: string) {
    this.transport = transport ?? new InMemoryBrokerTransport();
    this.instanceId = instanceId ?? `inst_${crypto.randomUUID().slice(0, 8)}`;
  }

  async publish<T>(channel: string, payload: T, explicitEventId?: string): Promise<DistributedEventEnvelope<T>> {
    const envelope: DistributedEventEnvelope<T> = {
      eventId: explicitEventId ?? `evt_${crypto.randomUUID().slice(0, 12)}`,
      originInstanceId: this.instanceId,
      channel,
      payload,
      timestamp: Date.now()
    };
    const serialized = JSON.stringify(envelope);
    // Attempt best-effort Redis PUBLISH while using active transport
    if (process.env.REDIS_ENABLED === 'true') {
      await execRedisCommand(['PUBLISH', channel, serialized]);
    }
    await this.transport.publish(channel, serialized);
    return envelope;
  }

  subscribe<T>(channel: string, handler: (event: DistributedEventEnvelope<T>) => void): () => void {
    return this.transport.subscribe(channel, raw => {
      try {
        const parsed = JSON.parse(raw) as DistributedEventEnvelope<T>;
        // Idempotent consumer guard: skip duplicates
        if (this.seenEvents.has(parsed.eventId)) return;
        this.seenEvents.add(parsed.eventId);
        if (this.seenEvents.size > 5000) {
          const first = this.seenEvents.values().next().value;
          if (first) this.seenEvents.delete(first);
        }
        handler(parsed);
      } catch {
        // Ignore malformed messages
      }
    });
  }

  async acquireLock(key: string, ttlMs = 5000): Promise<string | null> {
    const token = crypto.randomUUID();
    const now = Date.now();
    if (process.env.REDIS_ENABLED === 'true') {
      const resp = await execRedisCommand(['SET', `lock:${key}`, token, 'PX', String(ttlMs), 'NX']);
      if (resp && resp.includes('+OK')) return token;
      if (resp && resp.includes('$-1')) return null;
      // Fall through gracefully only when Redis unreachable
    }
    const existing = this.localLocks.get(key);
    if (existing && existing.expiresAt > now) {
      return null;
    }
    this.localLocks.set(key, { token, expiresAt: now + ttlMs });
    return token;
  }

  async releaseLock(key: string, token: string): Promise<boolean> {
    if (process.env.REDIS_ENABLED === 'true') {
      await execRedisCommand(['DEL', `lock:${key}`]);
    }
    const existing = this.localLocks.get(key);
    if (existing && existing.token === token) {
      this.localLocks.delete(key);
      return true;
    }
    return false;
  }

  async cacheSet(key: string, value: unknown, ttlMs = 10_000): Promise<void> {
    if (process.env.REDIS_ENABLED === 'true') {
      await execRedisCommand(['SET', `cache:${key}`, JSON.stringify(value), 'PX', String(ttlMs)]);
    }
    this.localCache.set(key, { value, expiresAt: Date.now() + ttlMs });
  }

  cacheGet<T>(key: string, nowMs = Date.now()): T | null {
    const entry = this.localCache.get(key);
    if (!entry) return null;
    if (entry.expiresAt <= nowMs) {
      this.localCache.delete(key);
      return null;
    }
    return entry.value as T;
  }

  cacheInvalidate(key: string): void {
    this.localCache.delete(key);
  }

  checkRateLimit(key: string, maxRequests: number, windowMs: number, nowMs = Date.now()): { allowed: boolean; remaining: number } {
    const cur = this.localRateLimits.get(key);
    if (!cur || cur.resetAt <= nowMs) {
      this.localRateLimits.set(key, { count: 1, resetAt: nowMs + windowMs });
      return { allowed: true, remaining: Math.max(0, maxRequests - 1) };
    }
    if (cur.count >= maxRequests) {
      return { allowed: false, remaining: 0 };
    }
    cur.count++;
    return { allowed: true, remaining: Math.max(0, maxRequests - cur.count) };
  }
}

export const sharedBrokerTransport = new InMemoryBrokerTransport();
export const distributedState = new DistributedStateService(sharedBrokerTransport);
