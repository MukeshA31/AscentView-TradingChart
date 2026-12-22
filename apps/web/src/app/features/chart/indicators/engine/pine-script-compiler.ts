import { ICustomIndicatorInput, ICustomIndicatorPlot } from '../models/indicator-models';

export interface PineCompileResult {
  ok: boolean;
  name: string;
  shortName: string;
  isOverlay: boolean;
  inputs: ICustomIndicatorInput[];
  plots: ICustomIndicatorPlot[];
  engineType?: 'formula' | 'luxalgo-smc';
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
  'color.gray': '#878b94',
};

const PINE_BUILTIN_STRINGS: Record<string, string> = {
  'size.tiny': 'tiny',
  'size.small': 'small',
  'size.normal': 'normal',
  'size.large': 'large',
  'size.huge': 'huge',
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
  let bracketDepth = 0;
  let inStr: string | null = null;
  let cur = '';
  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i];
    if ((ch === '"' || ch === "'") && raw[i - 1] !== '\\') {
      inStr = inStr === ch ? null : inStr ? inStr : ch;
    } else if (!inStr) {
      if (ch === '(') depth++;
      else if (ch === ')') depth = Math.max(0, depth - 1);
      else if (ch === '[') bracketDepth++;
      else if (ch === ']') bracketDepth = Math.max(0, bracketDepth - 1);
      else if (ch === ',' && depth === 0 && bracketDepth === 0) {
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

function unquote(val: string): string | null {
  const t = val.trim();
  const m = t.match(/^(['"])(.*)\1$/s);
  return m ? m[2] : null;
}

function extractColorHex(raw: string, consts: Map<string, any>): string | null {
  const t = raw.trim();
  if (PINE_COLORS[t]) return PINE_COLORS[t];
  if (/^#[0-9a-fA-F]{6}([0-9a-fA-F]{2})?$/.test(t)) return t.slice(0, 7);
  const cNew = t.match(/^color\.new\s*\(\s*([^,]+),/);
  if (cNew) {
    return extractColorHex(cNew[1], consts);
  }
  const cVal = consts.get(t);
  if (typeof cVal === 'string' && cVal.startsWith('#')) return cVal.slice(0, 7);
  return null;
}

function resolveConstant(raw: string, consts: Map<string, any>): any {
  const t = raw.trim();
  if (t === 'true') return true;
  if (t === 'false') return false;
  if (PINE_BUILTIN_STRINGS[t]) return PINE_BUILTIN_STRINGS[t];
  const uq = unquote(t);
  if (uq !== null) return uq;
  const col = extractColorHex(t, consts);
  if (col) return col;
  if (/^[+-]?\d+(\.\d+)?$/.test(t)) return Number(t);
  if (consts.has(t)) return consts.get(t);
  return t;
}

function stripInlineComment(line: string): string {
  let inStr: string | null = null;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if ((ch === '"' || ch === "'") && line[i - 1] !== '\\') {
      inStr = inStr === ch ? null : inStr ? inStr : ch;
    } else if (!inStr && ch === '/' && line[i + 1] === '/') {
      return line.slice(0, i);
    }
  }
  return line;
}

function isLuxAlgoSmcScript(source: string): boolean {
  const hasTitle = /Smart Money Concepts/i.test(source);
  const hasCore =
    /\bgetCurrentStructure\s*\(/.test(source) &&
    /\bdisplayStructure\s*\(/.test(source) &&
    (/\bstoreOrdeBlock\s*\(/.test(source) || /\bdrawFairValueGaps\s*\(/.test(source) || /\borderBlock\b/.test(source));
  return hasTitle && hasCore;
}

export function compilePineScript(source: string, fallbackName = 'My script'): PineCompileResult {
  const lines = source.split(/\r?\n/);
  let name = fallbackName;
  let shortName = '';
  let isOverlay = true;
  const inputs: ICustomIndicatorInput[] = [];
  const plots: ICustomIndicatorPlot[] = [];
  const vars = new Map<string, string>();
  const consts = new Map<string, any>();
  const luxAlgoSmc = isLuxAlgoSmcScript(source);

  for (let idx = 0; idx < lines.length; idx++) {
    const line = stripInlineComment(lines[idx]).trim();
    if (!line) continue;

    // Skip indented lines inside functions/UDTs/if blocks when scanning top-level indicator/inputs
    const isIndented = /^\s+/.test(lines[idx]) && !/^indicator\s*\(/.test(line);

    // indicator("Title", "ShortTitle", overlay=true) OR indicator("Title", shorttitle="...", overlay=true)
    const indMatch = line.match(/^indicator\s*\((.*)\)$/);
    if (indMatch) {
      const args = splitTopLevelArgs(indMatch[1]);
      if (args[0]) {
        const s = unquote(args[0]);
        if (s !== null) name = s;
      }
      if (args[1] && !args[1].includes('=')) {
        const stPos = unquote(args[1]);
        if (stPos !== null) shortName = stPos;
      }
      for (const a of args.slice(1)) {
        const ov = a.match(/^overlay\s*=\s*(true|false)$/);
        if (ov) isOverlay = ov[1] === 'true';
        const st = a.match(/^shorttitle\s*=\s*(['"])(.*)\1$/);
        if (st) shortName = st[2];
      }
      continue;
    }

    if (isIndented) continue;

    // varName = input(.bool|.int|.float|.string|.color|.timeframe)?(...)
    const inputMatch = line.match(/^([a-zA-Z_]\w*)\s*=\s*input(?:\.(bool|int|float|string|color|timeframe|source))?\s*\((.*)\)$/);
    if (inputMatch) {
      const id = inputMatch[1];
      const explicitKind = inputMatch[2];
      const args = splitTopLevelArgs(inputMatch[3]);

      const positional: string[] = [];
      const named: Record<string, string> = {};
      for (const a of args) {
        const eqIdx = a.indexOf('=');
        if (eqIdx > 0 && /^[a-zA-Z_]\w*$/.test(a.slice(0, eqIdx).trim())) {
          named[a.slice(0, eqIdx).trim()] = a.slice(eqIdx + 1).trim();
        } else {
          positional.push(a.trim());
        }
      }

      const rawDef = named['defval'] ?? positional[0] ?? '';
      const defResolved = resolveConstant(rawDef, consts);
      const rawTitle = named['title'] ?? positional[1] ?? '';
      const titleResolved = rawTitle ? String(resolveConstant(rawTitle, consts)) : '';
      const humanizedId = id
        .replace(/Input$/, '')
        .replace(/([a-z])([A-Z])/g, '$1 $2')
        .replace(/^./, ch => ch.toUpperCase());
      const label = titleResolved && titleResolved.trim() ? titleResolved.trim() : humanizedId;

      const group = named['group'] ? String(resolveConstant(named['group'], consts)) : undefined;
      const tooltip = named['tooltip'] ? String(resolveConstant(named['tooltip'], consts)) : undefined;
      const min = named['minval'] !== undefined ? Number(resolveConstant(named['minval'], consts)) : undefined;
      const max = named['maxval'] !== undefined ? Number(resolveConstant(named['maxval'], consts)) : undefined;
      const step = named['step'] !== undefined ? Number(resolveConstant(named['step'], consts)) : undefined;

      let options: { label: string; value: any }[] | undefined;
      if (named['options']) {
        const optBody = named['options'].trim().replace(/^\[/, '').replace(/\]$/, '');
        const items = splitTopLevelArgs(optBody).map((o) => {
          const val = resolveConstant(o, consts);
          return { label: String(val), value: val };
        });
        if (items.length > 0) options = items;
      }

      let type: ICustomIndicatorInput['type'] = 'number';
      if (explicitKind === 'bool' || typeof defResolved === 'boolean') {
        type = 'bool';
      } else if (explicitKind === 'color' || (typeof defResolved === 'string' && defResolved.startsWith('#'))) {
        type = 'color';
      } else if (options && options.length > 0) {
        type = 'select';
      } else if (explicitKind === 'string' || explicitKind === 'timeframe' || typeof defResolved === 'string') {
        type = 'string';
      } else if (explicitKind === 'int' || explicitKind === 'float' || typeof defResolved === 'number') {
        type = 'number';
      }

      inputs.push({
        id,
        label,
        type,
        defaultValue: type === 'number' ? (Number.isFinite(Number(defResolved)) ? Number(defResolved) : 14) : defResolved,
        options,
        min: Number.isFinite(min) ? min : undefined,
        max: Number.isFinite(max) ? max : undefined,
        step: Number.isFinite(step) ? step : undefined,
        group,
        tooltip,
      });
      continue;
    }

    // Track top-level constants (strings, hex colors, numbers, booleans, size.*)
    const constAssign = line.match(/^([A-Za-z_]\w*)\s*=\s*(.+)$/);
    if (constAssign && !line.startsWith('plot(') && !line.startsWith('plotcandle(')) {
      const varName = constAssign[1];
      const rhs = constAssign[2].trim();
      const val = resolveConstant(rhs, consts);
      if (typeof val === 'string' || typeof val === 'number' || typeof val === 'boolean') {
        consts.set(varName, val);
      }

      if (!luxAlgoSmc) {
        let expr = mapPineFunctions(rhs);
        for (const [k, v] of vars.entries()) {
          expr = expr.replace(new RegExp(`\\b${k}\\b`, 'g'), `(${v})`);
        }
        vars.set(varName, expr);
      }
      continue;
    }

    // plot(expr, title="...", color=color.blue, linewidth=2)
    const plotMatch = line.match(/^plot\s*\((.*)\)$/);
    if (plotMatch && !luxAlgoSmc) {
      const args = splitTopLevelArgs(plotMatch[1]);
      if (!args[0]) {
        return {
          ok: false,
          name,
          shortName: shortName || name.slice(0, 6).toUpperCase(),
          isOverlay,
          inputs,
          plots,
          error: `Line ${idx + 1}: plot() requires an expression.`,
        };
      }
      let formula = mapPineFunctions(args[0]);
      for (const [k, v] of vars.entries()) {
        formula = formula.replace(new RegExp(`\\b${k}\\b`, 'g'), `(${v})`);
      }

      let label = `Plot ${plots.length + 1}`;
      let color = '#2962FF';
      let lineWidth = 2;

      for (const a of args.slice(1)) {
        const tm = a.match(/^title\s*=\s*(['"])(.*)\1$/);
        if (tm) label = tm[2];
        const cm = a.match(/^color\s*=\s*(.+)$/);
        if (cm) {
          const hex = extractColorHex(cm[1], consts);
          if (hex) color = hex;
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
        plotType: 'line',
      });
    }
  }

  // Native LuxAlgo Smart Money Concepts runtime
  if (luxAlgoSmc) {
    return {
      ok: true,
      name,
      shortName: shortName || 'LuxSMC',
      isOverlay: true,
      engineType: 'luxalgo-smc',
      inputs,
      plots: [
        { id: 'internal_structure', label: 'Internal BOS / CHoCH', formula: 'close', color: '#089981', lineWidth: 1, plotType: 'line' },
        { id: 'swing_structure', label: 'Swing BOS / CHoCH', formula: 'close', color: '#F23645', lineWidth: 1, plotType: 'line' },
        { id: 'order_blocks', label: 'Order Blocks', formula: 'close', color: '#3179f5', lineWidth: 1, plotType: 'line' },
        { id: 'fvg', label: 'Fair Value Gaps', formula: 'close', color: '#00ff68', lineWidth: 1, plotType: 'line' },
      ],
    };
  }

  if (plots.length === 0) {
    return {
      ok: false,
      name,
      shortName: shortName || name.slice(0, 6).toUpperCase(),
      isOverlay,
      inputs,
      plots,
      error: 'Add at least one plot(...) statement (e.g. plot(close)).',
    };
  }

  return {
    ok: true,
    name,
    shortName: shortName || name.replace(/[^A-Za-z0-9]/g, '').slice(0, 6).toUpperCase() || 'PINE',
    isOverlay,
    engineType: 'formula',
    inputs,
    plots,
  };
}
