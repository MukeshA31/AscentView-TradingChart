import { ICandle } from '../chart/models/chart-models';
import {
  DetectedChartPattern,
  SrAnalysisResult,
  SrWindowDays,
  SrZone,
  SwingPoint,
} from './trading-brain.models';

function roundPrice(n: number, refPrice?: number): number {
  const ref = refPrice ?? Math.abs(n);
  if (ref >= 1000) return Math.round((n + Number.EPSILON) * 100) / 100;
  if (ref >= 10) return Math.round((n + Number.EPSILON) * 100) / 100;
  if (ref >= 1) return Math.round((n + Number.EPSILON) * 1000) / 1000;
  return Math.round((n + Number.EPSILON) * 100000) / 100000;
}

export function calcAtrSeries(candles: ICandle[], period = 14): number {
  if (candles.length < 2) return 0;
  const start = Math.max(1, candles.length - period);
  let sum = 0;
  let count = 0;
  for (let i = start; i < candles.length; i++) {
    const c = candles[i];
    const prevClose = candles[i - 1].close;
    const tr = Math.max(c.high - c.low, Math.abs(c.high - prevClose), Math.abs(c.low - prevClose));
    sum += tr;
    count++;
  }
  return count > 0 ? sum / count : 0;
}

export function detectSwingPoints(
  candles: ICandle[],
  left = 3,
  right = 3
): { highs: SwingPoint[]; lows: SwingPoint[] } {
  const highs: SwingPoint[] = [];
  const lows: SwingPoint[] = [];
  if (candles.length < left + right + 1) return { highs, lows };

  for (let i = left; i < candles.length - right; i++) {
    let isHigh = true;
    let isLow = true;
    for (let j = i - left; j <= i + right; j++) {
      if (j === i) continue;
      if (candles[j].high > candles[i].high) isHigh = false;
      if (candles[j].low < candles[i].low) isLow = false;
    }
    if (isHigh) highs.push({ index: i, price: candles[i].high, timestamp: candles[i].timestamp });
    if (isLow) lows.push({ index: i, price: candles[i].low, timestamp: candles[i].timestamp });
  }
  return { highs, lows };
}

interface LinearFit {
  slope: number;
  intercept: number;
  r2: number;
  valueAt: (x: number) => number;
}

function linearRegression(points: Array<{ x: number; y: number }>): LinearFit {
  const n = points.length;
  if (n < 2) {
    const y0 = points[0]?.y ?? 0;
    return { slope: 0, intercept: y0, r2: 0, valueAt: () => y0 };
  }
  let sx = 0, sy = 0, sxx = 0, sxy = 0;
  for (const p of points) {
    sx += p.x;
    sy += p.y;
    sxx += p.x * p.x;
    sxy += p.x * p.y;
  }
  const denom = n * sxx - sx * sx;
  const slope = Math.abs(denom) < 1e-12 ? 0 : (n * sxy - sx * sy) / denom;
  const intercept = (sy - slope * sx) / n;
  const meanY = sy / n;
  let ssTot = 0, ssRes = 0;
  for (const p of points) {
    const pred = slope * p.x + intercept;
    ssTot += (p.y - meanY) ** 2;
    ssRes += (p.y - pred) ** 2;
  }
  const r2 = ssTot < 1e-12 ? 1 : Math.max(0, 1 - ssRes / ssTot);
  return { slope, intercept, r2, valueAt: (x: number) => slope * x + intercept };
}

function approxEqual(a: number, b: number, tol: number): boolean {
  return Math.abs(a - b) <= tol;
}

function minLowBetween(candles: ICandle[], startIdx: number, endIdx: number): SwingPoint {
  const s = Math.max(0, Math.min(startIdx, endIdx));
  const e = Math.min(candles.length - 1, Math.max(startIdx, endIdx));
  let bestIdx = s;
  for (let i = s + 1; i <= e; i++) {
    if (candles[i].low < candles[bestIdx].low) bestIdx = i;
  }
  return { index: bestIdx, price: candles[bestIdx].low, timestamp: candles[bestIdx].timestamp };
}

function maxHighBetween(candles: ICandle[], startIdx: number, endIdx: number): SwingPoint {
  const s = Math.max(0, Math.min(startIdx, endIdx));
  const e = Math.min(candles.length - 1, Math.max(startIdx, endIdx));
  let bestIdx = s;
  for (let i = s + 1; i <= e; i++) {
    if (candles[i].high > candles[bestIdx].high) bestIdx = i;
  }
  return { index: bestIdx, price: candles[bestIdx].high, timestamp: candles[bestIdx].timestamp };
}

/**
 * Geometric Chart Pattern Detector (Classical Western / Murphy Patterns — NOT Candlestick Patterns).
 * Detects forming and confirmed patterns on the visible/loaded candle array and outputs exact
 * canvas drawing geometry so clicking "Add to chart" draws the real pattern lines & labels.
 */
export function detectChartPatterns(candles: ICandle[]): DetectedChartPattern[] {
  const patterns: DetectedChartPattern[] = [];
  if (candles.length < 22) return patterns;

  const lastIdx = candles.length - 1;
  const lastClose = candles[lastIdx].close;
  const atr = calcAtrSeries(candles, 14) || lastClose * 0.005;
  const tolPrice = Math.max(atr * 0.9, lastClose * 0.0035);

  // Use both responsive swings (3,2) and structural swings (5,3)
  const { highs, lows } = detectSwingPoints(candles, 3, 2);
  const recentHighs = highs.slice(-8);
  const recentLows = lows.slice(-8);

  const pushUnique = (p: DetectedChartPattern) => {
    const dup = patterns.some((x) => x.kind === p.kind && Math.abs(x.endIndex - p.endIndex) < 8);
    if (!dup) patterns.push(p);
  };

  // 1. Head & Shoulders (Bearish) — last 3 peaks
  if (recentHighs.length >= 3) {
    const [ls, head, rs] = recentHighs.slice(-3);
    if (
      lastIdx - rs.index <= 28 &&
      head.index - ls.index >= 4 &&
      rs.index - head.index >= 4 &&
      head.price > ls.price + atr * 0.4 &&
      head.price > rs.price + atr * 0.4 &&
      approxEqual(ls.price, rs.price, tolPrice * 2.2)
    ) {
      const nl1 = minLowBetween(candles, ls.index, head.index);
      const nl2 = minLowBetween(candles, head.index, rs.index);
      const nlSlope = nl2.index !== nl1.index ? (nl2.price - nl1.price) / (nl2.index - nl1.index) : 0;
      const necklineNow = nl2.price + nlSlope * (lastIdx - nl2.index);
      const patHeight = Math.max(head.price - (nl1.price + nl2.price) / 2, atr);
      const confirmed = lastClose < necklineNow;
      const tp1 = roundPrice(necklineNow - patHeight * 0.618, lastClose);
      const tp2 = roundPrice(necklineNow - patHeight, lastClose);

      pushUnique({
        id: `hs_${ls.index}_${rs.index}`,
        kind: 'HEAD_AND_SHOULDERS',
        name: 'Head & Shoulders',
        bias: 'BEARISH',
        status: confirmed ? 'CONFIRMED' : 'FORMING',
        confidence: confirmed ? 84 : 71,
        startIndex: ls.index,
        endIndex: lastIdx,
        breakoutLevel: roundPrice(necklineNow, lastClose),
        invalidationLevel: roundPrice(rs.price + atr * 0.4, lastClose),
        targetPrice1: tp1,
        targetPrice2: tp2,
        heightPct: Math.round((patHeight / Math.max(necklineNow, 0.0001)) * 10000) / 100,
        description: confirmed
          ? `Confirmed breakdown below neckline ${roundPrice(necklineNow, lastClose)}. Measured target ${tp2}.`
          : `Right shoulder forming near ${roundPrice(rs.price, lastClose)}; watch neckline ${roundPrice(necklineNow, lastClose)}.`,
        vaultRef: '[[head-and-shoulders]]',
        keyPoints: [
          { index: ls.index, price: ls.price, label: 'LS' },
          { index: head.index, price: head.price, label: 'HEAD' },
          { index: rs.index, price: rs.price, label: 'RS' },
        ],
        lines: [
          { startIndex: nl1.index, startPrice: nl1.price, endIndex: ls.index, endPrice: ls.price, style: 'solid', role: 'boundary' },
          { startIndex: ls.index, startPrice: ls.price, endIndex: nl1.index, endPrice: nl1.price, style: 'solid', role: 'boundary' },
          { startIndex: nl1.index, startPrice: nl1.price, endIndex: head.index, endPrice: head.price, style: 'solid', role: 'boundary' },
          { startIndex: head.index, startPrice: head.price, endIndex: nl2.index, endPrice: nl2.price, style: 'solid', role: 'boundary' },
          { startIndex: nl2.index, startPrice: nl2.price, endIndex: rs.index, endPrice: rs.price, style: 'solid', role: 'boundary' },
          { startIndex: nl1.index, startPrice: nl1.price, endIndex: lastIdx + 6, endPrice: nl2.price + nlSlope * (lastIdx + 6 - nl2.index), style: 'dashed', role: 'neckline', label: 'Neckline' },
        ],
      });
    }
  }

  // 2. Inverse Head & Shoulders (Bullish) — last 3 troughs
  if (recentLows.length >= 3) {
    const [ls, head, rs] = recentLows.slice(-3);
    if (
      lastIdx - rs.index <= 28 &&
      head.index - ls.index >= 4 &&
      rs.index - head.index >= 4 &&
      head.price < ls.price - atr * 0.4 &&
      head.price < rs.price - atr * 0.4 &&
      approxEqual(ls.price, rs.price, tolPrice * 2.2)
    ) {
      const nl1 = maxHighBetween(candles, ls.index, head.index);
      const nl2 = maxHighBetween(candles, head.index, rs.index);
      const nlSlope = nl2.index !== nl1.index ? (nl2.price - nl1.price) / (nl2.index - nl1.index) : 0;
      const necklineNow = nl2.price + nlSlope * (lastIdx - nl2.index);
      const patHeight = Math.max((nl1.price + nl2.price) / 2 - head.price, atr);
      const confirmed = lastClose > necklineNow;
      const tp1 = roundPrice(necklineNow + patHeight * 0.618, lastClose);
      const tp2 = roundPrice(necklineNow + patHeight, lastClose);

      pushUnique({
        id: `ihs_${ls.index}_${rs.index}`,
        kind: 'INV_HEAD_AND_SHOULDERS',
        name: 'Inverse Head & Shoulders',
        bias: 'BULLISH',
        status: confirmed ? 'CONFIRMED' : 'FORMING',
        confidence: confirmed ? 84 : 72,
        startIndex: ls.index,
        endIndex: lastIdx,
        breakoutLevel: roundPrice(necklineNow, lastClose),
        invalidationLevel: roundPrice(rs.price - atr * 0.4, lastClose),
        targetPrice1: tp1,
        targetPrice2: tp2,
        heightPct: Math.round((patHeight / Math.max(necklineNow, 0.0001)) * 10000) / 100,
        description: confirmed
          ? `Confirmed breakout above neckline ${roundPrice(necklineNow, lastClose)}. Measured target ${tp2}.`
          : `Right shoulder forming near ${roundPrice(rs.price, lastClose)}; watch neckline ${roundPrice(necklineNow, lastClose)}.`,
        vaultRef: '[[head-and-shoulders]]',
        keyPoints: [
          { index: ls.index, price: ls.price, label: 'LS' },
          { index: head.index, price: head.price, label: 'HEAD' },
          { index: rs.index, price: rs.price, label: 'RS' },
        ],
        lines: [
          { startIndex: ls.index, startPrice: ls.price, endIndex: nl1.index, endPrice: nl1.price, style: 'solid', role: 'boundary' },
          { startIndex: nl1.index, startPrice: nl1.price, endIndex: head.index, endPrice: head.price, style: 'solid', role: 'boundary' },
          { startIndex: head.index, startPrice: head.price, endIndex: nl2.index, endPrice: nl2.price, style: 'solid', role: 'boundary' },
          { startIndex: nl2.index, startPrice: nl2.price, endIndex: rs.index, endPrice: rs.price, style: 'solid', role: 'boundary' },
          { startIndex: nl1.index, startPrice: nl1.price, endIndex: lastIdx + 6, endPrice: nl2.price + nlSlope * (lastIdx + 6 - nl2.index), style: 'dashed', role: 'neckline', label: 'Neckline' },
        ],
      });
    }
  }

  // 3. Double Top (M) & Triple Top (Bearish)
  if (recentHighs.length >= 2) {
    const [h1, h2] = recentHighs.slice(-2);
    if (lastIdx - h2.index <= 24 && h2.index - h1.index >= 5 && approxEqual(h1.price, h2.price, tolPrice * 1.4)) {
      const midLow = minLowBetween(candles, h1.index, h2.index);
      const topAvg = (h1.price + h2.price) / 2;
      const patHeight = topAvg - midLow.price;
      if (patHeight >= atr * 1.0) {
        const confirmed = lastClose < midLow.price;
        const tp1 = roundPrice(midLow.price - patHeight * 0.618, lastClose);
        const tp2 = roundPrice(midLow.price - patHeight, lastClose);
        pushUnique({
          id: `dt_${h1.index}_${h2.index}`,
          kind: 'DOUBLE_TOP',
          name: 'Double Top (M)',
          bias: 'BEARISH',
          status: confirmed ? 'CONFIRMED' : 'FORMING',
          confidence: confirmed ? 82 : 69,
          startIndex: h1.index,
          endIndex: lastIdx,
          breakoutLevel: roundPrice(midLow.price, lastClose),
          invalidationLevel: roundPrice(Math.max(h1.price, h2.price) + atr * 0.35, lastClose),
          targetPrice1: tp1,
          targetPrice2: tp2,
          heightPct: Math.round((patHeight / Math.max(midLow.price, 0.0001)) * 10000) / 100,
          description: confirmed
            ? `Broke below neckline ${roundPrice(midLow.price, lastClose)} after double rejection near ${roundPrice(topAvg, lastClose)}.`
            : `Twin peaks near ${roundPrice(topAvg, lastClose)}; neckline support at ${roundPrice(midLow.price, lastClose)}.`,
          vaultRef: '[[double-top-and-bottom]]',
          keyPoints: [
            { index: h1.index, price: h1.price, label: 'T1' },
            { index: midLow.index, price: midLow.price, label: 'NL' },
            { index: h2.index, price: h2.price, label: 'T2' },
          ],
          lines: [
            { startIndex: h1.index, startPrice: h1.price, endIndex: midLow.index, endPrice: midLow.price, style: 'solid', role: 'boundary' },
            { startIndex: midLow.index, startPrice: midLow.price, endIndex: h2.index, endPrice: h2.price, style: 'solid', role: 'boundary' },
            { startIndex: h2.index, startPrice: h2.price, endIndex: lastIdx, endPrice: lastClose, style: 'dotted', role: 'boundary' },
            { startIndex: h1.index, startPrice: topAvg, endIndex: h2.index + 4, endPrice: topAvg, style: 'dashed', role: 'boundary', label: 'Resistance' },
            { startIndex: midLow.index, startPrice: midLow.price, endIndex: lastIdx + 6, endPrice: midLow.price, style: 'dashed', role: 'neckline', label: 'Neckline' },
          ],
        });
      }
    }
  }

  // 4. Double Bottom (W) (Bullish)
  if (recentLows.length >= 2) {
    const [l1, l2] = recentLows.slice(-2);
    if (lastIdx - l2.index <= 24 && l2.index - l1.index >= 5 && approxEqual(l1.price, l2.price, tolPrice * 1.4)) {
      const midHigh = maxHighBetween(candles, l1.index, l2.index);
      const botAvg = (l1.price + l2.price) / 2;
      const patHeight = midHigh.price - botAvg;
      if (patHeight >= atr * 1.0) {
        const confirmed = lastClose > midHigh.price;
        const tp1 = roundPrice(midHigh.price + patHeight * 0.618, lastClose);
        const tp2 = roundPrice(midHigh.price + patHeight, lastClose);
        pushUnique({
          id: `db_${l1.index}_${l2.index}`,
          kind: 'DOUBLE_BOTTOM',
          name: 'Double Bottom (W)',
          bias: 'BULLISH',
          status: confirmed ? 'CONFIRMED' : 'FORMING',
          confidence: confirmed ? 82 : 70,
          startIndex: l1.index,
          endIndex: lastIdx,
          breakoutLevel: roundPrice(midHigh.price, lastClose),
          invalidationLevel: roundPrice(Math.min(l1.price, l2.price) - atr * 0.35, lastClose),
          targetPrice1: tp1,
          targetPrice2: tp2,
          heightPct: Math.round((patHeight / Math.max(midHigh.price, 0.0001)) * 10000) / 100,
          description: confirmed
            ? `Breakout above neckline ${roundPrice(midHigh.price, lastClose)} after double support near ${roundPrice(botAvg, lastClose)}.`
            : `Twin lows near ${roundPrice(botAvg, lastClose)}; neckline resistance at ${roundPrice(midHigh.price, lastClose)}.`,
          vaultRef: '[[double-top-and-bottom]]',
          keyPoints: [
            { index: l1.index, price: l1.price, label: 'B1' },
            { index: midHigh.index, price: midHigh.price, label: 'NL' },
            { index: l2.index, price: l2.price, label: 'B2' },
          ],
          lines: [
            { startIndex: l1.index, startPrice: l1.price, endIndex: midHigh.index, endPrice: midHigh.price, style: 'solid', role: 'boundary' },
            { startIndex: midHigh.index, startPrice: midHigh.price, endIndex: l2.index, endPrice: l2.price, style: 'solid', role: 'boundary' },
            { startIndex: l2.index, startPrice: l2.price, endIndex: lastIdx, endPrice: lastClose, style: 'dotted', role: 'boundary' },
            { startIndex: l1.index, startPrice: botAvg, endIndex: l2.index + 4, endPrice: botAvg, style: 'dashed', role: 'boundary', label: 'Support' },
            { startIndex: midHigh.index, startPrice: midHigh.price, endIndex: lastIdx + 6, endPrice: midHigh.price, style: 'dashed', role: 'neckline', label: 'Neckline' },
          ],
        });
      }
    }
  }

  // 5. Triangles, Wedges & Rectangles via linear regression over recent swing highs/lows
  if (recentHighs.length >= 2 && recentLows.length >= 2) {
    const winStart = Math.max(0, lastIdx - 65);
    const wHighs = recentHighs.filter((h) => h.index >= winStart).slice(-4);
    const wLows = recentLows.filter((l) => l.index >= winStart).slice(-4);

    if (wHighs.length >= 2 && wLows.length >= 2) {
      const startI = Math.min(wHighs[0].index, wLows[0].index);
      const spanBars = Math.max(10, lastIdx - startI);
      const upFit = linearRegression(wHighs.map((h) => ({ x: h.index, y: h.price })));
      const loFit = linearRegression(wLows.map((l) => ({ x: l.index, y: l.price })));

      const upperNow = upFit.valueAt(lastIdx);
      const lowerNow = loFit.valueAt(lastIdx);
      const upperStart = upFit.valueAt(startI);
      const lowerStart = loFit.valueAt(startI);
      const heightStart = Math.max(0, upperStart - lowerStart);
      const heightNow = upperNow - lowerNow;

      // Normalized slope in ATR per 10 bars
      const upSlopeNorm = (upFit.slope * 10) / atr;
      const loSlopeNorm = (loFit.slope * 10) / atr;
      const flatThresh = 0.28;

      if (heightStart > atr * 0.8 && spanBars >= 12) {
        const converging = heightNow < heightStart * 0.88 && heightNow > -atr * 0.5;
        const projEnd = lastIdx + 6;
        const shadedPolygon = [
          { index: startI, price: upperStart },
          { index: lastIdx, price: upperNow },
          { index: lastIdx, price: lowerNow },
          { index: startI, price: lowerStart },
        ];

        // Ascending Triangle: flat top, rising bottom
        if (Math.abs(upSlopeNorm) <= flatThresh && loSlopeNorm > flatThresh && converging) {
          const confirmed = lastClose > upperNow;
          pushUnique({
            id: `asc_tri_${startI}_${lastIdx}`,
            kind: 'ASCENDING_TRIANGLE',
            name: 'Ascending Triangle',
            bias: 'BULLISH',
            status: confirmed ? 'CONFIRMED' : 'FORMING',
            confidence: confirmed ? 81 : 73,
            startIndex: startI,
            endIndex: lastIdx,
            breakoutLevel: roundPrice(upperNow, lastClose),
            invalidationLevel: roundPrice(lowerNow - atr * 0.3, lastClose),
            targetPrice1: roundPrice(upperNow + heightStart * 0.618, lastClose),
            targetPrice2: roundPrice(upperNow + heightStart, lastClose),
            heightPct: Math.round((heightStart / Math.max(upperNow, 0.0001)) * 10000) / 100,
            description: `Higher lows pressing into flat resistance at ${roundPrice(upperNow, lastClose)}.`,
            vaultRef: '[[triangles]]',
            keyPoints: [...wHighs.map((h) => ({ index: h.index, price: h.price, label: 'R' })), ...wLows.map((l) => ({ index: l.index, price: l.price, label: 'HL' }))],
            shadedPolygon,
            lines: [
              { startIndex: startI, startPrice: upperStart, endIndex: projEnd, endPrice: upFit.valueAt(projEnd), style: 'solid', role: 'neckline', label: 'Resistance' },
              { startIndex: startI, startPrice: lowerStart, endIndex: projEnd, endPrice: loFit.valueAt(projEnd), style: 'solid', role: 'boundary', label: 'Rising Support' },
            ],
          });
        }
        // Descending Triangle: flat bottom, falling top
        else if (Math.abs(loSlopeNorm) <= flatThresh && upSlopeNorm < -flatThresh && converging) {
          const confirmed = lastClose < lowerNow;
          pushUnique({
            id: `desc_tri_${startI}_${lastIdx}`,
            kind: 'DESCENDING_TRIANGLE',
            name: 'Descending Triangle',
            bias: 'BEARISH',
            status: confirmed ? 'CONFIRMED' : 'FORMING',
            confidence: confirmed ? 81 : 73,
            startIndex: startI,
            endIndex: lastIdx,
            breakoutLevel: roundPrice(lowerNow, lastClose),
            invalidationLevel: roundPrice(upperNow + atr * 0.3, lastClose),
            targetPrice1: roundPrice(lowerNow - heightStart * 0.618, lastClose),
            targetPrice2: roundPrice(lowerNow - heightStart, lastClose),
            heightPct: Math.round((heightStart / Math.max(lowerNow, 0.0001)) * 10000) / 100,
            description: `Lower highs pressing into flat support at ${roundPrice(lowerNow, lastClose)}.`,
            vaultRef: '[[triangles]]',
            keyPoints: [...wHighs.map((h) => ({ index: h.index, price: h.price, label: 'LH' })), ...wLows.map((l) => ({ index: l.index, price: l.price, label: 'S' }))],
            shadedPolygon,
            lines: [
              { startIndex: startI, startPrice: upperStart, endIndex: projEnd, endPrice: upFit.valueAt(projEnd), style: 'solid', role: 'boundary', label: 'Falling Resistance' },
              { startIndex: startI, startPrice: lowerStart, endIndex: projEnd, endPrice: loFit.valueAt(projEnd), style: 'solid', role: 'neckline', label: 'Support' },
            ],
          });
        }
        // Rising Wedge (Bearish): both rising, lower steeper than upper
        else if (upSlopeNorm > 0.15 && loSlopeNorm > upSlopeNorm + 0.12 && converging) {
          const confirmed = lastClose < lowerNow;
          pushUnique({
            id: `rise_wdg_${startI}_${lastIdx}`,
            kind: 'RISING_WEDGE',
            name: 'Rising Wedge',
            bias: 'BEARISH',
            status: confirmed ? 'CONFIRMED' : 'FORMING',
            confidence: confirmed ? 79 : 68,
            startIndex: startI,
            endIndex: lastIdx,
            breakoutLevel: roundPrice(lowerNow, lastClose),
            invalidationLevel: roundPrice(upperNow + atr * 0.3, lastClose),
            targetPrice1: roundPrice(lowerNow - heightStart * 0.618, lastClose),
            targetPrice2: roundPrice(lowerStart, lastClose),
            heightPct: Math.round((heightStart / Math.max(lastClose, 0.0001)) * 10000) / 100,
            description: `Converging upward channel losing momentum — watch breakdown below ${roundPrice(lowerNow, lastClose)}.`,
            vaultRef: '[[wedges-and-rectangles]]',
            keyPoints: [{ index: startI, price: lowerStart, label: 'W0' }, { index: lastIdx, price: lowerNow, label: 'BRK' }],
            shadedPolygon,
            lines: [
              { startIndex: startI, startPrice: upperStart, endIndex: projEnd, endPrice: upFit.valueAt(projEnd), style: 'solid', role: 'boundary' },
              { startIndex: startI, startPrice: lowerStart, endIndex: projEnd, endPrice: loFit.valueAt(projEnd), style: 'dashed', role: 'neckline', label: 'Wedge Base' },
            ],
          });
        }
        // Falling Wedge (Bullish): both falling, upper steeper than lower
        else if (loSlopeNorm < -0.15 && upSlopeNorm < loSlopeNorm - 0.12 && converging) {
          const confirmed = lastClose > upperNow;
          pushUnique({
            id: `fall_wdg_${startI}_${lastIdx}`,
            kind: 'FALLING_WEDGE',
            name: 'Falling Wedge',
            bias: 'BULLISH',
            status: confirmed ? 'CONFIRMED' : 'FORMING',
            confidence: confirmed ? 79 : 68,
            startIndex: startI,
            endIndex: lastIdx,
            breakoutLevel: roundPrice(upperNow, lastClose),
            invalidationLevel: roundPrice(lowerNow - atr * 0.3, lastClose),
            targetPrice1: roundPrice(upperNow + heightStart * 0.618, lastClose),
            targetPrice2: roundPrice(upperStart, lastClose),
            heightPct: Math.round((heightStart / Math.max(lastClose, 0.0001)) * 10000) / 100,
            description: `Converging downward channel exhausting sellers — watch breakout above ${roundPrice(upperNow, lastClose)}.`,
            vaultRef: '[[wedges-and-rectangles]]',
            keyPoints: [{ index: startI, price: upperStart, label: 'W0' }, { index: lastIdx, price: upperNow, label: 'BRK' }],
            shadedPolygon,
            lines: [
              { startIndex: startI, startPrice: upperStart, endIndex: projEnd, endPrice: upFit.valueAt(projEnd), style: 'dashed', role: 'neckline', label: 'Wedge Top' },
              { startIndex: startI, startPrice: lowerStart, endIndex: projEnd, endPrice: loFit.valueAt(projEnd), style: 'solid', role: 'boundary' },
            ],
          });
        }
        // Symmetrical Triangle: falling top, rising bottom
        else if (upSlopeNorm < -flatThresh && loSlopeNorm > flatThresh && converging) {
          const brokeUp = lastClose > upperNow;
          const brokeDn = lastClose < lowerNow;
          pushUnique({
            id: `sym_tri_${startI}_${lastIdx}`,
            kind: 'SYMMETRICAL_TRIANGLE',
            name: 'Symmetrical Triangle',
            bias: brokeUp ? 'BULLISH' : brokeDn ? 'BEARISH' : 'NEUTRAL',
            status: brokeUp || brokeDn ? 'CONFIRMED' : 'FORMING',
            confidence: brokeUp || brokeDn ? 77 : 66,
            startIndex: startI,
            endIndex: lastIdx,
            breakoutLevel: roundPrice(brokeDn ? lowerNow : upperNow, lastClose),
            invalidationLevel: roundPrice(brokeDn ? upperNow : lowerNow, lastClose),
            targetPrice1: roundPrice(brokeDn ? lowerNow - heightStart * 0.618 : upperNow + heightStart * 0.618, lastClose),
            targetPrice2: roundPrice(brokeDn ? lowerNow - heightStart : upperNow + heightStart, lastClose),
            heightPct: Math.round((heightStart / Math.max(lastClose, 0.0001)) * 10000) / 100,
            description: `Coiling volatility between ${roundPrice(lowerNow, lastClose)} and ${roundPrice(upperNow, lastClose)}. Trade confirmed breakout.`,
            vaultRef: '[[triangles]]',
            keyPoints: [],
            shadedPolygon,
            lines: [
              { startIndex: startI, startPrice: upperStart, endIndex: projEnd, endPrice: upFit.valueAt(projEnd), style: 'solid', role: 'boundary' },
              { startIndex: startI, startPrice: lowerStart, endIndex: projEnd, endPrice: loFit.valueAt(projEnd), style: 'solid', role: 'boundary' },
            ],
          });
        }
        // Rectangle / Range Consolidation: both flat
        else if (Math.abs(upSlopeNorm) <= flatThresh && Math.abs(loSlopeNorm) <= flatThresh && heightStart >= atr * 1.1 && heightStart <= atr * 8.5) {
          const midUpper = (upperStart + upperNow) / 2;
          const midLower = (lowerStart + lowerNow) / 2;
          const brokeUp = lastClose > midUpper;
          const brokeDn = lastClose < midLower;
          pushUnique({
            id: `rect_${startI}_${lastIdx}`,
            kind: 'RECTANGLE',
            name: 'Rectangle Consolidation',
            bias: brokeUp ? 'BULLISH' : brokeDn ? 'BEARISH' : 'NEUTRAL',
            status: brokeUp || brokeDn ? 'CONFIRMED' : 'FORMING',
            confidence: brokeUp || brokeDn ? 76 : 64,
            startIndex: startI,
            endIndex: lastIdx,
            breakoutLevel: roundPrice(brokeDn ? midLower : midUpper, lastClose),
            invalidationLevel: roundPrice(brokeDn ? midUpper : midLower, lastClose),
            targetPrice1: roundPrice(brokeDn ? midLower - heightStart * 0.618 : midUpper + heightStart * 0.618, lastClose),
            targetPrice2: roundPrice(brokeDn ? midLower - heightStart : midUpper + heightStart, lastClose),
            heightPct: Math.round((heightStart / Math.max(lastClose, 0.0001)) * 10000) / 100,
            description: `Horizontal range [${roundPrice(midLower, lastClose)} – ${roundPrice(midUpper, lastClose)}]. Watch decisive close outside box.`,
            vaultRef: '[[wedges-and-rectangles]]',
            keyPoints: [],
            shadedPolygon: [
              { index: startI, price: midUpper },
              { index: lastIdx, price: midUpper },
              { index: lastIdx, price: midLower },
              { index: startI, price: midLower },
            ],
            lines: [
              { startIndex: startI, startPrice: midUpper, endIndex: projEnd, endPrice: midUpper, style: 'dashed', role: 'neckline', label: 'Box Top' },
              { startIndex: startI, startPrice: midLower, endIndex: projEnd, endPrice: midLower, style: 'dashed', role: 'boundary', label: 'Box Bottom' },
            ],
          });
        }
      }
    }
  }

  // 6. Bull / Bear Flag (sharp impulse pole over 8-18 bars followed by shallow counter-channel 6-20 bars)
  if (candles.length >= 30) {
    const flagLen = 12;
    const poleLen = 14;
    const flagStart = lastIdx - flagLen;
    const poleStart = Math.max(0, flagStart - poleLen);
    const poleMove = candles[flagStart].close - candles[poleStart].close;
    const flagSlice = candles.slice(flagStart);
    const flagHighFit = linearRegression(flagSlice.map((c, k) => ({ x: flagStart + k, y: c.high })));
    const flagLowFit = linearRegression(flagSlice.map((c, k) => ({ x: flagStart + k, y: c.low })));
    const poleHeight = Math.abs(poleMove);

    if (poleHeight >= atr * 3.8) {
      const flagRange = Math.max(...flagSlice.map((c) => c.high)) - Math.min(...flagSlice.map((c) => c.low));
      if (flagRange <= poleHeight * 0.55) {
        const upFlagNow = flagHighFit.valueAt(lastIdx);
        const loFlagNow = flagLowFit.valueAt(lastIdx);
        if (poleMove > 0 && flagHighFit.slope <= 0 && flagLowFit.slope <= 0.05 * atr) {
          const confirmed = lastClose > upFlagNow;
          pushUnique({
            id: `bflag_${poleStart}_${lastIdx}`,
            kind: 'BULL_FLAG',
            name: 'Bull Flag',
            bias: 'BULLISH',
            status: confirmed ? 'CONFIRMED' : 'FORMING',
            confidence: confirmed ? 83 : 72,
            startIndex: poleStart,
            endIndex: lastIdx,
            breakoutLevel: roundPrice(upFlagNow, lastClose),
            invalidationLevel: roundPrice(loFlagNow - atr * 0.25, lastClose),
            targetPrice1: roundPrice(upFlagNow + poleHeight * 0.618, lastClose),
            targetPrice2: roundPrice(upFlagNow + poleHeight, lastClose),
            heightPct: Math.round((poleHeight / Math.max(lastClose, 0.0001)) * 10000) / 100,
            description: `Strong upward pole (+${roundPrice(poleHeight, lastClose)}) with tight downward pullback channel.`,
            vaultRef: '[[wedges-and-rectangles]]',
            keyPoints: [
              { index: poleStart, price: candles[poleStart].low, label: 'POLE' },
              { index: flagStart, price: candles[flagStart].high, label: 'FLAG' },
            ],
            shadedPolygon: [
              { index: flagStart, price: flagHighFit.valueAt(flagStart) },
              { index: lastIdx, price: upFlagNow },
              { index: lastIdx, price: loFlagNow },
              { index: flagStart, price: flagLowFit.valueAt(flagStart) },
            ],
            lines: [
              { startIndex: poleStart, startPrice: candles[poleStart].low, endIndex: flagStart, endPrice: candles[flagStart].high, style: 'solid', role: 'pole', label: 'Pole' },
              { startIndex: flagStart, startPrice: flagHighFit.valueAt(flagStart), endIndex: lastIdx + 5, endPrice: flagHighFit.valueAt(lastIdx + 5), style: 'dashed', role: 'neckline', label: 'Flag Top' },
              { startIndex: flagStart, startPrice: flagLowFit.valueAt(flagStart), endIndex: lastIdx + 5, endPrice: flagLowFit.valueAt(lastIdx + 5), style: 'solid', role: 'boundary' },
            ],
          });
        } else if (poleMove < 0 && flagLowFit.slope >= 0 && flagHighFit.slope >= -0.05 * atr) {
          const confirmed = lastClose < loFlagNow;
          pushUnique({
            id: `bearflag_${poleStart}_${lastIdx}`,
            kind: 'BEAR_FLAG',
            name: 'Bear Flag',
            bias: 'BEARISH',
            status: confirmed ? 'CONFIRMED' : 'FORMING',
            confidence: confirmed ? 83 : 72,
            startIndex: poleStart,
            endIndex: lastIdx,
            breakoutLevel: roundPrice(loFlagNow, lastClose),
            invalidationLevel: roundPrice(upFlagNow + atr * 0.25, lastClose),
            targetPrice1: roundPrice(loFlagNow - poleHeight * 0.618, lastClose),
            targetPrice2: roundPrice(loFlagNow - poleHeight, lastClose),
            heightPct: Math.round((poleHeight / Math.max(lastClose, 0.0001)) * 10000) / 100,
            description: `Strong downward pole (-${roundPrice(poleHeight, lastClose)}) with tight upward relief channel.`,
            vaultRef: '[[wedges-and-rectangles]]',
            keyPoints: [
              { index: poleStart, price: candles[poleStart].high, label: 'POLE' },
              { index: flagStart, price: candles[flagStart].low, label: 'FLAG' },
            ],
            shadedPolygon: [
              { index: flagStart, price: flagHighFit.valueAt(flagStart) },
              { index: lastIdx, price: upFlagNow },
              { index: lastIdx, price: loFlagNow },
              { index: flagStart, price: flagLowFit.valueAt(flagStart) },
            ],
            lines: [
              { startIndex: poleStart, startPrice: candles[poleStart].high, endIndex: flagStart, endPrice: candles[flagStart].low, style: 'solid', role: 'pole', label: 'Pole' },
              { startIndex: flagStart, startPrice: flagHighFit.valueAt(flagStart), endIndex: lastIdx + 5, endPrice: flagHighFit.valueAt(lastIdx + 5), style: 'solid', role: 'boundary' },
              { startIndex: flagStart, startPrice: flagLowFit.valueAt(flagStart), endIndex: lastIdx + 5, endPrice: flagLowFit.valueAt(lastIdx + 5), style: 'dashed', role: 'neckline', label: 'Flag Base' },
            ],
          });
        }
      }
    }
  }

  return patterns.sort((a, b) => (a.status === 'CONFIRMED' ? 0 : 1) - (b.status === 'CONFIRMED' ? 0 : 1) || b.confidence - a.confidence);
}

/**
 * 1-Day / 2-Day Windowed Main & Sub-Main Support & Resistance Area Detector.
 * Strictly scopes zones to the last 1 or 2 trading days so historical charts stay clean!
 */
export function detectWindowedSrZones(
  candles: ICandle[],
  windowDays: SrWindowDays,
  timeframe: string
): SrAnalysisResult {
  if (candles.length < 4) {
    return {
      windowDays,
      windowStartIndex: 0,
      windowStartTimestamp: candles[0]?.timestamp ?? 0,
      windowLabel: `${windowDays}D Window`,
      isHigherTimeframeNote: null,
      zones: [],
    };
  }

  const lastIdx = candles.length - 1;
  const lastTs = candles[lastIdx].timestamp;
  const lastClose = candles[lastIdx].close;
  const tfUpper = (timeframe || '').toUpperCase();
  const isDailyOrHigher = tfUpper === 'D' || tfUpper === '1D' || tfUpper === 'W' || tfUpper === '1W' || tfUpper === 'M' || tfUpper === '1M';

  // Determine start index of the last `windowDays` trading days (grouped by UTC/local date string)
  let windowStartIndex = 0;
  let isHigherTimeframeNote: string | null = null;

  if (isDailyOrHigher) {
    // On D/W charts, strictly 1–2 bars isn't enough for swing clusters — use recent 1–2 sessions (~20-40 bars) with a clear note
    const fallbackBars = windowDays === 1 ? 20 : 40;
    windowStartIndex = Math.max(0, candles.length - fallbackBars);
    isHigherTimeframeNote = `On ${timeframe} timeframe, showing last ${fallbackBars} bars to form ${windowDays}D-style Main/Sub S&R bands. Switch to 1m–1h for strict 1–2 day intraday zones.`;
  } else {
    const dayKey = (ts: number) => {
      const d = new Date(ts);
      return `${d.getUTCFullYear()}-${d.getUTCMonth()}-${d.getUTCDate()}`;
    };
    const seenDays = new Set<string>();
    for (let i = lastIdx; i >= 0; i--) {
      seenDays.add(dayKey(candles[i].timestamp));
      if (seenDays.size > windowDays) {
        windowStartIndex = i + 1;
        break;
      }
      windowStartIndex = i;
    }
    // Safety fallback if timestamps are tight
    if (lastIdx - windowStartIndex < 6) {
      const cutoff = lastTs - windowDays * 24 * 60 * 60 * 1000;
      windowStartIndex = Math.max(0, candles.findIndex((c) => c.timestamp >= cutoff));
      if (lastIdx - windowStartIndex < 6) windowStartIndex = Math.max(0, lastIdx - 24);
    }
  }

  const windowSlice = candles.slice(windowStartIndex);
  const atr = calcAtrSeries(windowSlice, 14) || lastClose * 0.003;
  const bandHalfWidth = Math.max(atr * 0.25, lastClose * 0.0008);
  const clusterTol = Math.max(atr * 0.65, lastClose * 0.0018);

  // Collect candidate price pivots inside the 1D/2D window
  interface PivotCand {
    price: number;
    index: number;
    type: 'HIGH' | 'LOW';
    weight: number;
  }
  const cands: PivotCand[] = [];

  // Window extremes always carry high weight (Main S/R anchors)
  let winHighIdx = windowStartIndex;
  let winLowIdx = windowStartIndex;
  for (let i = windowStartIndex; i <= lastIdx; i++) {
    if (candles[i].high > candles[winHighIdx].high) winHighIdx = i;
    if (candles[i].low < candles[winLowIdx].low) winLowIdx = i;
  }
  cands.push({ price: candles[winHighIdx].high, index: winHighIdx, type: 'HIGH', weight: 3 });
  cands.push({ price: candles[winLowIdx].low, index: winLowIdx, type: 'LOW', weight: 3 });

  // Local swings within the window (2 left, 2 right)
  const local = detectSwingPoints(windowSlice, 2, 2);
  for (const h of local.highs) {
    cands.push({ price: h.price, index: windowStartIndex + h.index, type: 'HIGH', weight: 1.5 });
  }
  for (const l of local.lows) {
    cands.push({ price: l.price, index: windowStartIndex + l.index, type: 'LOW', weight: 1.5 });
  }

  // Cluster pivots into zones
  interface Cluster {
    prices: number[];
    indices: number[];
    weight: number;
    lastIndex: number;
  }
  const clusters: Cluster[] = [];
  for (const c of cands) {
    let matched: Cluster | null = null;
    for (const cl of clusters) {
      const avg = cl.prices.reduce((a, b) => a + b, 0) / cl.prices.length;
      if (Math.abs(c.price - avg) <= clusterTol) {
        matched = cl;
        break;
      }
    }
    if (matched) {
      matched.prices.push(c.price);
      matched.indices.push(c.index);
      matched.weight += c.weight;
      if (c.index > matched.lastIndex) matched.lastIndex = c.index;
    } else {
      clusters.push({ prices: [c.price], indices: [c.index], weight: c.weight, lastIndex: c.index });
    }
  }

  // Count wick touches across the entire window for each cluster
  const rawZones = clusters.map((cl) => {
    const center = cl.prices.reduce((a, b) => a + b, 0) / cl.prices.length;
    const minP = Math.min(...cl.prices);
    const maxP = Math.max(...cl.prices);
    const bottom = roundPrice(Math.min(minP, center - bandHalfWidth * 0.7), lastClose);
    const top = roundPrice(Math.max(maxP, center + bandHalfWidth * 0.7), lastClose);
    let touches = 0;
    for (let i = windowStartIndex; i <= lastIdx; i++) {
      if (candles[i].high >= bottom && candles[i].low <= top) touches++;
    }
    const kind: 'SUPPORT' | 'RESISTANCE' = center >= lastClose ? 'RESISTANCE' : 'SUPPORT';
    const strength = Math.min(100, Math.round(cl.weight * 18 + Math.min(touches, 8) * 6));
    return {
      center: roundPrice(center, lastClose),
      top,
      bottom,
      kind,
      touches,
      strength,
      lastTouchIndex: cl.lastIndex,
    };
  });

  // Sort resistances & supports by strength to crown MAIN vs SUB_MAIN
  const resZones = rawZones.filter((z) => z.kind === 'RESISTANCE').sort((a, b) => b.strength - a.strength || a.center - b.center);
  const supZones = rawZones.filter((z) => z.kind === 'SUPPORT').sort((a, b) => b.strength - a.strength || b.center - a.center);

  const zones: SrZone[] = [];
  resZones.slice(0, 4).forEach((z, idx) => {
    const tier = idx === 0 ? 'MAIN' : 'SUB_MAIN';
    zones.push({
      id: `sr_r_${windowDays}_${idx}`,
      kind: 'RESISTANCE',
      tier,
      label: tier === 'MAIN' ? `MAIN R1` : `SUB R${idx}`,
      top: z.top,
      bottom: z.bottom,
      center: z.center,
      touches: z.touches,
      strength: z.strength,
      windowStartIndex,
      windowEndIndex: lastIdx,
      windowDays,
      lastTouchIndex: z.lastTouchIndex,
      isCurrentDay: true,
    });
  });

  supZones.slice(0, 4).forEach((z, idx) => {
    const tier = idx === 0 ? 'MAIN' : 'SUB_MAIN';
    zones.push({
      id: `sr_s_${windowDays}_${idx}`,
      kind: 'SUPPORT',
      tier,
      label: tier === 'MAIN' ? `MAIN S1` : `SUB S${idx}`,
      top: z.top,
      bottom: z.bottom,
      center: z.center,
      touches: z.touches,
      strength: z.strength,
      windowStartIndex,
      windowEndIndex: lastIdx,
      windowDays,
      lastTouchIndex: z.lastTouchIndex,
      isCurrentDay: true,
    });
  });

  return {
    windowDays,
    windowStartIndex,
    windowStartTimestamp: candles[windowStartIndex].timestamp,
    windowLabel: isDailyOrHigher ? `Recent ${candles.length - windowStartIndex} Bars` : `Last ${windowDays} Day${windowDays > 1 ? 's' : ''}`,
    isHigherTimeframeNote,
    zones,
  };
}
