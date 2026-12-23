import { DemoUser } from '../types/auth';
import { FieldSchema, KpiView, OmdConfig, SlaTimerConfig } from './types';

export type RecordData = Record<string, unknown>;

export interface EvalContext {
  record: RecordData;
  thisRecord?: RecordData;
  user?: DemoUser;
  lookups?: Record<string, RecordData>;
}

type ExprTokenType =
  | 'NUMBER'
  | 'STRING'
  | 'BOOLEAN'
  | 'IDENT'
  | 'OP'
  | 'LPAREN'
  | 'RPAREN'
  | 'EOF';

interface ExprToken {
  type: ExprTokenType;
  value: string;
}

const TWO_CHAR_OPS = new Set(['==', '!=', '>=', '<=', '&&', '||']);
const ONE_CHAR_OPS = new Set(['+', '-', '*', '/', '>', '<', '!']);

function tokenizeExpr(input: string): ExprToken[] {
  const tokens: ExprToken[] = [];
  let i = 0;

  while (i < input.length) {
    const ch = input[i];
    if (ch === ' ' || ch === '\t' || ch === '\n' || ch === '\r') {
      i += 1;
      continue;
    }

    if (ch === '(') {
      tokens.push({ type: 'LPAREN', value: '(' });
      i += 1;
      continue;
    }
    if (ch === ')') {
      tokens.push({ type: 'RPAREN', value: ')' });
      i += 1;
      continue;
    }

    const two = input.slice(i, i + 2);
    if (TWO_CHAR_OPS.has(two)) {
      tokens.push({ type: 'OP', value: two });
      i += 2;
      continue;
    }

    if (ONE_CHAR_OPS.has(ch)) {
      tokens.push({ type: 'OP', value: ch });
      i += 1;
      continue;
    }

    if (ch === "'" || ch === '"') {
      const quote = ch;
      i += 1;
      let str = '';
      while (i < input.length && input[i] !== quote) {
        if (input[i] === '\\' && i + 1 < input.length) {
          i += 1;
        }
        str += input[i];
        i += 1;
      }
      i += 1;
      tokens.push({ type: 'STRING', value: str });
      continue;
    }

    if ((ch >= '0' && ch <= '9') || (ch === '.' && input[i + 1] >= '0' && input[i + 1] <= '9')) {
      let num = '';
      while (i < input.length && ((input[i] >= '0' && input[i] <= '9') || input[i] === '.')) {
        num += input[i];
        i += 1;
      }
      tokens.push({ type: 'NUMBER', value: num });
      continue;
    }

    if ((ch >= 'a' && ch <= 'z') || (ch >= 'A' && ch <= 'Z') || ch === '_') {
      let ident = '';
      while (
        i < input.length &&
        ((input[i] >= 'a' && input[i] <= 'z') ||
          (input[i] >= 'A' && input[i] <= 'Z') ||
          (input[i] >= '0' && input[i] <= '9') ||
          input[i] === '_' ||
          input[i] === '.')
      ) {
        ident += input[i];
        i += 1;
      }
      if (ident === 'true' || ident === 'false') {
        tokens.push({ type: 'BOOLEAN', value: ident });
      } else {
        tokens.push({ type: 'IDENT', value: ident });
      }
      continue;
    }

    throw new Error(`Unsupported token "${ch}" in expression: ${input}`);
  }

  tokens.push({ type: 'EOF', value: '' });
  return tokens;
}

class ExprEvaluator {
  private pos = 0;

  constructor(
    private readonly tokens: ExprToken[],
    private readonly ctx: EvalContext,
  ) {}

  parseOr(): unknown {
    let left = this.parseAnd();
    while (this.peek().type === 'OP' && this.peek().value === '||') {
      this.advance();
      const right = this.parseAnd();
      left = Boolean(left) || Boolean(right);
    }
    return left;
  }

  private parseAnd(): unknown {
    let left = this.parseEquality();
    while (this.peek().type === 'OP' && this.peek().value === '&&') {
      this.advance();
      const right = this.parseEquality();
      left = Boolean(left) && Boolean(right);
    }
    return left;
  }

  private parseEquality(): unknown {
    let left = this.parseComparison();
    while (
      this.peek().type === 'OP' &&
      (this.peek().value === '==' || this.peek().value === '!=')
    ) {
      const op = this.advance().value;
      const right = this.parseComparison();
      left = op === '==' ? left == right : left != right;
    }
    return left;
  }

  private parseComparison(): unknown {
    let left = this.parseAdditive();
    while (
      this.peek().type === 'OP' &&
      (this.peek().value === '>' ||
        this.peek().value === '<' ||
        this.peek().value === '>=' ||
        this.peek().value === '<=')
    ) {
      const op = this.advance().value;
      const right = this.parseAdditive();
      if (left === null || left === undefined || right === null || right === undefined) {
        left = false;
        continue;
      }
      const lNum = Number(left);
      const rNum = Number(right);
      if (Number.isNaN(lNum) || Number.isNaN(rNum)) {
        left = false;
        continue;
      }
      if (op === '>') left = lNum > rNum;
      else if (op === '<') left = lNum < rNum;
      else if (op === '>=') left = lNum >= rNum;
      else left = lNum <= rNum;
    }
    return left;
  }

  private parseAdditive(): unknown {
    let left = this.parseMultiplicative();
    while (
      this.peek().type === 'OP' &&
      (this.peek().value === '+' || this.peek().value === '-')
    ) {
      const op = this.advance().value;
      const right = this.parseMultiplicative();
      if (left === null || right === null) {
        left = null;
        continue;
      }
      const lNum = Number(left);
      const rNum = Number(right);
      if (Number.isNaN(lNum) || Number.isNaN(rNum)) {
        left = null;
        continue;
      }
      left = op === '+' ? lNum + rNum : lNum - rNum;
    }
    return left;
  }

  private parseMultiplicative(): unknown {
    let left = this.parseUnary();
    while (
      this.peek().type === 'OP' &&
      (this.peek().value === '*' || this.peek().value === '/')
    ) {
      const op = this.advance().value;
      const right = this.parseUnary();
      if (left === null || right === null) {
        left = null;
        continue;
      }
      const lNum = Number(left);
      const rNum = Number(right);
      if (Number.isNaN(lNum) || Number.isNaN(rNum)) {
        left = null;
        continue;
      }
      if (op === '/') {
        left = rNum === 0 ? null : lNum / rNum;
      } else {
        left = lNum * rNum;
      }
    }
    return left;
  }

  private parseUnary(): unknown {
    const tok = this.peek();
    if (tok.type === 'OP' && tok.value === '-') {
      this.advance();
      const val = this.parseUnary();
      return val === null || val === undefined ? null : -Number(val);
    }
    if (tok.type === 'OP' && tok.value === '!') {
      this.advance();
      return !this.parseUnary();
    }
    return this.parsePrimary();
  }

  private parsePrimary(): unknown {
    const tok = this.peek();
    if (tok.type === 'NUMBER') {
      this.advance();
      return Number(tok.value);
    }
    if (tok.type === 'STRING') {
      this.advance();
      return tok.value;
    }
    if (tok.type === 'BOOLEAN') {
      this.advance();
      return tok.value === 'true';
    }
    if (tok.type === 'IDENT') {
      this.advance();
      return this.resolveIdentifier(tok.value);
    }
    if (tok.type === 'LPAREN') {
      this.advance();
      const val = this.parseOr();
      if (this.peek().type === 'RPAREN') {
        this.advance();
      }
      return val;
    }
    return null;
  }

  private resolveIdentifier(ident: string): unknown {
    if (ident.startsWith('this.')) {
      const key = ident.slice(5);
      const source = this.ctx.thisRecord ?? this.ctx.record;
      return source[key] ?? null;
    }
    if (ident.startsWith('user.') && this.ctx.user) {
      const key = ident.slice(5) as keyof DemoUser;
      return this.ctx.user[key] ?? null;
    }
    // In a trigger's by_value, target.<col> is the row being changed (e.g. its stock before this receipt).
    if (ident.startsWith('target.')) {
      return this.ctx.lookups?.target?.[ident.slice(7)] ?? null;
    }
    if (ident.startsWith('lookup.') && this.ctx.lookups) {
      const parts = ident.slice(7).split('.');
      const linkField = parts[0];
      const remoteField = parts[1];
      const remoteRec = this.ctx.lookups[linkField];
      if (!remoteRec || !remoteField) return null;
      return remoteRec[remoteField] ?? null;
    }
    return this.ctx.record[ident] ?? null;
  }

  private peek(): ExprToken {
    return this.tokens[this.pos] ?? this.tokens[this.tokens.length - 1];
  }

  private advance(): ExprToken {
    const tok = this.peek();
    if (tok.type !== 'EOF') this.pos += 1;
    return tok;
  }
}

function expandSubSchemaAggregates(expr: string, record: RecordData): string {
  return expr.replace(
    /\b(SUM|AVG|COUNT)\s*\(\s*([a-zA-Z0-9_]+)(?:\.([a-zA-Z0-9_]+))?\s*\)/gi,
    (_full, fnRaw: string, tableName: string, colName?: string) => {
      const rows = record[tableName];
      if (!Array.isArray(rows)) return '0';
      const fn = fnRaw.toUpperCase();
      if (fn === 'COUNT') {
        return String(rows.length);
      }
      if (!colName) return '0';
      const nums = rows
        .map((r) => Number((r as RecordData)?.[colName]))
        .filter((n) => Number.isFinite(n));
      if (nums.length === 0) return '0';
      const sum = nums.reduce((a, b) => a + b, 0);
      return fn === 'SUM' ? String(sum) : String(sum / nums.length);
    },
  );
}

export function evaluateExpression(
  expr: string,
  record: RecordData,
  thisRecord?: RecordData,
  user?: DemoUser,
  lookups?: Record<string, RecordData>,
): unknown {
  const trimmed = expr.trim();
  if (!trimmed) return null;
  try {
    const expanded = expandSubSchemaAggregates(trimmed, thisRecord ?? record);
    const tokens = tokenizeExpr(expanded);
    const evaluator = new ExprEvaluator(tokens, {
      record,
      thisRecord,
      user,
      lookups,
    });
    return evaluator.parseOr();
  } catch {
    return null;
  }
}

export function evaluateNumericFormula(
  formula: string,
  record: RecordData,
  precision = 2,
): number | null {
  const raw = evaluateExpression(formula, record, record);
  if (raw === null || raw === undefined || typeof raw === 'boolean') return null;
  const num = Number(raw);
  if (!Number.isFinite(num)) return null;
  const factor = Math.pow(10, precision);
  return Math.round(num * factor) / factor || 0; // no "-0.00" when a balance nets to zero
}

export function evaluateFilter(
  filterExpr: string | undefined,
  record: RecordData,
  thisRecord?: RecordData,
  user?: DemoUser,
  lookups?: Record<string, RecordData>,
): boolean {
  if (!filterExpr || !filterExpr.trim()) return true;
  return Boolean(evaluateExpression(filterExpr, record, thisRecord, user, lookups));
}

export function evaluateAlertIf(
  alertExpr: string | undefined,
  value: unknown,
  record: RecordData,
): boolean {
  if (!alertExpr || !alertExpr.trim()) return false;
  if (value === null || value === undefined || value === '') return false;
  const trimmed = alertExpr.trim();
  if (/^(==|!=|>=|<=|>|<)/.test(trimmed)) {
    const synthetic = `__val ${trimmed}`;
    return Boolean(evaluateExpression(synthetic, { ...record, __val: value }, record));
  }
  return Boolean(evaluateExpression(trimmed, record, record));
}

export function isComputedDbType(dbType: FieldSchema['db_type']): boolean {
  return (
    dbType === 'computed_float' ||
    dbType === 'computed_int' ||
    dbType === 'computed_currency'
  );
}

export function computeRecordFields(
  schema: FieldSchema[],
  draft: RecordData,
  subSchemas: OmdConfig['sub_schemas'] = [],
): RecordData {
  const next: RecordData = { ...draft };

  // First compute fields inside each sub_schema row
  for (const table of subSchemas) {
    const rows = next[table.name];
    if (Array.isArray(rows)) {
      next[table.name] = rows.map((row) => {
        const updatedRow: RecordData = { ...(row as RecordData) };
        for (const col of table.fields) {
          if (isComputedDbType(col.db_type) && col.formula) {
            const prec = col.db_type === 'computed_int' ? 0 : (col.precision ?? 2);
            updatedRow[col.name] = evaluateNumericFormula(col.formula, updatedRow, prec);
          }
        }
        return updatedRow;
      });
    }
  }

  // Then compute parent schema fields (which may aggregate sub_schema tables!)
  for (const field of schema) {
    if (isComputedDbType(field.db_type) && field.formula) {
      // Not computable (e.g. scrap before output is known, CGST on an inter-state sale): no value.
      if (field.compute_when && !evaluateFilter(field.compute_when, next, next)) {
        next[field.name] = null;
        continue;
      }
      const prec = field.db_type === 'computed_int' ? 0 : (field.precision ?? 2);
      const val = evaluateNumericFormula(field.formula, next, prec);
      next[field.name] = val;
    }
  }
  return next;
}

export function maskValueIfRestricted(
  field: FieldSchema,
  value: unknown,
  role: string,
): { masked: boolean; display: string } {
  if (value === undefined || value === null || value === '') {
    return { masked: false, display: '' };
  }
  const str = String(value);
  if (!field.mask_unless || field.mask_unless.length === 0) {
    return { masked: false, display: str };
  }
  if (field.mask_unless.includes(role)) {
    return { masked: false, display: str };
  }
  if (str.length <= 4) {
    return { masked: true, display: '••••' };
  }
  return { masked: true, display: `${'•'.repeat(Math.min(6, str.length - 4))}${str.slice(-4)}` };
}

export function parseDurationMs(duration: string): number {
  const m = /^\s*(\d+(?:\.\d+)?)\s*(s|m|h|d)\s*$/i.exec(duration);
  if (!m) return 3600_000;
  const n = Number(m[1]);
  const unit = m[2].toLowerCase();
  if (unit === 's') return n * 1000;
  if (unit === 'm') return n * 60_000;
  if (unit === 'h') return n * 3600_000;
  return n * 86400_000;
}

export function evaluateSlaStatus(
  timers: SlaTimerConfig[],
  record: RecordData,
  nowMs = Date.now(),
): {
  timer: SlaTimerConfig;
  active: boolean;
  breached: boolean;
  remainingMs: number;
  elapsedMs: number;
}[] {
  const results: {
    timer: SlaTimerConfig;
    active: boolean;
    breached: boolean;
    remainingMs: number;
    elapsedMs: number;
  }[] = [];

  for (const timer of timers) {
    const started = evaluateFilter(timer.start_when, record, record);
    const stopped = evaluateFilter(timer.stop_when, record, record);
    if (!started || stopped) {
      results.push({
        timer,
        active: false,
        breached: false,
        remainingMs: 0,
        elapsedMs: 0,
      });
      continue;
    }

    const slaMeta = (record._sla_started_at as Record<string, number> | undefined) ?? {};
    const startedAt =
      slaMeta[timer.name] ??
      (typeof record._updated_at_ms === 'number' ? record._updated_at_ms : nowMs);
    const maxMs = parseDurationMs(timer.max_duration);
    const elapsedMs = Math.max(0, nowMs - startedAt);
    const remainingMs = Math.max(0, maxMs - elapsedMs);
    results.push({
      timer,
      active: true,
      breached: elapsedMs > maxMs,
      remainingMs,
      elapsedMs,
    });
  }

  return results;
}

export function evaluateKpi(
  kpi: KpiView,
  records: RecordData[],
): { value: number; formatted: string } {
  const filtered = kpi.filter
    ? records.filter((rec) => evaluateFilter(kpi.filter, rec))
    : records;

  const match = /^\s*(SUM|AVG|COUNT)\s*\(\s*([a-zA-Z0-9_]+)\s*\)\s*$/i.exec(
    kpi.aggregate,
  );
  if (!match) {
    return { value: 0, formatted: '0' };
  }

  const fn = match[1].toUpperCase();
  const fieldName = match[2];

  if (fn === 'COUNT') {
    const count = filtered.filter(
      (r) => r[fieldName] !== undefined && r[fieldName] !== null && r[fieldName] !== '',
    ).length;
    return { value: count, formatted: count.toLocaleString() };
  }

  const numbers = filtered
    .map((r) => Number(r[fieldName]))
    .filter((n) => Number.isFinite(n));

  if (numbers.length === 0) {
    return { value: 0, formatted: '0' };
  }

  const sum = numbers.reduce((acc, n) => acc + n, 0);
  if (fn === 'SUM') {
    const rounded = Math.round(sum * 100) / 100;
    return { value: rounded, formatted: rounded.toLocaleString() };
  }

  const avg = Math.round((sum / numbers.length) * 100) / 100;
  return {
    value: avg,
    formatted: avg.toLocaleString(undefined, { maximumFractionDigits: 2 }),
  };
}
