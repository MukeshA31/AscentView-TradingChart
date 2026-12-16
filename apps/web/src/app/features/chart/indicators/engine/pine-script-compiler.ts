import { ICustomIndicatorInput, ICustomIndicatorPlot } from '../models/indicator-models';

export interface PineCompileResult {
  ok: boolean;
  name: string;
  shortName: string;
  isOverlay: boolean;
  inputs: ICustomIndicatorInput[];
  plots: ICustomIndicatorPlot[];
  error?: string;
}

const PINE_COLORS: Record<string, string> = {
  'color.blue': '#2962FF',
  'color.red': '#F23645',
  'color.green': '#089981',
  'color.orange': '#FF9800',
  'color.purple': '#9C27B0',
  'color.yellow': '#F59E0B',
  'color.aqua': '#00BCD4',
  'color.teal': '#009688',
  'color.white': '#E2E8F0',
  'color.black': '#1E293B',
  'color.gray': '#64748B'
};

function mapPineFunctions(expr: string): string {
  return expr
    .replace(/\bta\.sma\s*\(/g, 'SMA(')
    .replace(/\bta\.ema\s*\(/g, 'EMA(')
    .replace(/\bta\.wma\s*\(/g, 'WMA(')
    .replace(/\bta\.rsi\s*\(/g, 'RSI(')
    .replace(/\bta\.stdev\s*\(/g, 'STDEV(')
    .replace(/\bmath\.abs\s*\(/g, 'ABS(')
    .replace(/\bmath\.max\s*\(/g, 'MAX(')
    .replace(/\bmath\.min\s*\(/g, 'MIN(');
}

function splitTopLevelArgs(raw: string): string[] {
  const args: string[] = [];
  let depth = 0;
  let inStr: string | null = null;
  let cur = '';
  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i];
    if ((ch === '"' || ch === "'") && raw[i - 1] !== '\\') {
      inStr = inStr === ch ? null : inStr ? inStr : ch;
    } else if (!inStr) {
      if (ch === '(') depth++;
      else if (ch === ')') depth = Math.max(0, depth - 1);
      else if (ch === ',' && depth === 0) {
        args.push(cur.trim());
        cur = '';
        continue;
      }
    }
    cur += ch;
  }
  if (cur.trim()) args.push(cur.trim());
  return args;
}

export function compilePineScript(source: string, fallbackName = 'My script'): PineCompileResult {
  const lines = source.split(/\r?\n/);
  let name = fallbackName;
  let shortName = '';
  let isOverlay = true;
  const inputs: ICustomIndicatorInput[] = [];
  const plots: ICustomIndicatorPlot[] = [];
  const vars = new Map<string, string>();

  for (let idx = 0; idx < lines.length; idx++) {
    const line = lines[idx].replace(/\/\/.*$/, '').trim();
    if (!line) continue;

    // indicator("Title", shorttitle="...", overlay=true)
    const indMatch = line.match(/^indicator\s*\((.*)\)$/);
    if (indMatch) {
      const args = splitTopLevelArgs(indMatch[1]);
      if (args[0]) {
        const strMatch = args[0].match(/^["'](.+)["']$/);
        if (strMatch) name = strMatch[1];
      }
      for (const a of args.slice(1)) {
        const ov = a.match(/^overlay\s*=\s*(true|false)$/);
        if (ov) isOverlay = ov[1] === 'true';
        const st = a.match(/^shorttitle\s*=\s*["'](.+)["']$/);
        if (st) shortName = st[1];
      }
      continue;
    }

    // varName = input.int(14, "Label") or input.float(...) or input(...)
    const inputMatch = line.match(/^([a-zA-Z_]\w*)\s*=\s*input(?:\.(?:int|float))?\s*\((.*)\)$/);
    if (inputMatch) {
      const id = inputMatch[1];
      const args = splitTopLevelArgs(inputMatch[2]);
      const defVal = Number(args[0]?.replace(/^defval\s*=\s*/, '') ?? 14);
      let label = id;
      const lblArg = args.find(a => /^["']/.test(a) || /^title\s*=/.test(a));
      if (lblArg) {
        const m = lblArg.match(/["'](.+)["']/);
        if (m) label = m[1];
      }
      inputs.push({ id, label, defaultValue: Number.isFinite(defVal) ? defVal : 14 });
      continue;
    }

    // varName = expression
    const assignMatch = line.match(/^([a-zA-Z_]\w*)\s*=\s*(.+)$/);
    if (assignMatch && !line.startsWith('plot(')) {
      let expr = mapPineFunctions(assignMatch[2]);
      for (const [k, v] of vars.entries()) {
        expr = expr.replace(new RegExp(`\\b${k}\\b`, 'g'), `(${v})`);
      }
      vars.set(assignMatch[1], expr);
      continue;
    }

    // plot(expr, title="...", color=color.blue, linewidth=2)
    const plotMatch = line.match(/^plot\s*\((.*)\)$/);
    if (plotMatch) {
      const args = splitTopLevelArgs(plotMatch[1]);
      if (!args[0]) {
        return { ok: false, name, shortName: shortName || name.slice(0, 6).toUpperCase(), isOverlay, inputs, plots, error: `Line ${idx + 1}: plot() requires an expression.` };
      }
      let formula = mapPineFunctions(args[0]);
      for (const [k, v] of vars.entries()) {
        formula = formula.replace(new RegExp(`\\b${k}\\b`, 'g'), `(${v})`);
      }

      let label = `Plot ${plots.length + 1}`;
      let color = '#2962FF';
      let lineWidth = 2;

      for (const a of args.slice(1)) {
        const tm = a.match(/^title\s*=\s*["'](.+)["']$/);
        if (tm) label = tm[1];
        const cm = a.match(/^color\s*=\s*(.+)$/);
        if (cm) {
          const cRaw = cm[1].trim();
          color = PINE_COLORS[cRaw] ?? (cRaw.startsWith('#') ? cRaw : color);
        }
        const wm = a.match(/^linewidth\s*=\s*(\d+)$/);
        if (wm) lineWidth = Math.max(1, Math.min(5, Number(wm[1])));
      }

      plots.push({
        id: `plot_${plots.length + 1}`,
        label,
        formula,
        color,
        lineWidth,
        plotType: 'line'
      });
    }
  }

  if (plots.length === 0) {
    return {
      ok: false,
      name,
      shortName: shortName || name.slice(0, 6).toUpperCase(),
      isOverlay,
      inputs,
      plots,
      error: 'Add at least one plot(...) statement (e.g. plot(close)).'
    };
  }

  return {
    ok: true,
    name,
    shortName: shortName || name.replace(/[^A-Za-z0-9]/g, '').slice(0, 6).toUpperCase() || 'PINE',
    isOverlay,
    inputs,
    plots
  };
}
