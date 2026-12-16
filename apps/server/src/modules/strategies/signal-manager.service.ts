import { StrategySignal } from './strategy.types';
import { DomainPersistence } from '../persistence/domain-persistence.service';

const signalStore: StrategySignal[] = [];
const dedupKeys = new Set<string>();
const MAX_SIGNALS = 500;

type SignalListener = (signal: StrategySignal) => void;
const listeners = new Set<SignalListener>();

export function onSignalCreated(listener: SignalListener): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function recordSignal(signal: StrategySignal): { recorded: boolean; signal: StrategySignal } {
  if (dedupKeys.has(signal.dedupKey)) {
    const existing = signalStore.find(s => s.dedupKey === signal.dedupKey) ?? signal;
    return { recorded: false, signal: existing };
  }

  dedupKeys.add(signal.dedupKey);
  signalStore.unshift(signal);
  DomainPersistence.saveSignal(signal);

  if (signalStore.length > MAX_SIGNALS) {
    const removed = signalStore.pop();
    if (removed) dedupKeys.delete(removed.dedupKey);
  }

  for (const listener of listeners) {
    try {
      listener(signal);
    } catch {
      // Ignore listener errors
    }
  }

  return { recorded: true, signal };
}

export function listSignals(filter?: {
  status?: StrategySignal['confirmationStatus'];
  strategyId?: string;
  instrument?: string;
}): StrategySignal[] {
  const now = Date.now();
  return signalStore
    .map(s => {
      if (s.confirmationStatus === 'CONFIRMED' && s.expiresAt && now > s.expiresAt) {
        return { ...s, confirmationStatus: 'EXPIRED' as const };
      }
      return s;
    })
    .filter(s => {
      if (filter?.status && s.confirmationStatus !== filter.status) return false;
      if (filter?.strategyId && s.strategyId !== filter.strategyId) return false;
      if (filter?.instrument && s.instrument !== filter.instrument) return false;
      return true;
    });
}

export function invalidateSignal(signalId: string, reason: string): StrategySignal | null {
  const idx = signalStore.findIndex(s => s.id === signalId);
  if (idx === -1) return null;
  const updated: StrategySignal = {
    ...signalStore[idx],
    confirmationStatus: 'INVALIDATED',
    rejectionReasons: [...signalStore[idx].rejectionReasons, reason]
  };
  signalStore[idx] = updated;
  DomainPersistence.updateSignalStatus(signalId, 'INVALIDATED', reason);
  return updated;
}

export async function hydrateSignalsFromPostgres(): Promise<number> {
  const rows = await DomainPersistence.hydrateSignalsFromDb();
  for (const s of rows) {
    if (!dedupKeys.has(s.dedupKey)) {
      dedupKeys.add(s.dedupKey);
      signalStore.push(s);
    }
  }
  return rows.length;
}

export function clearSignalsForTests(): void {
  signalStore.length = 0;
  dedupKeys.clear();
}
