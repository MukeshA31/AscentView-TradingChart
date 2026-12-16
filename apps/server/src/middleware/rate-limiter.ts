import { Request, Response, NextFunction } from 'express';

// Token bucket rate limiter for in-memory / single-node edge security
const clientBuckets = new Map<string, { tokens: number; lastRefill: number }>();

export function rateLimiter(options = { capacity: 60, refillPerSecond: 10 }) {
  return (req: Request, res: Response, next: NextFunction) => {
    const ip = req.ip || req.socket.remoteAddress || 'unknown';
    const now = Date.now();

    let bucket = clientBuckets.get(ip);
    if (!bucket) {
      bucket = { tokens: options.capacity, lastRefill: now };
      clientBuckets.set(ip, bucket);
    } else {
      const elapsedSeconds = (now - bucket.lastRefill) / 1000;
      bucket.tokens = Math.min(options.capacity, bucket.tokens + elapsedSeconds * options.refillPerSecond);
      bucket.lastRefill = now;
    }

    if (bucket.tokens >= 1) {
      bucket.tokens -= 1;
      return next();
    } else {
      return res.status(429).json({
        error: 'Too Many Requests',
        message: 'Rate limit exceeded. Please slow down your requests.',
        retryAfterMs: Math.ceil((1 - bucket.tokens) / options.refillPerSecond * 1000)
      });
    }
  };
}
