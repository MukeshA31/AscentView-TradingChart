import type { ChartSettings, ICandle } from '../models/chart-models';
import type { CoordinateTransformer } from './coordinate-transformer';

export interface Volume {
  buyVolume: string;
  sellVolume: string;
  unknownVolume: string;
  totalVolume: string;
  delta: string;
  deltaPercent: number | null;
  tradeCount: number;
}
export interface Level extends Volume {
  price: string;
  isPoc: boolean;
}
export interface FlowBar extends Volume {
  openTime: number;
  open: string;
  high: string;
  low: string;
  close: string;
  coverage: string;
  cumulativeDelta: string;
  cvdPartial: boolean;
  bucketSize: string;
  pointOfControl: string;
  levels: Level[];
  imbalances?: { price: string; side: string; stacked: boolean; ratio: number; from: string }[];
}
export interface FlowResponse {
  first?: number;
  status: string;
  gap?: number;
  bars: FlowBar[];
  persistence: string;
}
export const defaults = {
  ticks: 0,
  precision: 3,
  font: 12,
  opacity: 55,
  minimum: 0,
  poc: true,
  summary: true,
  delta: true,
  cvd: true,
  reset: 'continuous',
  anchor: '',
  buy: '',
  sell: '',
  highlight: '#d99b26',
  imbalance: false,
  percent: 300,
  stack: 3,
  dominant: 0,
  opposing: 0,
};
export type FlowStyle = typeof defaults;

export function levelAt(c: ICandle | undefined, price: number) {
  const b = c?.flow;
  if (!b) return '';
  const l = b.levels.find((v) => price >= +v.price && price < +v.price + +b.bucketSize);
  if (!l) return '';
  return [
    new Date(b.openTime).toISOString(),
    l.price + (l.isPoc ? ' POC' : ''),
    'Sell ' + l.sellVolume,
    'Buy ' + l.buyVolume,
    'Unknown ' + l.unknownVolume,
    'Vol ' + l.totalVolume,
    'Δ ' + l.delta,
    (l.deltaPercent ?? '—') + '%',
    l.tradeCount + ' fills',
    b.coverage,
    'Binance Spot',
    ...(b.imbalances
      ?.filter((i) => i.price === l.price)
      .map((i) => i.side + ' ' + i.ratio.toFixed(2) + '×' + (i.stacked ? ' stack from ' + i.from : '')) ??
      []),
  ].join(' · ');
}

export function drawFlow(
  ctx: CanvasRenderingContext2D,
  tr: CoordinateTransformer,
  cfg: ChartSettings,
  candles: ICandle[],
  start: number,
  end: number,
  width: number,
  height: number,
) {
  const { theme, barSpacing: w, chartType } = cfg;
  const s = cfg.flowStyle ?? defaults;
  const buy = s.buy || theme.bullColor,
    sell = s.sell || theme.bearColor;
  const fmt = (v: string) =>
    Number(v).toLocaleString('en-US', {
      maximumFractionDigits: s.precision,
      notation: Math.abs(+v) > 99999 ? 'compact' : 'standard',
      useGrouping: false,
    });
  const visible = candles
    .slice(start, end + 1)
    .map((c) => c.flow)
    .filter((b): b is FlowBar => !!b);
  const cvds = visible.map((b) => +b.cumulativeDelta);
  const min = Math.min(...cvds),
    max = Math.max(...cvds);
  const peak = Math.max(...visible.map((b) => Math.abs(+b.delta)), 1e-10);
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 0, width, height);
  ctx.clip();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = s.font + 'px "Chivo Mono", monospace';
  const label = (x: number, y: number, str: string) => {
    if (ctx.measureText(str).width < w - 6) ctx.fillText(str, x, y);
  };
  const strip = Math.min(88, height * 0.24);
  for (let i = start; i <= end; i++) {
    const c = candles[i];
    const b = c.flow;
    if (!b) {
      const x = tr.indexToScreenX(i, candles.length);
      const isBull = c.close >= c.open;
      const color = isBull ? buy : sell;
      const yHigh = tr.priceToScreenY(c.high);
      const yLow = tr.priceToScreenY(c.low);
      const yOpen = tr.priceToScreenY(c.open);
      const yClose = tr.priceToScreenY(c.close);
      ctx.globalAlpha = 1;
      ctx.strokeStyle = color;
      ctx.lineWidth = Math.max(1, Math.min(2, w * 0.08));
      ctx.beginPath();
      ctx.moveTo(x, yHigh);
      ctx.lineTo(x, yLow);
      ctx.stroke();
      const bodyW = Math.max(2, w * 0.65);
      const bodyTop = Math.min(yOpen, yClose);
      const bodyH = Math.max(1, Math.abs(yClose - yOpen));
      ctx.fillStyle = color;
      ctx.fillRect(x - bodyW / 2, bodyTop, bodyW, bodyH);
      continue;
    }
    const x = tr.indexToScreenX(i, candles.length);
    const volume = Math.max(...b.levels.map((l) => +l.totalVolume), 1e-10);
    const marks = new Map(s.imbalance ? b.imbalances?.map((m) => [m.price, m]) : []);
    for (const l of b.levels) {
      if (+l.totalVolume < s.minimum) continue;
      const a = tr.priceToScreenY(+l.price),
        z = tr.priceToScreenY(+l.price + +b.bucketSize);
      const y = Math.min(a, z),
        h = Math.max(1, Math.abs(a - z));
      if (y > height || y + h < 0) continue;
      const ratio = +l.totalVolume / volume;
      const size = w * 0.93 * (chartType === 'footprint-volume' ? ratio : 1);
      ctx.fillStyle = +l.delta > 0 ? buy : +l.delta < 0 ? sell : theme.textColor;
      ctx.globalAlpha = 0.12 + (ratio * s.opacity) / 120;
      ctx.fillRect(x - w * 0.465, y, Math.max(1, size), Math.max(1, h - 1));
      ctx.globalAlpha = 1;
      const mark = marks.get(l.price);
      if (mark) {
        ctx.fillStyle = mark.side === 'BUY' ? buy : sell;
        ctx.fillRect(x + (mark.side === 'BUY' ? 0.44 : -0.46) * w, y, mark.stacked ? 6 : 3, h);
      }
      if (l.isPoc && s.poc) {
        ctx.strokeStyle = s.highlight;
        ctx.strokeRect(x - w * 0.465, y, w * 0.93, h);
      }
      if (h < s.font + 2 || w < 35) continue;
      ctx.fillStyle = theme.textColor;
      const delta = (+l.delta > 0 ? '+' : '') + fmt(l.delta);
      const pair = fmt(l.sellVolume) + ' × ' + fmt(l.buyVolume);
      label(
        x,
        y + h / 2,
        chartType === 'footprint-volume'
          ? fmt(l.totalVolume)
          : chartType === 'footprint-bid' && ctx.measureText(pair).width < w - 6
            ? pair
            : delta,
      );
    }
    if (s.summary && w > 65) {
      ctx.fillStyle = theme.textColor;
      label(x, height - strip + 10, (b.coverage === 'PARTIAL' ? '~ ' : '') + 'V ' + fmt(b.totalVolume));
      label(x, height - strip + 26, 'Δ ' + fmt(b.delta) + ' · ' + (b.deltaPercent?.toFixed(1) ?? '—') + '%');
    }
    if (s.delta) {
      ctx.fillStyle = +b.delta >= 0 ? buy : sell;
      ctx.fillRect(x - w * 0.34, height - strip * 0.29, w * 0.68, -(+b.delta / peak) * strip * 0.24);
    }
  }
  if (s.cvd) {
    ctx.strokeStyle = theme.lineColor;
    ctx.lineWidth = 2;
    ctx.beginPath();
    for (let i = start; i <= end; i++) {
      const b = candles[i].flow;
      if (!b) continue;
      const x = tr.indexToScreenX(i, candles.length);
      const y = height - 4 - ((+b.cumulativeDelta - min) / (max - min || 1)) * strip * 0.48;
      if (i === start || b.coverage === 'PARTIAL') ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
  }
  ctx.restore();
}
