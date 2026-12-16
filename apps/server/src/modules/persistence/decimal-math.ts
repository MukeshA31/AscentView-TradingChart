/**
 * Fixed-point decimal-safe arithmetic for financial calculations.
 * Uses integer scaling to avoid binary IEEE-754 floating-point drift.
 */

export function toFixedNumber(value: number, decimals = 2): number {
  if (!Number.isFinite(value)) return 0;
  const factor = Math.pow(10, decimals);
  return Math.round((value + Number.EPSILON * Math.sign(value)) * factor) / factor;
}

export function addMoney(a: number, b: number, decimals = 2): number {
  const factor = Math.pow(10, decimals);
  return (Math.round(a * factor) + Math.round(b * factor)) / factor;
}

export function subMoney(a: number, b: number, decimals = 2): number {
  const factor = Math.pow(10, decimals);
  return (Math.round(a * factor) - Math.round(b * factor)) / factor;
}

export function mulDecimal(a: number, b: number, decimals = 2): number {
  const factor = Math.pow(10, decimals);
  return Math.round(a * b * factor) / factor;
}

export function divDecimal(a: number, b: number, decimals = 4): number {
  if (b === 0) return 0;
  const factor = Math.pow(10, decimals);
  return Math.round((a / b) * factor) / factor;
}
