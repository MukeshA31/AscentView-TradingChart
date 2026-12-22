import { ICandle } from '../../models/chart-models';
import { CoordinateTransformer } from '../../engine/coordinate-transformer';

export interface SmcStructureLine {
  startIndex: number;
  endIndex: number;
  price: number;
  tag: 'BOS' | 'CHoCH';
  color: string;
  dashed: boolean;
  labelSize: 'tiny' | 'small' | 'normal';
  above: boolean;
  internal: boolean;
}

export interface SmcSwingLabel {
  index: number;
  price: number;
  text: 'HH' | 'LH' | 'HL' | 'LL';
  color: string;
  isHigh: boolean;
}

export interface SmcEqualHL {
  startIndex: number;
  endIndex: number;
  startPrice: number;
  endPrice: number;
  text: 'EQH' | 'EQL';
  color: string;
  labelSize: 'tiny' | 'small' | 'normal';
  isHigh: boolean;
}

export interface SmcOrderBlock {
  startIndex: number;
  high: number;
  low: number;
  bias: 1 | -1;
  internal: boolean;
  color: string;
}

export interface SmcFvg {
  startIndex: number;
  endIndex: number;
  top: number;
  bottom: number;
  bias: 1 | -1;
  color: string;
}

export interface SmcMtfLevel {
  labelH: string;
  labelL: string;
  high: number;
  low: number;
  highIndex: number;
  lowIndex: number;
  color: string;
  style: string;
}

export interface LuxAlgoSmcOutput {
  structures: SmcStructureLine[];
  swingLabels: SmcSwingLabel[];
  equalHLs: SmcEqualHL[];
  internalOrderBlocks: SmcOrderBlock[];
  swingOrderBlocks: SmcOrderBlock[];
  fvgs: SmcFvg[];
  trailing: {
    top: number;
    bottom: number;
    barIndex: number;
    lastTopIndex: number;
    lastBottomIndex: number;
    swingBias: number;
  } | null;
  mtfLevels: SmcMtfLevel[];
  trendBiasByBar: number[];
}

interface PivotState {
  currentLevel: number | null;
  lastLevel: number | null;
  crossed: boolean;
  barIndex: number;
}

function hexToRgba(hex: string, alpha: number): string {
  const clean = (hex || '#3179f5').replace('#', '');
  const full = clean.length >= 6 ? clean.slice(0, 6) : '3179f5';
  const r = parseInt(full.slice(0, 2), 16) || 0;
  const g = parseInt(full.slice(2, 4), 16) || 0;
  const b = parseInt(full.slice(4, 6), 16) || 0;
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

function parseBool(v: any, fallback: boolean): boolean {
  if (typeof v === 'boolean') return v;
  if (v === 'true') return true;
  if (v === 'false') return false;
  return fallback;
}

function parseNum(v: any, fallback: number): number {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}

function parseStr(v: any, fallback: string): string {
  return typeof v === 'string' && v.length > 0 ? v : fallback;
}

function calcTrSeries(candles: ICandle[]): number[] {
  const tr = new Array<number>(candles.length).fill(0);
  for (let i = 0; i < candles.length; i++) {
    const c = candles[i];
    if (i === 0) {
      tr[i] = c.high - c.low;
    } else {
      const pc = candles[i - 1].close;
      tr[i] = Math.max(c.high - c.low, Math.abs(c.high - pc), Math.abs(c.low - pc));
    }
  }
  return tr;
}

function calcRmaAtr(tr: number[], period: number): number[] {
  const out = new Array<number>(tr.length).fill(0);
  if (tr.length === 0) return out;
  const alpha = 1 / period;
  let running = tr[0];
  for (let i = 0; i < tr.length; i++) {
    if (i < period) {
      running = (running * i + tr[i]) / (i + 1);
    } else {
      running = alpha * tr[i] + (1 - alpha) * running;
    }
    out[i] = running;
  }
  return out;
}

export function computeLuxAlgoSmc(candles: ICandle[], rawInputs: Record<string, any> = {}): LuxAlgoSmcOutput {
  const n = candles.length;
  if (n < 10) {
    return {
      structures: [],
      swingLabels: [],
      equalHLs: [],
      internalOrderBlocks: [],
      swingOrderBlocks: [],
      fvgs: [],
      trailing: null,
      mtfLevels: [],
      trendBiasByBar: [],
    };
  }

  // Inputs mapped 1:1 from LuxAlgo Smart Money Concepts Pine v5
  const modeInput = parseStr(rawInputs['modeInput'], 'Historical');
  const styleInput = parseStr(rawInputs['styleInput'], 'Colored');
  const showInternalsInput = parseBool(rawInputs['showInternalsInput'], true);
  const showInternalBullInput = parseStr(rawInputs['showInternalBullInput'], 'All');
  const internalBullColorInput = parseStr(rawInputs['internalBullColorInput'], '#089981');
  const showInternalBearInput = parseStr(rawInputs['showInternalBearInput'], 'All');
  const internalBearColorInput = parseStr(rawInputs['internalBearColorInput'], '#F23645');
  const internalFilterConfluenceInput = parseBool(rawInputs['internalFilterConfluenceInput'], false);
  const internalStructureSize = parseStr(rawInputs['internalStructureSize'], 'tiny') as 'tiny' | 'small' | 'normal';

  const showStructureInput = parseBool(rawInputs['showStructureInput'], true);
  const showSwingBullInput = parseStr(rawInputs['showSwingBullInput'], 'All');
  const swingBullColorInput = parseStr(rawInputs['swingBullColorInput'], '#089981');
  const showSwingBearInput = parseStr(rawInputs['showSwingBearInput'], 'All');
  const swingBearColorInput = parseStr(rawInputs['swingBearColorInput'], '#F23645');
  const swingStructureSize = parseStr(rawInputs['swingStructureSize'], 'small') as 'tiny' | 'small' | 'normal';
  const showSwingsInput = parseBool(rawInputs['showSwingsInput'], false);
  const swingsLengthInput = Math.max(10, Math.min(200, Math.round(parseNum(rawInputs['swingsLengthInput'], 50))));
  const showHighLowSwingsInput = parseBool(rawInputs['showHighLowSwingsInput'], true);

  const showInternalOrderBlocksInput = parseBool(rawInputs['showInternalOrderBlocksInput'], true);
  const internalOrderBlocksSizeInput = Math.max(1, Math.min(20, Math.round(parseNum(rawInputs['internalOrderBlocksSizeInput'], 5))));
  const showSwingOrderBlocksInput = parseBool(rawInputs['showSwingOrderBlocksInput'], false);
  const swingOrderBlocksSizeInput = Math.max(1, Math.min(20, Math.round(parseNum(rawInputs['swingOrderBlocksSizeInput'], 5))));
  const orderBlockFilterInput = parseStr(rawInputs['orderBlockFilterInput'], 'Atr');
  const orderBlockMitigationInput = parseStr(rawInputs['orderBlockMitigationInput'], 'High/Low');
  const internalBullishOBColor = parseStr(rawInputs['internalBullishOrderBlockColor'], '#3179f5');
  const internalBearishOBColor = parseStr(rawInputs['internalBearishOrderBlockColor'], '#f77c80');
  const swingBullishOBColor = parseStr(rawInputs['swingBullishOrderBlockColor'], '#1848cc');
  const swingBearishOBColor = parseStr(rawInputs['swingBearishOrderBlockColor'], '#b22833');

  const showEqualHighsLowsInput = parseBool(rawInputs['showEqualHighsLowsInput'], true);
  const equalHighsLowsLengthInput = Math.max(1, Math.min(50, Math.round(parseNum(rawInputs['equalHighsLowsLengthInput'], 3))));
  const equalHighsLowsThresholdInput = Math.max(0, Math.min(0.5, parseNum(rawInputs['equalHighsLowsThresholdInput'], 0.1)));
  const equalHighsLowsSizeInput = parseStr(rawInputs['equalHighsLowsSizeInput'], 'tiny') as 'tiny' | 'small' | 'normal';

  const showFairValueGapsInput = parseBool(rawInputs['showFairValueGapsInput'], false);
  const fairValueGapsThresholdInput = parseBool(rawInputs['fairValueGapsThresholdInput'], true);
  const fairValueGapsBullColor = parseStr(rawInputs['fairValueGapsBullColorInput'], '#00ff68');
  const fairValueGapsBearColor = parseStr(rawInputs['fairValueGapsBearColorInput'], '#ff0008');
  const fairValueGapsExtendInput = Math.max(0, Math.round(parseNum(rawInputs['fairValueGapsExtendInput'], 1)));

  const showDailyLevelsInput = parseBool(rawInputs['showDailyLevelsInput'], false);
  const dailyLevelsStyleInput = parseStr(rawInputs['dailyLevelsStyleInput'], '⎯⎯⎯');
  const dailyLevelsColorInput = parseStr(rawInputs['dailyLevelsColorInput'], '#2157f3');
  const showWeeklyLevelsInput = parseBool(rawInputs['showWeeklyLevelsInput'], false);
  const weeklyLevelsStyleInput = parseStr(rawInputs['weeklyLevelsStyleInput'], '⎯⎯⎯');
  const weeklyLevelsColorInput = parseStr(rawInputs['weeklyLevelsColorInput'], '#2157f3');
  const showMonthlyLevelsInput = parseBool(rawInputs['showMonthlyLevelsInput'], false);
  const monthlyLevelsStyleInput = parseStr(rawInputs['monthlyLevelsStyleInput'], '⎯⎯⎯');
  const monthlyLevelsColorInput = parseStr(rawInputs['monthlyLevelsColorInput'], '#2157f3');

  const isMono = styleInput === 'Monochrome';
  const MONO_BULL = '#b2b5be';
  const MONO_BEAR = '#5d606b';
  const swingBullColor = isMono ? MONO_BULL : swingBullColorInput;
  const swingBearColor = isMono ? MONO_BEAR : swingBearColorInput;
  const internalBullColor = isMono ? MONO_BULL : internalBullColorInput;
  const internalBearColor = isMono ? MONO_BEAR : internalBearColorInput;

  const isPresent = modeInput === 'Present';
  const tr = calcTrSeries(candles);
  const atr200 = calcRmaAtr(tr, 200);
  let cumTr = 0;

  const parsedHighs = new Array<number>(n);
  const parsedLows = new Array<number>(n);

  const swingHigh: PivotState = { currentLevel: null, lastLevel: null, crossed: false, barIndex: 0 };
  const swingLow: PivotState = { currentLevel: null, lastLevel: null, crossed: false, barIndex: 0 };
  const internalHigh: PivotState = { currentLevel: null, lastLevel: null, crossed: false, barIndex: 0 };
  const internalLow: PivotState = { currentLevel: null, lastLevel: null, crossed: false, barIndex: 0 };
  const equalHigh: PivotState = { currentLevel: null, lastLevel: null, crossed: false, barIndex: 0 };
  const equalLow: PivotState = { currentLevel: null, lastLevel: null, crossed: false, barIndex: 0 };

  let swingBias = 0;
  let internalBias = 0;
  let swingLeg = 0;
  let internalLeg = 0;
  let eqLeg = 0;

  let trailingTop = candles[0].high;
  let trailingBottom = candles[0].low;
  let trailingBarIndex = 0;
  let lastTopIndex = 0;
  let lastBottomIndex = 0;

  const structures: SmcStructureLine[] = [];
  const swingLabels: SmcSwingLabel[] = [];
  const equalHLs: SmcEqualHL[] = [];
  const swingOBs: SmcOrderBlock[] = [];
  const internalOBs: SmcOrderBlock[] = [];
  const fvgs: SmcFvg[] = [];
  const trendBiasByBar = new Array<number>(n).fill(0);

  let cumFvgAbs = 0;

  const updateLeg = (barIdx: number, size: number, prevLeg: number): { leg: number; changed: boolean; bullStart: boolean; bearStart: boolean } => {
    if (barIdx < size) return { leg: prevLeg, changed: false, bullStart: false, bearStart: false };
    let highest = -Infinity;
    let lowest = Infinity;
    for (let k = barIdx - size + 1; k <= barIdx; k++) {
      if (candles[k].high > highest) highest = candles[k].high;
      if (candles[k].low < lowest) lowest = candles[k].low;
    }
    const targetIdx = barIdx - size;
    let nextLeg = prevLeg;
    if (candles[targetIdx].high > highest) nextLeg = 0; // BEARISH_LEG
    else if (candles[targetIdx].low < lowest) nextLeg = 1; // BULLISH_LEG
    const delta = nextLeg - prevLeg;
    return {
      leg: nextLeg,
      changed: delta !== 0,
      bullStart: delta === 1,
      bearStart: delta === -1,
    };
  };

  const storeOB = (pivotIdx: number, barIdx: number, internal: boolean, bias: 1 | -1) => {
    const arr = internal ? internalOBs : swingOBs;
    const start = Math.max(0, Math.min(pivotIdx, barIdx - 1));
    const end = Math.max(start, barIdx - 1);
    let bestIdx = start;
    if (bias === -1) {
      let maxH = -Infinity;
      for (let k = start; k <= end; k++) {
        if (parsedHighs[k] > maxH) { maxH = parsedHighs[k]; bestIdx = k; }
      }
    } else {
      let minL = Infinity;
      for (let k = start; k <= end; k++) {
        if (parsedLows[k] < minL) { minL = parsedLows[k]; bestIdx = k; }
      }
    }
    const colorHex = isMono
      ? (bias === -1 ? MONO_BEAR : MONO_BULL)
      : internal
        ? (bias === -1 ? internalBearishOBColor : internalBullishOBColor)
        : (bias === -1 ? swingBearishOBColor : swingBullishOBColor);
    if (arr.length >= 100) arr.pop();
    arr.unshift({
      startIndex: bestIdx,
      high: parsedHighs[bestIdx],
      low: parsedLows[bestIdx],
      bias,
      internal,
      color: colorHex,
    });
  };

  for (let i = 0; i < n; i++) {
    const c = candles[i];
    cumTr += tr[i];
    const atrMeasure = atr200[i] || (c.high - c.low) || 1;
    const volMeasure = orderBlockFilterInput === 'Atr' ? atrMeasure : (i > 0 ? cumTr / i : atrMeasure);
    const highVol = (c.high - c.low) >= 2 * volMeasure;
    parsedHighs[i] = highVol ? c.low : c.high;
    parsedLows[i] = highVol ? c.high : c.low;

    // Trailing extremes
    if (c.high >= trailingTop) { trailingTop = c.high; lastTopIndex = i; }
    if (c.low <= trailingBottom) { trailingBottom = c.low; lastBottomIndex = i; }

    // Fair Value Gaps mitigation
    if (showFairValueGapsInput) {
      for (let f = fvgs.length - 1; f >= 0; f--) {
        if ((c.low < fvgs[f].bottom && fvgs[f].bias === 1) || (c.high > fvgs[f].top && fvgs[f].bias === -1)) {
          fvgs.splice(f, 1);
        }
      }
    }

    // 1. Swing structure pivots
    const sRes = updateLeg(i, swingsLengthInput, swingLeg);
    swingLeg = sRes.leg;
    if (sRes.changed) {
      const pIdx = i - swingsLengthInput;
      if (sRes.bullStart) {
        swingLow.lastLevel = swingLow.currentLevel;
        swingLow.currentLevel = candles[pIdx].low;
        swingLow.crossed = false;
        swingLow.barIndex = pIdx;
        trailingBottom = swingLow.currentLevel;
        trailingBarIndex = pIdx;
        lastBottomIndex = pIdx;
        if (showSwingsInput && swingLow.lastLevel !== null) {
          swingLabels.push({
            index: pIdx,
            price: swingLow.currentLevel,
            text: swingLow.currentLevel < swingLow.lastLevel ? 'LL' : 'HL',
            color: swingBullColor,
            isHigh: false,
          });
        }
      } else if (sRes.bearStart) {
        swingHigh.lastLevel = swingHigh.currentLevel;
        swingHigh.currentLevel = candles[pIdx].high;
        swingHigh.crossed = false;
        swingHigh.barIndex = pIdx;
        trailingTop = swingHigh.currentLevel;
        trailingBarIndex = pIdx;
        lastTopIndex = pIdx;
        if (showSwingsInput && swingHigh.lastLevel !== null) {
          swingLabels.push({
            index: pIdx,
            price: swingHigh.currentLevel,
            text: swingHigh.currentLevel > swingHigh.lastLevel ? 'HH' : 'LH',
            color: swingBearColor,
            isHigh: true,
          });
        }
      }
    }

    // 2. Internal structure pivots (size = 5)
    const iRes = updateLeg(i, 5, internalLeg);
    internalLeg = iRes.leg;
    if (iRes.changed) {
      const pIdx = i - 5;
      if (iRes.bullStart) {
        internalLow.lastLevel = internalLow.currentLevel;
        internalLow.currentLevel = candles[pIdx].low;
        internalLow.crossed = false;
        internalLow.barIndex = pIdx;
      } else if (iRes.bearStart) {
        internalHigh.lastLevel = internalHigh.currentLevel;
        internalHigh.currentLevel = candles[pIdx].high;
        internalHigh.crossed = false;
        internalHigh.barIndex = pIdx;
      }
    }

    // 3. EQH / EQL pivots
    if (showEqualHighsLowsInput) {
      const eRes = updateLeg(i, equalHighsLowsLengthInput, eqLeg);
      eqLeg = eRes.leg;
      if (eRes.changed) {
        const pIdx = i - equalHighsLowsLengthInput;
        if (eRes.bullStart) {
          if (equalLow.currentLevel !== null && Math.abs(equalLow.currentLevel - candles[pIdx].low) < equalHighsLowsThresholdInput * atrMeasure) {
            if (isPresent) {
              const old = equalHLs.findIndex(x => !x.isHigh);
              if (old >= 0) equalHLs.splice(old, 1);
            }
            equalHLs.push({
              startIndex: equalLow.barIndex,
              endIndex: pIdx,
              startPrice: equalLow.currentLevel,
              endPrice: candles[pIdx].low,
              text: 'EQL',
              color: swingBullColor,
              labelSize: equalHighsLowsSizeInput,
              isHigh: false,
            });
          }
          equalLow.lastLevel = equalLow.currentLevel;
          equalLow.currentLevel = candles[pIdx].low;
          equalLow.barIndex = pIdx;
        } else if (eRes.bearStart) {
          if (equalHigh.currentLevel !== null && Math.abs(equalHigh.currentLevel - candles[pIdx].high) < equalHighsLowsThresholdInput * atrMeasure) {
            if (isPresent) {
              const old = equalHLs.findIndex(x => x.isHigh);
              if (old >= 0) equalHLs.splice(old, 1);
            }
            equalHLs.push({
              startIndex: equalHigh.barIndex,
              endIndex: pIdx,
              startPrice: equalHigh.currentLevel,
              endPrice: candles[pIdx].high,
              text: 'EQH',
              color: swingBearColor,
              labelSize: equalHighsLowsSizeInput,
              isHigh: true,
            });
          }
          equalHigh.lastLevel = equalHigh.currentLevel;
          equalHigh.currentLevel = candles[pIdx].high;
          equalHigh.barIndex = pIdx;
        }
      }
    }

    // 4. Display internal & swing BOS / CHoCH + store Order Blocks
    const prevClose = i > 0 ? candles[i - 1].close : c.close;

    const evalBreak = (internal: boolean) => {
      const bullBarOk = !internal || !internalFilterConfluenceInput || (c.high - Math.max(c.close, c.open) > Math.min(c.close, c.open) - c.low);
      const bearBarOk = !internal || !internalFilterConfluenceInput || (c.high - Math.max(c.close, c.open) < Math.min(c.close, c.open) - c.low);
      const pHigh = internal ? internalHigh : swingHigh;
      const pLow = internal ? internalLow : swingLow;
      const curBias = internal ? internalBias : swingBias;
      const bullCol = internal ? internalBullColor : swingBullColor;
      const bearCol = internal ? internalBearColor : swingBearColor;
      const lSize = internal ? internalStructureSize : swingStructureSize;
      const showFlag = internal ? showInternalsInput : showStructureInput;
      const bullFilter = internal ? showInternalBullInput : showSwingBullInput;
      const bearFilter = internal ? showInternalBearInput : showSwingBearInput;
      const showOB = internal ? showInternalOrderBlocksInput : showSwingOrderBlocksInput;

      // Bullish crossover
      if (
        pHigh.currentLevel !== null &&
        !pHigh.crossed &&
        prevClose <= pHigh.currentLevel &&
        c.close > pHigh.currentLevel &&
        (!internal || (internalHigh.currentLevel !== swingHigh.currentLevel && bullBarOk))
      ) {
        const tag: 'BOS' | 'CHoCH' = curBias === -1 ? 'CHoCH' : 'BOS';
        pHigh.crossed = true;
        if (internal) internalBias = 1;
        else swingBias = 1;

        if (showFlag && (bullFilter === 'All' || bullFilter === tag)) {
          if (isPresent) {
            const old = structures.findIndex(s => s.internal === internal && s.above);
            if (old >= 0) structures.splice(old, 1);
          }
          structures.push({
            startIndex: pHigh.barIndex,
            endIndex: i,
            price: pHigh.currentLevel,
            tag,
            color: bullCol,
            dashed: internal,
            labelSize: lSize,
            above: true,
            internal,
          });
        }
        if (showOB) storeOB(pHigh.barIndex, i, internal, 1);
      }

      // Bearish crossunder
      if (
        pLow.currentLevel !== null &&
        !pLow.crossed &&
        prevClose >= pLow.currentLevel &&
        c.close < pLow.currentLevel &&
        (!internal || (internalLow.currentLevel !== swingLow.currentLevel && bearBarOk))
      ) {
        const tag: 'BOS' | 'CHoCH' = curBias === 1 ? 'CHoCH' : 'BOS';
        pLow.crossed = true;
        if (internal) internalBias = -1;
        else swingBias = -1;

        if (showFlag && (bearFilter === 'All' || bearFilter === tag)) {
          if (isPresent) {
            const old = structures.findIndex(s => s.internal === internal && !s.above);
            if (old >= 0) structures.splice(old, 1);
          }
          structures.push({
            startIndex: pLow.barIndex,
            endIndex: i,
            price: pLow.currentLevel,
            tag,
            color: bearCol,
            dashed: internal,
            labelSize: lSize,
            above: false,
            internal,
          });
        }
        if (showOB) storeOB(pLow.barIndex, i, internal, -1);
      }
    };

    evalBreak(true);
    evalBreak(false);

    // 5. Mitigate Order Blocks
    const bearMitSrc = orderBlockMitigationInput === 'Close' ? c.close : c.high;
    const bullMitSrc = orderBlockMitigationInput === 'Close' ? c.close : c.low;
    const mitigate = (arr: SmcOrderBlock[]) => {
      for (let k = arr.length - 1; k >= 0; k--) {
        if ((arr[k].bias === -1 && bearMitSrc > arr[k].high) || (arr[k].bias === 1 && bullMitSrc < arr[k].low)) {
          arr.splice(k, 1);
        }
      }
    };
    if (showInternalOrderBlocksInput) mitigate(internalOBs);
    if (showSwingOrderBlocksInput) mitigate(swingOBs);

    // 6. Fair Value Gaps creation
    if (showFairValueGapsInput && i >= 2) {
      const prev = candles[i - 1];
      const prev2 = candles[i - 2];
      const deltaPct = prev.open !== 0 ? (prev.close - prev.open) / (prev.open * 100) : 0;
      cumFvgAbs += Math.abs(deltaPct);
      const threshold = fairValueGapsThresholdInput ? (cumFvgAbs / (i + 1)) * 2 : 0;
      if (c.low > prev2.high && prev.close > prev2.high && deltaPct > threshold) {
        fvgs.unshift({
          startIndex: i - 1,
          endIndex: i + fairValueGapsExtendInput,
          top: c.low,
          bottom: prev2.high,
          bias: 1,
          color: isMono ? MONO_BULL : fairValueGapsBullColor,
        });
      } else if (c.high < prev2.low && prev.close < prev2.low && -deltaPct > threshold) {
        fvgs.unshift({
          startIndex: i - 1,
          endIndex: i + fairValueGapsExtendInput,
          top: prev2.low,
          bottom: c.high,
          bias: -1,
          color: isMono ? MONO_BEAR : fairValueGapsBearColor,
        });
      }
      if (fvgs.length > 30) fvgs.length = 30;
    }

    trendBiasByBar[i] = internalBias;
  }

  // 7. MTF Previous Period High/Low (Daily / Weekly / Monthly)
  const mtfLevels: SmcMtfLevel[] = [];
  const buildPrevPeriodLevel = (
    keyFn: (ts: number) => string,
    labelH: string,
    labelL: string,
    color: string,
    style: string
  ) => {
    const groups = new Map<string, { high: number; low: number; highIdx: number; lowIdx: number }>();
    const order: string[] = [];
    for (let i = 0; i < n; i++) {
      const k = keyFn(candles[i].timestamp);
      let g = groups.get(k);
      if (!g) {
        g = { high: candles[i].high, low: candles[i].low, highIdx: i, lowIdx: i };
        groups.set(k, g);
        order.push(k);
      } else {
        if (candles[i].high > g.high) { g.high = candles[i].high; g.highIdx = i; }
        if (candles[i].low < g.low) { g.low = candles[i].low; g.lowIdx = i; }
      }
    }
    if (order.length >= 2) {
      const prevKey = order[order.length - 2];
      const pg = groups.get(prevKey)!;
      mtfLevels.push({
        labelH,
        labelL,
        high: pg.high,
        low: pg.low,
        highIndex: pg.highIdx,
        lowIndex: pg.lowIdx,
        color,
        style,
      });
    }
  };

  if (showDailyLevelsInput) {
    buildPrevPeriodLevel(
      (ts) => { const d = new Date(ts); return `${d.getUTCFullYear()}-${d.getUTCMonth()}-${d.getUTCDate()}`; },
      'PDH', 'PDL', dailyLevelsColorInput, dailyLevelsStyleInput
    );
  }
  if (showWeeklyLevelsInput) {
    buildPrevPeriodLevel(
      (ts) => { const d = new Date(ts); return `${d.getUTCFullYear()}-W${Math.floor((d.getUTCDate() + 6) / 7)}-${d.getUTCMonth()}`; },
      'PWH', 'PWL', weeklyLevelsColorInput, weeklyLevelsStyleInput
    );
  }
  if (showMonthlyLevelsInput) {
    buildPrevPeriodLevel(
      (ts) => { const d = new Date(ts); return `${d.getUTCFullYear()}-${d.getUTCMonth()}`; },
      'PMH', 'PML', monthlyLevelsColorInput, monthlyLevelsStyleInput
    );
  }

  return {
    structures: isPresent ? structures : structures.slice(-60),
    swingLabels: showSwingsInput ? (isPresent ? swingLabels.slice(-2) : swingLabels.slice(-30)) : [],
    equalHLs: equalHLs.slice(-20),
    internalOrderBlocks: showInternalOrderBlocksInput ? internalOBs.slice(0, internalOrderBlocksSizeInput) : [],
    swingOrderBlocks: showSwingOrderBlocksInput ? swingOBs.slice(0, swingOrderBlocksSizeInput) : [],
    fvgs: showFairValueGapsInput ? fvgs.slice(0, 15) : [],
    trailing: showHighLowSwingsInput || parseBool(rawInputs['showPremiumDiscountZonesInput'], false)
      ? {
          top: trailingTop,
          bottom: trailingBottom,
          barIndex: trailingBarIndex,
          lastTopIndex,
          lastBottomIndex,
          swingBias,
        }
      : null,
    mtfLevels,
    trendBiasByBar,
  };
}

function sizeToPx(size: 'tiny' | 'small' | 'normal'): number {
  if (size === 'normal') return 12;
  if (size === 'small') return 10.5;
  return 9.5;
}

export function renderLuxAlgoSmcOverlays(
  ctx: CanvasRenderingContext2D,
  transformer: CoordinateTransformer,
  width: number,
  height: number,
  candles: ICandle[],
  rawInputs: Record<string, any>,
  isDark: boolean
): void {
  if (candles.length < 10) return;
  const n = candles.length;
  const out = computeLuxAlgoSmc(candles, rawInputs);

  const showTrend = parseBool(rawInputs['showTrendInput'], false);
  const showPDZones = parseBool(rawInputs['showPremiumDiscountZonesInput'], false);
  const showHLSwings = parseBool(rawInputs['showHighLowSwingsInput'], true);
  const isMono = parseStr(rawInputs['styleInput'], 'Colored') === 'Monochrome';
  const premCol = isMono ? '#5d606b' : parseStr(rawInputs['premiumZoneColorInput'], '#F23645');
  const eqCol = parseStr(rawInputs['equilibriumZoneColorInput'], '#878b94');
  const discCol = isMono ? '#b2b5be' : parseStr(rawInputs['discountZoneColorInput'], '#089981');

  ctx.save();

  // 1. Optional Trend Candle Coloring (plotcandle equivalent)
  if (showTrend) {
    const bullCol = isMono ? '#b2b5be' : parseStr(rawInputs['swingBullColorInput'], '#089981');
    const bearCol = isMono ? '#5d606b' : parseStr(rawInputs['swingBearColorInput'], '#F23645');
    for (let i = 0; i < n; i++) {
      const x = transformer.indexToScreenX(i, n);
      if (x < -10 || x > width + 10) continue;
      const col = out.trendBiasByBar[i] === 1 ? bullCol : bearCol;
      const yH = transformer.priceToScreenY(candles[i].high);
      const yL = transformer.priceToScreenY(candles[i].low);
      const yO = transformer.priceToScreenY(candles[i].open);
      const yC = transformer.priceToScreenY(candles[i].close);
      ctx.strokeStyle = col;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(x, yH);
      ctx.lineTo(x, yL);
      ctx.stroke();
      ctx.fillStyle = col;
      const bTop = Math.min(yO, yC);
      const bH = Math.max(1.5, Math.abs(yC - yO));
      ctx.fillRect(x - 2.5, bTop, 5, bH);
    }
  }

  // 2. Premium / Equilibrium / Discount Zones
  if (showPDZones && out.trailing) {
    const t = out.trailing;
    const x1 = Math.max(0, transformer.indexToScreenX(t.barIndex, n));
    const drawZone = (top: number, bottom: number, color: string, label: string) => {
      const y1 = transformer.priceToScreenY(top);
      const y2 = transformer.priceToScreenY(bottom);
      ctx.fillStyle = hexToRgba(color, 0.14);
      ctx.fillRect(x1, Math.min(y1, y2), Math.max(0, width - x1), Math.max(3, Math.abs(y2 - y1)));
      ctx.fillStyle = color;
      ctx.font = '600 10px Inter, system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(label, (x1 + width) / 2, (y1 + y2) / 2 + 3);
    };
    drawZone(t.top, 0.95 * t.top + 0.05 * t.bottom, premCol, 'Premium');
    drawZone(0.525 * t.top + 0.475 * t.bottom, 0.525 * t.bottom + 0.475 * t.top, eqCol, 'Equilibrium');
    drawZone(0.95 * t.bottom + 0.05 * t.top, t.bottom, discCol, 'Discount');
  }

  // 3. Fair Value Gaps
  for (const fvg of out.fvgs) {
    const x1 = Math.max(0, transformer.indexToScreenX(fvg.startIndex, n));
    const x2 = Math.min(width, transformer.indexToScreenX(fvg.endIndex, n));
    const y1 = transformer.priceToScreenY(fvg.top);
    const y2 = transformer.priceToScreenY(fvg.bottom);
    if (y2 < 0 || y1 > height || x2 < 0) continue;
    ctx.fillStyle = hexToRgba(fvg.color, 0.24);
    ctx.fillRect(x1, Math.min(y1, y2), Math.max(8, x2 - x1), Math.max(3, Math.abs(y2 - y1)));
  }

  // 4. Internal & Swing Order Blocks
  const drawOBList = (list: SmcOrderBlock[]) => {
    for (const ob of list) {
      const x1 = Math.max(0, transformer.indexToScreenX(ob.startIndex, n));
      const y1 = transformer.priceToScreenY(ob.high);
      const y2 = transformer.priceToScreenY(ob.low);
      if (y2 < 0 || y1 > height || x1 > width) continue;
      ctx.fillStyle = hexToRgba(ob.color, ob.internal ? 0.20 : 0.24);
      ctx.fillRect(x1, Math.min(y1, y2), Math.max(0, width - x1), Math.max(3, Math.abs(y2 - y1)));
      if (!ob.internal) {
        ctx.strokeStyle = hexToRgba(ob.color, 0.65);
        ctx.lineWidth = 1;
        ctx.strokeRect(x1, Math.min(y1, y2), Math.max(0, width - x1), Math.max(3, Math.abs(y2 - y1)));
      }
    }
  };
  drawOBList(out.swingOrderBlocks);
  drawOBList(out.internalOrderBlocks);

  // 5. Internal & Swing BOS / CHoCH Lines + Labels
  for (const s of out.structures) {
    const x1 = transformer.indexToScreenX(s.startIndex, n);
    const x2 = transformer.indexToScreenX(s.endIndex, n);
    const y = Math.round(transformer.priceToScreenY(s.price)) + 0.5;
    if (x2 < 0 || x1 > width || y < 0 || y > height) continue;
    ctx.strokeStyle = s.color;
    ctx.lineWidth = s.internal ? 1.1 : 1.5;
    ctx.setLineDash(s.dashed ? [4, 3] : []);
    ctx.beginPath();
    ctx.moveTo(Math.max(0, x1), y);
    ctx.lineTo(Math.min(width, x2), y);
    ctx.stroke();
    ctx.setLineDash([]);

    ctx.font = `700 ${sizeToPx(s.labelSize)}px Inter, system-ui, sans-serif`;
    ctx.fillStyle = s.color;
    ctx.textAlign = 'center';
    ctx.textBaseline = s.above ? 'bottom' : 'top';
    ctx.fillText(s.tag, (x1 + x2) / 2, s.above ? y - 2 : y + 2);
  }

  // 6. EQH / EQL
  for (const eq of out.equalHLs) {
    const x1 = transformer.indexToScreenX(eq.startIndex, n);
    const y1 = transformer.priceToScreenY(eq.startPrice);
    const x2 = transformer.indexToScreenX(eq.endIndex, n);
    const y2 = transformer.priceToScreenY(eq.endPrice);
    if (x2 < 0 || x1 > width) continue;
    ctx.strokeStyle = eq.color;
    ctx.lineWidth = 1.2;
    ctx.setLineDash([2, 3]);
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.font = `700 ${sizeToPx(eq.labelSize)}px Inter, system-ui, sans-serif`;
    ctx.fillStyle = eq.color;
    ctx.textAlign = 'center';
    ctx.textBaseline = eq.isHigh ? 'bottom' : 'top';
    ctx.fillText(eq.text, (x1 + x2) / 2, eq.isHigh ? Math.min(y1, y2) - 2 : Math.max(y1, y2) + 2);
  }

  // 7. Swing Labels (HH / LH / HL / LL)
  for (const sw of out.swingLabels) {
    const x = transformer.indexToScreenX(sw.index, n);
    const y = transformer.priceToScreenY(sw.price);
    if (x < -10 || x > width + 10 || y < 0 || y > height) continue;
    ctx.font = '700 10px Inter, system-ui, sans-serif';
    ctx.fillStyle = sw.color;
    ctx.textAlign = 'center';
    ctx.textBaseline = sw.isHigh ? 'bottom' : 'top';
    ctx.fillText(sw.text, x, sw.isHigh ? y - 4 : y + 4);
  }

  // 8. Strong / Weak High & Low
  if (showHLSwings && out.trailing) {
    const t = out.trailing;
    const bullCol = isMono ? '#b2b5be' : parseStr(rawInputs['swingBullColorInput'], '#089981');
    const bearCol = isMono ? '#5d606b' : parseStr(rawInputs['swingBearColorInput'], '#F23645');
    const drawExtreme = (startIdx: number, price: number, color: string, label: string, isHigh: boolean) => {
      const x1 = Math.max(0, transformer.indexToScreenX(startIdx, n));
      const y = Math.round(transformer.priceToScreenY(price)) + 0.5;
      if (y < 0 || y > height) return;
      ctx.strokeStyle = color;
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(x1, y);
      ctx.lineTo(width, y);
      ctx.stroke();
      ctx.font = '700 10px Inter, system-ui, sans-serif';
      ctx.fillStyle = color;
      ctx.textAlign = 'right';
      ctx.textBaseline = isHigh ? 'bottom' : 'top';
      ctx.fillText(label, width - 8, isHigh ? y - 3 : y + 3);
    };
    drawExtreme(t.lastTopIndex, t.top, bearCol, t.swingBias === -1 ? 'Strong High' : 'Weak High', true);
    drawExtreme(t.lastBottomIndex, t.bottom, bullCol, t.swingBias === 1 ? 'Strong Low' : 'Weak Low', false);
  }

  // 9. Daily / Weekly / Monthly Highs & Lows (PDH/PDL, PWH/PWL, PMH/PML)
  for (const m of out.mtfLevels) {
    const dash = m.style === '----' ? [6, 4] : m.style === '····' ? [2, 3] : [];
    const drawM = (startIdx: number, price: number, label: string) => {
      const x1 = Math.max(0, transformer.indexToScreenX(startIdx, n));
      const y = Math.round(transformer.priceToScreenY(price)) + 0.5;
      if (y < 0 || y > height) return;
      ctx.strokeStyle = m.color;
      ctx.lineWidth = 1.2;
      ctx.setLineDash(dash);
      ctx.beginPath();
      ctx.moveTo(x1, y);
      ctx.lineTo(width, y);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.font = '700 10px Inter, system-ui, sans-serif';
      ctx.fillStyle = m.color;
      ctx.textAlign = 'right';
      ctx.textBaseline = 'middle';
      ctx.fillText(label, width - 6, y - 8);
    };
    drawM(m.highIndex, m.high, m.labelH);
    drawM(m.lowIndex, m.low, m.labelL);
  }

  ctx.restore();
  void isDark;
}
