export const researchTimeframes = ['1m', '5m', '15m', '30m', '1h', '4h', '1d'];

export function researchTimeframe(interval: string): string {
  if (interval === 'D') return '1d';
  return researchTimeframes.includes(interval) ? interval : '15m';
}
