import { DistributedStateService, InMemoryBrokerTransport } from './redis-distributed.service';

describe('Phase 9.3: Redis & Distributed Multi-Instance State', () => {
  test('shares events across two backend instances with idempotent duplicate filtering', async () => {
    const sharedBroker = new InMemoryBrokerTransport();
    const instanceA = new DistributedStateService(sharedBroker, 'node-a');
    const instanceB = new DistributedStateService(sharedBroker, 'node-b');

    const receivedByB: Array<{ eventId: string; price: number }> = [];
    instanceB.subscribe<{ price: number }>('signals:xauusd', evt => {
      receivedByB.push({ eventId: evt.eventId, price: evt.payload.price });
    });

    await instanceA.publish('signals:xauusd', { price: 2050.5 }, 'evt-dedup-1');
    // Duplicate delivery of same eventId must be ignored by consumer on instance B
    await instanceA.publish('signals:xauusd', { price: 2050.5 }, 'evt-dedup-1');
    await instanceA.publish('signals:xauusd', { price: 2055.0 }, 'evt-dedup-2');

    expect(receivedByB).toEqual([
      { eventId: 'evt-dedup-1', price: 2050.5 },
      { eventId: 'evt-dedup-2', price: 2055.0 }
    ]);
  });

  test('enforces distributed lock exclusivity and expiry cache invalidation', async () => {
    const svc = new DistributedStateService();
    const tok1 = await svc.acquireLock('reconcile:acct1', 5000);
    expect(tok1).not.toBeNull();
    const tok2 = await svc.acquireLock('reconcile:acct1', 5000);
    expect(tok2).toBeNull();
    expect(await svc.releaseLock('reconcile:acct1', tok1!)).toBe(true);
    const tok3 = await svc.acquireLock('reconcile:acct1', 5000);
    expect(tok3).not.toBeNull();

    const t0 = 1_000_000;
    await svc.cacheSet('quote:XAUUSD', { bid: 2000 }, 500);
    expect(svc.cacheGet<{ bid: number }>('quote:XAUUSD', Date.now())).toEqual({ bid: 2000 });
    svc.cacheInvalidate('quote:XAUUSD');
    expect(svc.cacheGet('quote:XAUUSD', t0)).toBeNull();
  });

  test('enforces rate limit window cleanly', () => {
    const svc = new DistributedStateService();
    const t0 = 10_000;
    expect(svc.checkRateLimit('tenant1:api', 2, 1000, t0).allowed).toBe(true);
    expect(svc.checkRateLimit('tenant1:api', 2, 1000, t0 + 100).allowed).toBe(true);
    expect(svc.checkRateLimit('tenant1:api', 2, 1000, t0 + 200).allowed).toBe(false);
    expect(svc.checkRateLimit('tenant1:api', 2, 1000, t0 + 1100).allowed).toBe(true);
  });
});
