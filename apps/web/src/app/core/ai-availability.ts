import { inject, signal } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';

const enabled = signal(false);
export const aiEnabled = enabled.asReadonly();
let pending: Promise<void> | undefined;

// Ordinary charts can load immediately. Only AI routes wait for the API.
export function loadFeatures(): Promise<void> {
  return pending ??= fetch('/api/v1/features', { signal: AbortSignal.timeout(3000) })
    .then(async response => {
      if (response.ok) enabled.set((await response.json()).aiEnabled === true);
    })
    .catch(() => enabled.set(false));
}

export const aiGuard: CanActivateFn = async () => {
  const router = inject(Router);
  await loadFeatures();
  return aiEnabled() || router.parseUrl('/chart');
};
