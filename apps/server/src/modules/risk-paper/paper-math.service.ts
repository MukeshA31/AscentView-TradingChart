import { toFixedNumber } from '../persistence/decimal-math';
import { InstrumentRiskSpec } from './risk.types';

/**
 * Snaps a price to the instrument's permitted tick size and precision.
 */
export function snapToTick(price: number, tickSize: number, precision = 5): number {
  if (!Number.isFinite(price) || price <= 0) return 0;
  if (!Number.isFinite(tickSize) || tickSize <= 0) return toFixedNumber(price, precision);
  const ticks = Math.round(price / tickSize);
  return toFixedNumber(ticks * tickSize, precision);
}

/**
 * Rounds a quantity down to the nearest permitted quantity step and precision.
 */
export function roundDownToStep(quantity: number, step: number, precision = 4): number {
  if (!Number.isFinite(quantity) || quantity <= 0) return 0;
  if (!Number.isFinite(step) || step <= 0) return toFixedNumber(quantity, precision);
  const steps = Math.floor((quantity + 1e-12) / step);
  return toFixedNumber(steps * step, precision);
}

/**
 * Computes gross unrealized P&L for linear instruments:
 * Long:  (P - E) * Q * M * fxRateToAccount
 * Short: (E - P) * Q * M * fxRateToAccount
 */
export function computeUnrealizedPnl(params: {
  direction: 'LONG' | 'SHORT';
  entryPrice: number;
  executableExitPrice: number;
  quantity: number;
  contractMultiplier: number;
  fxRateToAccount?: number;
  decimals?: number;
}): number {
  const {
    direction,
    entryPrice,
    executableExitPrice,
    quantity,
    contractMultiplier,
    fxRateToAccount = 1,
    decimals = 6
  } = params;
  const diff = direction === 'LONG' ? executableExitPrice - entryPrice : entryPrice - executableExitPrice;
  return toFixedNumber(diff * quantity * contractMultiplier * fxRateToAccount, decimals);
}

/**
 * Computes notional value: entryPrice * quantity * contractMultiplier * fxRateToAccount
 */
export function computeNotionalValue(params: {
  price: number;
  quantity: number;
  contractMultiplier: number;
  fxRateToAccount?: number;
  decimals?: number;
}): number {
  const { price, quantity, contractMultiplier, fxRateToAccount = 1, decimals = 6 } = params;
  return toFixedNumber(price * quantity * contractMultiplier * fxRateToAccount, decimals);
}

/**
 * Computes required initial margin under simple leveraged margin:
 * Required margin = Notional value / Leverage
 */
export function computeRequiredMargin(notionalValue: number, leverage: number, decimals = 6): number {
  const safeLev = leverage > 0 ? leverage : 1;
  return toFixedNumber(notionalValue / safeLev, decimals);
}

/**
 * Computes Margin Level (%) = (Equity / Used Margin) * 100.
 * Returns null when Used Margin is zero to prevent division by zero.
 */
export function computeMarginLevel(equity: number, usedMargin: number): number | null {
  if (!Number.isFinite(usedMargin) || usedMargin <= 0) return null;
  return toFixedNumber((equity / usedMargin) * 100, 2);
}

/**
 * Computes weighted average entry price when adding to an existing position (NETTING).
 */
export function computeWeightedAverageEntry(
  existingQty: number,
  existingAvgPrice: number,
  addedQty: number,
  addedFillPrice: number,
  precision = 6
): number {
  const totalQty = existingQty + addedQty;
  if (totalQty <= 0) return 0;
  return toFixedNumber((existingQty * existingAvgPrice + addedQty * addedFillPrice) / totalQty, precision);
}

/**
 * Computes risk-based position quantity:
 * Risk budget / (Estimated loss per unit at SL + estimated round-trip fee per unit)
 * Rounded down to permitted quantity step.
 */
export function computeRiskBasedQuantity(params: {
  riskBudget: number;
  entryPrice: number;
  stopLoss: number;
  spec: InstrumentRiskSpec;
  feeBps?: number;
}): number {
  const { riskBudget, entryPrice, stopLoss, spec, feeBps = 0 } = params;
  const stopDist = Math.abs(entryPrice - stopLoss);
  if (riskBudget <= 0 || stopDist <= 0) return 0;
  const lossPerUnit = stopDist * spec.contractSize * spec.fxRateToAccount;
  const roundTripFeePerUnit = entryPrice * spec.contractSize * spec.fxRateToAccount * ((feeBps * 2) / 10_000);
  const totalRiskPerUnit = lossPerUnit + roundTripFeePerUnit;
  if (totalRiskPerUnit <= 0) return 0;
  return roundDownToStep(riskBudget / totalRiskPerUnit, spec.quantityStep, spec.quantityPrecision);
}
