import { ICandle, ScaleMode, ViewportTransform } from '../models/chart-models';
import { CoordinateTransformer } from './coordinate-transformer';

export interface PriceTick {
  price: number;
  y: number;
  label: string;
}

export interface TimeTick {
  barIndex: number;
  x: number;
  label: string;
  isMajor: boolean;
}

const NICE_TIME_STEPS_MS: number[] = [
  1 * 60_000,       // 1m
  2 * 60_000,       // 2m
  5 * 60_000,       // 5m
  10 * 60_000,      // 10m
  15 * 60_000,      // 15m
  30 * 60_000,      // 30m
  60 * 60_000,      // 1h
  2 * 60 * 60_000,  // 2h
  4 * 60 * 60_000,  // 4h
  6 * 60 * 60_000,  // 6h
  12 * 60 * 60_000, // 12h
  24 * 60 * 60_000, // 1D
  2 * 24 * 60 * 60_000,
  3 * 24 * 60 * 60_000,
  7 * 24 * 60 * 60_000, // 1W
  30 * 24 * 60 * 60_000 // 1M
];

/**
 * Snaps a raw positive interval to a clean human-friendly 1, 2, 2.5, 5, 10 * 10^k step.
 */
export function computeNiceStep(rawStep: number): number {
  if (!Number.isFinite(rawStep) || rawStep <= 0) return 1;
  const exp = Math.floor(Math.log10(rawStep));
  const pow = Math.pow(10, exp);
  const fraction = rawStep / pow;

  let niceFraction: number;
  if (fraction <= 1) niceFraction = 1;
  else if (fraction <= 2) niceFraction = 2;
  else if (fraction <= 2.5) niceFraction = 2.5;
  else if (fraction <= 5) niceFraction = 5;
  else niceFraction = 10;

  return niceFraction * pow;
}

function decimalsForStep(step: number, samplePrice: number): number {
  if (step >= 1) {
    return samplePrice >= 10000 ? 0 : 1;
  }
  const s = step.toFixed(6).replace(/0+$/, '');
  const dotIdx = s.indexOf('.');
  return dotIdx === -1 ? 1 : Math.min(4, Math.max(2, s.length - dotIdx - 1));
}

export function formatPriceLabel(price: number, step: number): string {
  const decimals = decimalsForStep(step, Math.abs(price));
  if (Math.abs(price) >= 1000) {
    return price.toLocaleString('en-IN', {
      minimumFractionDigits: decimals,
      maximumFractionDigits: decimals,
    });
  }
  return price.toFixed(decimals);
}

/**
 * Computes clean, non-overlapping Y-axis price ticks for both expanded and compressed ranges.
 */
export function computeNicePriceTicks(
  transform: ViewportTransform,
  transformer: CoordinateTransformer,
  scaleMode: ScaleMode,
  minSpacingPx: number = 38
): PriceTick[] {
  const { minPrice, maxPrice, height, basePrice } = transform;
  if (height <= 0 || !Number.isFinite(minPrice) || !Number.isFinite(maxPrice) || maxPrice <= minPrice) {
    return [];
  }

  const targetCount = Math.max(3, Math.floor(height / Math.max(28, minSpacingPx)));

  if ((scaleMode === 'percentage' || scaleMode === 'indexed') && basePrice > 0) {
    const isIdx = scaleMode === 'indexed';
    const minVal = isIdx ? (minPrice / basePrice) * 100 : ((minPrice - basePrice) / basePrice) * 100;
    const maxVal = isIdx ? (maxPrice / basePrice) * 100 : ((maxPrice - basePrice) / basePrice) * 100;
    const stepVal = computeNiceStep((maxVal - minVal) / targetCount);
    const startVal = Math.ceil(minVal / stepVal) * stepVal;
    const ticks: PriceTick[] = [];
    let lastY = Infinity;

    for (let v = startVal; v <= maxVal + stepVal * 0.001; v += stepVal) {
      const price = isIdx ? basePrice * (v / 100) : basePrice * (1 + v / 100);
      const y = Math.round(transformer.priceToScreenY(price));
      if (y >= 10 && y <= height - 10 && Math.abs(lastY - y) >= minSpacingPx * 0.75) {
        const dec = stepVal < 1 ? 2 : 1;
        const label = isIdx ? v.toFixed(dec) : `${v > 0 ? '+' : ''}${v.toFixed(dec)}%`;
        ticks.push({ price, y, label });
        lastY = y;
      }
    }
    return ticks;
  }

  const step = computeNiceStep((maxPrice - minPrice) / targetCount);
  const start = Math.ceil(minPrice / step) * step;
  const ticks: PriceTick[] = [];
  let lastY = Infinity;
  const maxIterations = 200;

  for (let i = 0, p = start; i < maxIterations && p <= maxPrice + step * 0.001; i++, p += step) {
    const cleanP = Math.round(p / step) * step;
    const y = Math.round(transformer.priceToScreenY(cleanP));
    if (y >= 10 && y <= height - 10 && Math.abs(lastY - y) >= minSpacingPx * 0.75) {
      ticks.push({
        price: cleanP,
        y,
        label: formatPriceLabel(cleanP, step),
      });
      lastY = y;
    }
  }

  return ticks;
}

function estimateBarDurationMs(candles: ICandle[], startIdx: number, endIdx: number): number {
  const diffs: number[] = [];
  const from = Math.max(1, startIdx);
  const to = Math.min(candles.length - 1, endIdx);
  for (let i = from; i <= to && diffs.length < 30; i++) {
    const d = candles[i].timestamp - candles[i - 1].timestamp;
    if (d > 0) diffs.push(d);
  }
  if (diffs.length === 0) return 15 * 60_000;
  diffs.sort((a, b) => a - b);
  return diffs[Math.floor(diffs.length / 2)];
}

/**
 * Computes clean, clock-aligned X-axis time ticks that adapt dynamically when expanding or compressing.
 */
export function computeNiceTimeTicks(
  candles: ICandle[],
  width: number,
  barSpacing: number,
  transformer: CoordinateTransformer,
  minSpacingPx: number = 68
): TimeTick[] {
  if (!candles || candles.length === 0 || width <= 0 || barSpacing <= 0) return [];

  const totalBars = candles.length;
  const startIdx = Math.max(0, transformer.screenXToIndex(0, totalBars));
  const endIdx = Math.max(startIdx, transformer.screenXToIndex(width, totalBars));
  if (endIdx < startIdx) return [];

  const barMs = estimateBarDurationMs(candles, startIdx, Math.min(totalBars - 1, endIdx));
  const minStepMs = (minSpacingPx / barSpacing) * barMs;
  const stepMs = NICE_TIME_STEPS_MS.find(s => s >= minStepMs) ?? NICE_TIME_STEPS_MS[NICE_TIME_STEPS_MS.length - 1];
  const stepMinutes = Math.round(stepMs / 60_000);
  const isDailyOrHigher = stepMs >= 24 * 60 * 60_000;

  const ticks: TimeTick[] = [];
  let lastX = -Infinity;
  let lastBucket = -1;
  const lastCandleTs = candles[totalBars - 1].timestamp;

  for (let i = startIdx; i <= endIdx; i++) {
    const ts = i < totalBars ? candles[i].timestamp : lastCandleTs + (i - (totalBars - 1)) * barMs;
    const prevTs = i > 0
      ? (i - 1 < totalBars ? candles[i - 1].timestamp : lastCandleTs + (i - 1 - (totalBars - 1)) * barMs)
      : null;
    const x = Math.round(transformer.indexToScreenX(i, totalBars));
    if (x < 24 || x > width - 24) continue;

    const d = new Date(ts);
    const prevD = prevTs !== null ? new Date(prevTs) : null;
    const isDayChange = prevD !== null && (d.getDate() !== prevD.getDate() || d.getMonth() !== prevD.getMonth());

    const totalLocalMins = d.getHours() * 60 + d.getMinutes();
    const currentBucket = Math.floor(ts / stepMs);

    let matchesInterval = false;
    if (isDailyOrHigher) {
      matchesInterval = isDayChange && currentBucket !== lastBucket;
    } else if (stepMinutes > 0 && stepMinutes < 1440) {
      matchesInterval = totalLocalMins % stepMinutes === 0 || currentBucket > lastBucket;
    } else {
      matchesInterval = currentBucket !== lastBucket;
    }

    if (!isDayChange && !matchesInterval) continue;

    const requiredGap = isDayChange ? Math.min(44, minSpacingPx * 0.65) : minSpacingPx;
    if (x - lastX < requiredGap) continue;

    let label: string;
    if (isDayChange || isDailyOrHigher) {
      const month = d.toLocaleString('en-US', { month: 'short' });
      label = isDayChange && !isDailyOrHigher ? `${d.getDate()}` : `${d.getDate()} ${month}`;
    } else {
      label = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
    }

    ticks.push({
      barIndex: i,
      x,
      label,
      isMajor: isDayChange,
    });
    lastX = x;
    lastBucket = currentBucket;
  }

  return ticks;
}
