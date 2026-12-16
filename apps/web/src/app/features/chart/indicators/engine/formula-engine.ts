import { ICandle } from '../../models/chart-models';
import { IndicatorMath } from './indicator-math';

type TokenType =
  | 'NUMBER'
  | 'IDENT'
  | 'OP'
  | 'LPAREN'
  | 'RPAREN'
  | 'LBRACKET'
  | 'RBRACKET'
  | 'COMMA'
  | 'QUESTION'
  | 'COLON'
  | 'EOF';

interface Token {
  type: TokenType;
  value: string;
  pos: number;
}

export type FormulaNode =
  | { kind: 'number'; value: number }
  | { kind: 'ident'; name: string }
  | { kind: 'unary'; op: '-' | '!'; arg: FormulaNode }
  | { kind: 'binary'; op: string; left: FormulaNode; right: FormulaNode }
  | { kind: 'ternary'; cond: FormulaNode; whenTrue: FormulaNode; whenFalse: FormulaNode }
  | { kind: 'index'; target: FormulaNode; offset: FormulaNode }
  | { kind: 'call'; name: string; args: FormulaNode[] };

export interface FormulaValidationResult {
  valid: boolean;
  error?: string;
  ast?: FormulaNode;
}

const MAX_FORMULA_LENGTH = 1000;
const MAX_AST_DEPTH = 24;
const MAX_WINDOW = 500;

const SERIES_BUILTINS = new Set(['open', 'high', 'low', 'close', 'volume', 'hl2', 'hlc3', 'ohlc4']);

const FUNCTION_ARITIES: Record<string, [number, number]> = {
  SMA: [2, 2],
  EMA: [2, 2],
  WMA: [2, 2],
  RSI: [2, 2],
  ROC: [2, 2],
  CHANGE: [1, 2],
  HIGHEST: [2, 2],
  LOWEST: [2, 2],
  SUM: [2, 2],
  STDDEV: [2, 2],
  ATR: [1, 1],
  ABS: [1, 1],
  SQRT: [1, 1],
  LOG: [1, 1],
  ROUND: [1, 1],
  MAX: [2, 2],
  MIN: [2, 2],
  CLAMP: [3, 3],
};

function tokenize(input: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;
  const len = input.length;

  while (i < len) {
    const ch = input[i];
    if (/\s/.test(ch)) {
      i++;
      continue;
    }

    if (/[0-9]/.test(ch) || (ch === '.' && i + 1 < len && /[0-9]/.test(input[i + 1]))) {
      const start = i;
      let dots = 0;
      while (i < len && (/[0-9]/.test(input[i]) || input[i] === '.')) {
        if (input[i] === '.') dots++;
        if (dots > 1) throw new Error(`Invalid number literal at position ${start}`);
        i++;
      }
      tokens.push({ type: 'NUMBER', value: input.slice(start, i), pos: start });
      continue;
    }

    if (/[a-zA-Z_]/.test(ch)) {
      const start = i;
      while (i < len && /[a-zA-Z0-9_]/.test(input[i])) i++;
      tokens.push({ type: 'IDENT', value: input.slice(start, i), pos: start });
      continue;
    }

    const two = input.slice(i, i + 2);
    if (two === '>=' || two === '<=' || two === '==' || two === '!=' || two === '&&' || two === '||') {
      tokens.push({ type: 'OP', value: two, pos: i });
      i += 2;
      continue;
    }

    if ('+-*/%><!'.includes(ch)) {
      tokens.push({ type: 'OP', value: ch, pos: i });
      i++;
      continue;
    }

    const singleMap: Record<string, TokenType> = {
      '(': 'LPAREN',
      ')': 'RPAREN',
      '[': 'LBRACKET',
      ']': 'RBRACKET',
      ',': 'COMMA',
      '?': 'QUESTION',
      ':': 'COLON',
    };
    if (singleMap[ch]) {
      tokens.push({ type: singleMap[ch], value: ch, pos: i });
      i++;
      continue;
    }

    throw new Error(`Unexpected character "${ch}" at position ${i}`);
  }

  tokens.push({ type: 'EOF', value: '', pos: len });
  return tokens;
}

class FormulaParser {
  private pos = 0;
  private depth = 0;

  constructor(private readonly tokens: Token[]) {}

  private peek(): Token {
    return this.tokens[this.pos];
  }

  private consume(): Token {
    return this.tokens[this.pos++];
  }

  private expect(type: TokenType, msg: string): Token {
    const tok = this.peek();
    if (tok.type !== type) throw new Error(`${msg} (at position ${tok.pos})`);
    return this.consume();
  }

  private enter(): void {
    this.depth++;
    if (this.depth > MAX_AST_DEPTH) {
      throw new Error(`Formula exceeds maximum nesting depth of ${MAX_AST_DEPTH}`);
    }
  }

  private exit(): void {
    this.depth--;
  }

  public parse(): FormulaNode {
    const node = this.parseTernary();
    this.expect('EOF', 'Unexpected trailing token');
    return node;
  }

  private parseTernary(): FormulaNode {
    const cond = this.parseOr();
    if (this.peek().type === 'QUESTION') {
      this.consume();
      const whenTrue = this.parseTernary();
      this.expect('COLON', 'Expected ":" in conditional expression');
      const whenFalse = this.parseTernary();
      return { kind: 'ternary', cond, whenTrue, whenFalse };
    }
    return cond;
  }

  private parseOr(): FormulaNode {
    let left = this.parseAnd();
    while (this.peek().type === 'OP' && this.peek().value === '||') {
      const op = this.consume().value;
      left = { kind: 'binary', op, left, right: this.parseAnd() };
    }
    return left;
  }

  private parseAnd(): FormulaNode {
    let left = this.parseEquality();
    while (this.peek().type === 'OP' && this.peek().value === '&&') {
      const op = this.consume().value;
      left = { kind: 'binary', op, left, right: this.parseEquality() };
    }
    return left;
  }

  private parseEquality(): FormulaNode {
    let left = this.parseComparison();
    while (this.peek().type === 'OP' && (this.peek().value === '==' || this.peek().value === '!=')) {
      const op = this.consume().value;
      left = { kind: 'binary', op, left, right: this.parseComparison() };
    }
    return left;
  }

  private parseComparison(): FormulaNode {
    let left = this.parseAdditive();
    while (this.peek().type === 'OP' && ['>', '<', '>=', '<='].includes(this.peek().value)) {
      const op = this.consume().value;
      left = { kind: 'binary', op, left, right: this.parseAdditive() };
    }
    return left;
  }

  private parseAdditive(): FormulaNode {
    let left = this.parseMultiplicative();
    while (this.peek().type === 'OP' && (this.peek().value === '+' || this.peek().value === '-')) {
      const op = this.consume().value;
      left = { kind: 'binary', op, left, right: this.parseMultiplicative() };
    }
    return left;
  }

  private parseMultiplicative(): FormulaNode {
    let left = this.parseUnary();
    while (this.peek().type === 'OP' && ['*', '/', '%'].includes(this.peek().value)) {
      const op = this.consume().value;
      left = { kind: 'binary', op, left, right: this.parseUnary() };
    }
    return left;
  }

  private parseUnary(): FormulaNode {
    if (this.peek().type === 'OP' && (this.peek().value === '-' || this.peek().value === '!')) {
      const op = this.consume().value as '-' | '!';
      this.enter();
      const arg = this.parseUnary();
      this.exit();
      return { kind: 'unary', op, arg };
    }
    return this.parsePostfix();
  }

  private parsePostfix(): FormulaNode {
    let node = this.parsePrimary();
    while (this.peek().type === 'LBRACKET') {
      this.consume();
      const offset = this.parseTernary();
      this.expect('RBRACKET', 'Expected "]"');
      node = { kind: 'index', target: node, offset };
    }
    return node;
  }

  private parsePrimary(): FormulaNode {
    const tok = this.peek();
    if (tok.type === 'NUMBER') {
      this.consume();
      const val = Number(tok.value);
      if (!Number.isFinite(val)) throw new Error(`Invalid number at position ${tok.pos}`);
      return { kind: 'number', value: val };
    }

    if (tok.type === 'IDENT') {
      this.consume();
      if (this.peek().type === 'LPAREN') {
        this.consume();
        this.enter();
        const args: FormulaNode[] = [];
        if (this.peek().type !== 'RPAREN') {
          args.push(this.parseTernary());
          while (this.peek().type === 'COMMA') {
            this.consume();
            args.push(this.parseTernary());
          }
        }
        this.expect('RPAREN', 'Expected ")" after function arguments');
        this.exit();
        return { kind: 'call', name: tok.value.toUpperCase(), args };
      }
      return { kind: 'ident', name: tok.value };
    }

    if (tok.type === 'LPAREN') {
      this.consume();
      this.enter();
      const expr = this.parseTernary();
      this.expect('RPAREN', 'Expected ")"');
      this.exit();
      return expr;
    }

    throw new Error(`Unexpected token "${tok.value || tok.type}" at position ${tok.pos}`);
  }
}

function validateAst(node: FormulaNode, allowedParams: Set<string>): void {
  switch (node.kind) {
    case 'number':
      return;
    case 'ident': {
      const lower = node.name.toLowerCase();
      if (!SERIES_BUILTINS.has(lower) && !allowedParams.has(node.name) && !allowedParams.has(lower)) {
        throw new Error(`Unknown identifier "${node.name}"`);
      }
      return;
    }
    case 'unary':
      validateAst(node.arg, allowedParams);
      return;
    case 'binary':
      validateAst(node.left, allowedParams);
      validateAst(node.right, allowedParams);
      return;
    case 'ternary':
      validateAst(node.cond, allowedParams);
      validateAst(node.whenTrue, allowedParams);
      validateAst(node.whenFalse, allowedParams);
      return;
    case 'index':
      validateAst(node.target, allowedParams);
      validateAst(node.offset, allowedParams);
      return;
    case 'call': {
      const arity = FUNCTION_ARITIES[node.name];
      if (!arity) {
        throw new Error(`Unsupported function "${node.name}"`);
      }
      if (node.args.length < arity[0] || node.args.length > arity[1]) {
        throw new Error(`Function "${node.name}" expects ${arity[0]}..${arity[1]} argument(s), got ${node.args.length}`);
      }
      node.args.forEach(a => validateAst(a, allowedParams));
      return;
    }
  }
}

export class SafeFormulaEngine {
  public static validate(formula: string, paramIds: string[] = []): FormulaValidationResult {
    const trimmed = (formula || '').trim();
    if (!trimmed) {
      return { valid: false, error: 'Formula cannot be empty.' };
    }
    if (trimmed.length > MAX_FORMULA_LENGTH) {
      return { valid: false, error: `Formula exceeds ${MAX_FORMULA_LENGTH} characters.` };
    }
    try {
      const tokens = tokenize(trimmed);
      const ast = new FormulaParser(tokens).parse();
      validateAst(ast, new Set(paramIds));
      return { valid: true, ast };
    } catch (err: any) {
      return { valid: false, error: err?.message || 'Invalid formula syntax.' };
    }
  }

  public static evaluate(
    formula: string,
    candles: ICandle[],
    params: Record<string, number> = {}
  ): { values: (number | null)[]; error?: string } {
    if (!candles || candles.length === 0) {
      return { values: [] };
    }
    const validation = this.validate(formula, Object.keys(params));
    if (!validation.valid || !validation.ast) {
      return { values: new Array(candles.length).fill(null), error: validation.error };
    }

    try {
      const raw = this.evalNode(validation.ast, candles, params);
      const sanitized = raw.map(v => (v !== null && Number.isFinite(v) ? v : null));
      return { values: sanitized };
    } catch (err: any) {
      return { values: new Array(candles.length).fill(null), error: err?.message || 'Formula evaluation error.' };
    }
  }

  private static evalNode(
    node: FormulaNode,
    candles: ICandle[],
    params: Record<string, number>
  ): (number | null)[] {
    const n = candles.length;

    switch (node.kind) {
      case 'number':
        return new Array(n).fill(node.value);

      case 'ident': {
        const lower = node.name.toLowerCase();
        if (SERIES_BUILTINS.has(lower)) {
          return IndicatorMath.getSource(candles, lower as any);
        }
        const val = params[node.name] ?? params[lower];
        if (typeof val !== 'number' || !Number.isFinite(val)) {
          throw new Error(`Parameter "${node.name}" must be a finite number.`);
        }
        return new Array(n).fill(val);
      }

      case 'unary': {
        const arg = this.evalNode(node.arg, candles, params);
        return arg.map(v => {
          if (v === null) return null;
          return node.op === '-' ? -v : v === 0 ? 1 : 0;
        });
      }

      case 'binary': {
        const left = this.evalNode(node.left, candles, params);
        const right = this.evalNode(node.right, candles, params);
        return left.map((a, i) => {
          const b = right[i];
          if (a === null || b === null) return null;
          switch (node.op) {
            case '+': return a + b;
            case '-': return a - b;
            case '*': return a * b;
            case '/': return b === 0 ? null : a / b;
            case '%': return b === 0 ? null : a % b;
            case '>': return a > b ? 1 : 0;
            case '<': return a < b ? 1 : 0;
            case '>=': return a >= b ? 1 : 0;
            case '<=': return a <= b ? 1 : 0;
            case '==': return a === b ? 1 : 0;
            case '!=': return a !== b ? 1 : 0;
            case '&&': return a !== 0 && b !== 0 ? 1 : 0;
            case '||': return a !== 0 || b !== 0 ? 1 : 0;
            default: return null;
          }
        });
      }

      case 'ternary': {
        const cond = this.evalNode(node.cond, candles, params);
        const wt = this.evalNode(node.whenTrue, candles, params);
        const wf = this.evalNode(node.whenFalse, candles, params);
        return cond.map((c, i) => (c === null ? null : c !== 0 ? wt[i] : wf[i]));
      }

      case 'index': {
        const target = this.evalNode(node.target, candles, params);
        const offSeries = this.evalNode(node.offset, candles, params);
        const rawOff = offSeries[n - 1] ?? 0;
        const offset = Math.floor(rawOff);
        if (offset < 0 || offset > MAX_WINDOW) {
          throw new Error(`Series index [${offset}] out of range (0..${MAX_WINDOW}).`);
        }
        return target.map((_, i) => (i >= offset ? target[i - offset] : null));
      }

      case 'call':
        return this.evalCall(node.name, node.args, candles, params);
    }
  }

  private static extractScalar(series: (number | null)[], label: string): number {
    const val = series[series.length - 1];
    if (val === null || !Number.isFinite(val)) {
      throw new Error(`Expected finite scalar for ${label}.`);
    }
    return val;
  }

  private static evalRolling(
    series: (number | null)[],
    len: number,
    fn: (window: number[]) => number
  ): (number | null)[] {
    const out: (number | null)[] = new Array(series.length).fill(null);
    for (let i = len - 1; i < series.length; i++) {
      const win: number[] = [];
      let valid = true;
      for (let j = 0; j < len; j++) {
        const v = series[i - j];
        if (v === null) {
          valid = false;
          break;
        }
        win.push(v);
      }
      if (valid) out[i] = fn(win);
    }
    return out;
  }

  private static evalCall(
    name: string,
    args: FormulaNode[],
    candles: ICandle[],
    params: Record<string, number>
  ): (number | null)[] {
    const n = candles.length;

    if (name === 'ATR') {
      const len = Math.max(1, Math.min(MAX_WINDOW, Math.floor(this.extractScalar(this.evalNode(args[0], candles, params), 'ATR length'))));
      return IndicatorMath.calculateATR(candles, len);
    }

    const s0 = this.evalNode(args[0], candles, params);

    if (name === 'ABS') return s0.map(v => (v === null ? null : Math.abs(v)));
    if (name === 'SQRT') return s0.map(v => (v === null || v < 0 ? null : Math.sqrt(v)));
    if (name === 'LOG') return s0.map(v => (v === null || v <= 0 ? null : Math.log(v)));
    if (name === 'ROUND') return s0.map(v => (v === null ? null : Math.round(v)));

    if (name === 'CHANGE') {
      const len = args[1]
        ? Math.max(1, Math.min(MAX_WINDOW, Math.floor(this.extractScalar(this.evalNode(args[1], candles, params), 'CHANGE length'))))
        : 1;
      return s0.map((v, i) => (i >= len && v !== null && s0[i - len] !== null ? v - s0[i - len]! : null));
    }

    const s1 = this.evalNode(args[1], candles, params);
    if (name === 'MAX') return s0.map((a, i) => (a === null || s1[i] === null ? null : Math.max(a, s1[i]!)));
    if (name === 'MIN') return s0.map((a, i) => (a === null || s1[i] === null ? null : Math.min(a, s1[i]!)));

    if (name === 'CLAMP') {
      const s2 = this.evalNode(args[2], candles, params);
      return s0.map((a, i) => (a === null || s1[i] === null || s2[i] === null ? null : Math.max(s1[i]!, Math.min(s2[i]!, a))));
    }

    const len = Math.max(1, Math.min(MAX_WINDOW, Math.floor(this.extractScalar(s1, `${name} length`))));

    if (name === 'SMA') {
      return this.evalRolling(s0, len, w => w.reduce((acc, v) => acc + v, 0) / w.length);
    }
    if (name === 'SUM') {
      return this.evalRolling(s0, len, w => w.reduce((acc, v) => acc + v, 0));
    }
    if (name === 'HIGHEST') {
      return this.evalRolling(s0, len, w => Math.max(...w));
    }
    if (name === 'LOWEST') {
      return this.evalRolling(s0, len, w => Math.min(...w));
    }
    if (name === 'STDDEV') {
      return this.evalRolling(s0, len, w => {
        const mean = w.reduce((acc, v) => acc + v, 0) / w.length;
        return Math.sqrt(w.reduce((acc, v) => acc + (v - mean) ** 2, 0) / w.length);
      });
    }
    if (name === 'WMA') {
      const dense = s0.map(v => v ?? 0);
      const out = IndicatorMath.calculateWMA(dense, len);
      return out.map((v, i) => (s0[i] === null ? null : v));
    }
    if (name === 'EMA') {
      const firstValid = s0.findIndex(v => v !== null);
      if (firstValid === -1 || n - firstValid < len) return new Array(n).fill(null);
      const slice = s0.slice(firstValid).map(v => v ?? 0);
      const ema = IndicatorMath.calculateEMA(slice, len);
      const out: (number | null)[] = new Array(n).fill(null);
      for (let i = 0; i < ema.length; i++) out[firstValid + i] = ema[i];
      return out;
    }
    if (name === 'RSI') {
      const firstValid = s0.findIndex(v => v !== null);
      if (firstValid === -1 || n - firstValid <= len) return new Array(n).fill(null);
      const slice = s0.slice(firstValid).map(v => v ?? 0);
      const rsi = IndicatorMath.calculateRSI(slice, len);
      const out: (number | null)[] = new Array(n).fill(null);
      for (let i = 0; i < rsi.length; i++) out[firstValid + i] = rsi[i];
      return out;
    }
    if (name === 'ROC') {
      return s0.map((v, i) => (i >= len && v !== null && s0[i - len] !== null && s0[i - len] !== 0 ? ((v - s0[i - len]!) / s0[i - len]!) * 100 : null));
    }

    throw new Error(`Unsupported function "${name}"`);
  }
}
