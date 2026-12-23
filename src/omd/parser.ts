import {
  AccessConfig,
  AutomationItem,
  AutomationRule,
  AutomationTrigger,
  ConstraintRule,
  CorrelationLink,
  DatabaseConfig,
  DbFieldType,
  FieldSchema,
  GovernanceConfig,
  KpiView,
  MetaConfig,
  OmdConfig,
  OmdPrimitive,
  ParseError,
  ParseResult,
  SlaTimerConfig,
  SubPagesConfig,
  SubSchemaTable,
  TenancyConfig,
  UiInputType,
  ViewsConfig,
  WorkflowConfig,
  WorkflowTransition,
} from './types';

type TokenType =
  | 'AT_IDENT'
  | 'IDENT'
  | 'STRING'
  | 'NUMBER'
  | 'BOOLEAN'
  | 'LBRACE'
  | 'RBRACE'
  | 'LBRACKET'
  | 'RBRACKET'
  | 'COLON'
  | 'COMMA'
  | 'EOF';

interface Token {
  type: TokenType;
  value: string;
  line: number;
  column: number;
}

const VALID_DB_TYPES = new Set<DbFieldType>([
  'string',
  'text',
  'integer',
  'float',
  'currency',
  'enum',
  'boolean',
  'date',
  'datetime',
  'foreign_key',
  'computed_float',
  'computed_int',
  'computed_currency',
]);

const VALID_UI_INPUTS = new Set<UiInputType>([
  'text_box',
  'textarea',
  'readonly_badge',
  'number_box',
  'currency_box',
  'dropdown',
  'searchable_dropdown',
  'segmented_buttons',
  'date_picker',
  'datetime_picker',
  'live_formula_pill',
  'toggle',
]);

class Tokenizer {
  private pos = 0;
  private line = 1;
  private col = 1;
  private readonly errors: ParseError[] = [];

  constructor(private readonly input: string) {}

  tokenize(): { tokens: Token[]; errors: ParseError[] } {
    const tokens: Token[] = [];

    while (this.pos < this.input.length) {
      const ch = this.input[this.pos];

      if (ch === ' ' || ch === '\t' || ch === '\r') {
        this.advance();
        continue;
      }

      if (ch === '\n') {
        this.advance();
        this.line += 1;
        this.col = 1;
        continue;
      }

      if (ch === '#' || (ch === '/' && this.input[this.pos + 1] === '/')) {
        while (this.pos < this.input.length && this.input[this.pos] !== '\n') {
          this.advance();
        }
        continue;
      }

      const startLine = this.line;
      const startCol = this.col;

      if (ch === '{') {
        tokens.push({ type: 'LBRACE', value: '{', line: startLine, column: startCol });
        this.advance();
        continue;
      }
      if (ch === '}') {
        tokens.push({ type: 'RBRACE', value: '}', line: startLine, column: startCol });
        this.advance();
        continue;
      }
      if (ch === '[') {
        tokens.push({ type: 'LBRACKET', value: '[', line: startLine, column: startCol });
        this.advance();
        continue;
      }
      if (ch === ']') {
        tokens.push({ type: 'RBRACKET', value: ']', line: startLine, column: startCol });
        this.advance();
        continue;
      }
      if (ch === ':') {
        tokens.push({ type: 'COLON', value: ':', line: startLine, column: startCol });
        this.advance();
        continue;
      }
      if (ch === ',') {
        tokens.push({ type: 'COMMA', value: ',', line: startLine, column: startCol });
        this.advance();
        continue;
      }

      if (ch === '"' || ch === "'") {
        tokens.push(this.readString(ch, startLine, startCol));
        continue;
      }

      if (ch === '@') {
        this.advance();
        const ident = this.readIdentifier();
        if (!ident) {
          this.errors.push({
            message: 'Expected block name after "@"',
            line: startLine,
            column: startCol,
          });
          continue;
        }
        tokens.push({
          type: 'AT_IDENT',
          value: ident,
          line: startLine,
          column: startCol,
        });
        continue;
      }

      if (
        this.isDigit(ch) ||
        (ch === '-' && this.isDigit(this.input[this.pos + 1] ?? ''))
      ) {
        tokens.push(this.readNumber(startLine, startCol));
        continue;
      }

      if (this.isIdentStart(ch)) {
        const ident = this.readIdentifier();
        if (ident === 'true' || ident === 'false') {
          tokens.push({
            type: 'BOOLEAN',
            value: ident,
            line: startLine,
            column: startCol,
          });
        } else {
          tokens.push({
            type: 'IDENT',
            value: ident,
            line: startLine,
            column: startCol,
          });
        }
        continue;
      }

      this.errors.push({
        message: `Unexpected character "${ch}"`,
        line: startLine,
        column: startCol,
      });
      this.advance();
    }

    tokens.push({ type: 'EOF', value: '', line: this.line, column: this.col });
    return { tokens, errors: this.errors };
  }

  private advance(): string {
    const ch = this.input[this.pos] ?? '';
    this.pos += 1;
    this.col += 1;
    return ch;
  }

  private readString(quote: string, startLine: number, startCol: number): Token {
    this.advance();
    let result = '';
    let closed = false;

    while (this.pos < this.input.length) {
      const ch = this.input[this.pos];
      if (ch === '\\') {
        this.advance();
        const escaped = this.input[this.pos];
        if (escaped === 'n') result += '\n';
        else if (escaped === 't') result += '\t';
        else if (escaped !== undefined) result += escaped;
        this.advance();
        continue;
      }
      if (ch === quote) {
        this.advance();
        closed = true;
        break;
      }
      if (ch === '\n') {
        break;
      }
      result += ch;
      this.advance();
    }

    if (!closed) {
      this.errors.push({
        message: 'Unterminated string literal',
        line: startLine,
        column: startCol,
      });
    }

    return { type: 'STRING', value: result, line: startLine, column: startCol };
  }

  private readNumber(startLine: number, startCol: number): Token {
    let raw = '';
    if (this.input[this.pos] === '-') {
      raw += this.advance();
    }
    let hasDot = false;
    while (this.pos < this.input.length) {
      const ch = this.input[this.pos];
      if (this.isDigit(ch)) {
        raw += this.advance();
      } else if (ch === '.' && !hasDot && this.isDigit(this.input[this.pos + 1] ?? '')) {
        hasDot = true;
        raw += this.advance();
      } else {
        break;
      }
    }
    return { type: 'NUMBER', value: raw, line: startLine, column: startCol };
  }

  private readIdentifier(): string {
    let raw = '';
    while (this.pos < this.input.length && this.isIdentPart(this.input[this.pos])) {
      raw += this.advance();
    }
    return raw;
  }

  private isDigit(ch: string): boolean {
    return ch >= '0' && ch <= '9';
  }

  private isIdentStart(ch: string): boolean {
    return (ch >= 'a' && ch <= 'z') || (ch >= 'A' && ch <= 'Z') || ch === '_';
  }

  private isIdentPart(ch: string): boolean {
    return this.isIdentStart(ch) || this.isDigit(ch) || ch === '-';
  }
}

class OmdParser {
  private index = 0;
  private readonly errors: ParseError[] = [];

  constructor(private readonly tokens: Token[]) {}

  parse(): ParseResult {
    let meta: MetaConfig | undefined;
    let sub_pages: SubPagesConfig | undefined;
    let tenancy: TenancyConfig | undefined;
    let database: DatabaseConfig | null = null;
    let access: AccessConfig = {
      roles: ['owner'],
      screen_view: ['owner'],
      can_create: ['owner'],
      can_edit: ['owner'],
      can_delete: [],
    };
    const schema: FieldSchema[] = [];
    const sub_schemas: SubSchemaTable[] = [];
    const correlations: CorrelationLink[] = [];
    const constraints: ConstraintRule[] = [];
    let workflow: WorkflowConfig | undefined;
    let governance: GovernanceConfig | undefined;
    const sla_timers: SlaTimerConfig[] = [];
    const automations: AutomationItem[] = [];
    const views: KpiView[] = [];
    let views_meta: ViewsConfig | undefined;

    while (!this.isAtEnd()) {
      const tok = this.peek();
      if (tok.type !== 'AT_IDENT') {
        this.error(tok, `Expected top-level @block declaration, found "${tok.value}"`);
        this.synchronizeToNextAtBlock();
        continue;
      }

      const blockName = tok.value;
      this.advance();

      if (!this.expect('LBRACE', `Expected "{" after @${blockName}`)) {
        this.synchronizeToNextAtBlock();
        continue;
      }

      switch (blockName) {
        case 'meta': {
          const props = this.parsePropertyBlock();
          meta = this.buildMetaConfig(props);
          break;
        }
        case 'sub_pages': {
          const props = this.parsePropertyBlock();
          sub_pages = this.buildSubPagesConfig(props);
          break;
        }
        case 'tenancy': {
          const props = this.parsePropertyBlock();
          tenancy = this.buildTenancyConfig(props, tok);
          break;
        }
        case 'database': {
          const props = this.parsePropertyBlock();
          database = this.buildDatabaseConfig(props, tok);
          break;
        }
        case 'access': {
          const props = this.parsePropertyBlock();
          access = this.buildAccessConfig(props);
          break;
        }
        case 'schema': {
          this.parseSchemaBlock(schema);
          break;
        }
        case 'sub_schema': {
          this.parseSubSchemaBlock(sub_schemas);
          break;
        }
        case 'correlations': {
          this.parseCorrelationsBlock(correlations);
          break;
        }
        case 'constraints': {
          this.parseConstraintsBlock(constraints);
          break;
        }
        case 'workflow': {
          workflow = this.parseWorkflowBlock(tok);
          break;
        }
        case 'governance': {
          const props = this.parsePropertyBlock();
          governance = this.buildGovernanceConfig(props);
          break;
        }
        case 'sla_timers': {
          this.parseSlaTimersBlock(sla_timers);
          break;
        }
        case 'automation': {
          this.parseAutomationBlock(automations);
          break;
        }
        case 'views': {
          views_meta = this.parseViewsBlock(views);
          break;
        }
        default: {
          this.error(tok, `Unknown @${blockName} block`);
          this.skipBracedBlock();
          break;
        }
      }
    }

    if (!database) {
      this.errors.push({
        message: 'Missing required @database { ... } block',
        line: 1,
        column: 1,
      });
    }

    if (schema.length === 0) {
      this.errors.push({
        message: 'At least one field must be defined inside @schema { ... }',
        line: 1,
        column: 1,
      });
    }

    if (this.errors.length > 0 || !database) {
      return { ok: false, errors: this.errors };
    }

    const config: OmdConfig = {
      meta,
      sub_pages,
      tenancy,
      database,
      access,
      schema,
      sub_schemas,
      correlations,
      constraints,
      workflow,
      governance,
      sla_timers,
      automations,
      views,
      views_meta,
    };

    return { ok: true, config };
  }

  private parsePropertyBlock(): Record<string, { value: OmdPrimitive; token: Token }> {
    const props: Record<string, { value: OmdPrimitive; token: Token }> = {};

    while (!this.isAtEnd() && this.peek().type !== 'RBRACE') {
      const keyTok = this.peek();
      if (keyTok.type !== 'IDENT') {
        this.error(keyTok, `Expected property name, found "${keyTok.value}"`);
        this.advance();
        continue;
      }
      this.advance();

      if (!this.expect('COLON', `Expected ":" after property "${keyTok.value}"`)) {
        continue;
      }

      const value = this.parseValue();
      if (value !== undefined) {
        props[keyTok.value] = { value, token: keyTok };
      }
    }

    this.expect('RBRACE', 'Expected "}" to close block');
    return props;
  }

  private parseSchemaBlock(out: FieldSchema[]): void {
    while (!this.isAtEnd() && this.peek().type !== 'RBRACE') {
      const kw = this.peek();
      if (kw.type !== 'IDENT' || kw.value !== 'field') {
        this.error(kw, `Expected 'field "<name>"' inside @schema, found "${kw.value}"`);
        this.advance();
        continue;
      }
      this.advance();

      const nameTok = this.peek();
      if (nameTok.type !== 'STRING') {
        this.error(nameTok, 'Expected quoted field name after "field"');
        continue;
      }
      this.advance();

      if (!this.expect('LBRACE', `Expected "{" after field "${nameTok.value}"`)) {
        continue;
      }

      const props = this.parsePropertyBlock();
      const field = this.buildFieldSchema(nameTok.value, props, nameTok);
      if (field) {
        out.push(field);
      }
    }

    this.expect('RBRACE', 'Expected "}" to close @schema block');
  }

  private parseSubSchemaBlock(out: SubSchemaTable[]): void {
    while (!this.isAtEnd() && this.peek().type !== 'RBRACE') {
      const kw = this.peek();
      if (kw.type !== 'IDENT' || kw.value !== 'table') {
        this.error(kw, `Expected 'table "<name>"' inside @sub_schema, found "${kw.value}"`);
        this.advance();
        continue;
      }
      this.advance();

      const nameTok = this.peek();
      if (nameTok.type !== 'STRING') {
        this.error(nameTok, 'Expected quoted table name after "table"');
        continue;
      }
      this.advance();

      if (!this.expect('LBRACE', `Expected "{" after table "${nameTok.value}"`)) {
        continue;
      }

      let label = nameTok.value;
      const fields: FieldSchema[] = [];

      while (!this.isAtEnd() && this.peek().type !== 'RBRACE') {
        const inner = this.peek();
        if (inner.type === 'IDENT' && inner.value === 'field') {
          this.advance();
          const colTok = this.peek();
          if (colTok.type !== 'STRING') {
            this.error(colTok, 'Expected quoted field name inside sub_schema table');
            continue;
          }
          this.advance();
          if (!this.expect('LBRACE', `Expected "{" after field "${colTok.value}"`)) {
            continue;
          }
          const fProps = this.parsePropertyBlock();
          const field = this.buildFieldSchema(colTok.value, fProps, colTok);
          if (field) fields.push(field);
        } else if (inner.type === 'IDENT') {
          this.advance();
          if (this.expect('COLON', `Expected ":" after "${inner.value}"`)) {
            const val = this.parseValue();
            if (inner.value === 'label' && typeof val === 'string') {
              label = val;
            }
          }
        } else {
          this.error(inner, `Unexpected token "${inner.value}" inside sub_schema table`);
          this.advance();
        }
      }

      this.expect('RBRACE', 'Expected "}" to close sub_schema table');
      out.push({ name: nameTok.value, label, fields });
    }

    this.expect('RBRACE', 'Expected "}" to close @sub_schema block');
  }

  private parseCorrelationsBlock(out: CorrelationLink[]): void {
    while (!this.isAtEnd() && this.peek().type !== 'RBRACE') {
      const kw = this.peek();
      if (kw.type !== 'IDENT' || kw.value !== 'link') {
        this.error(kw, `Expected 'link "<field>"' inside @correlations, found "${kw.value}"`);
        this.advance();
        continue;
      }
      this.advance();

      const fieldTok = this.peek();
      if (fieldTok.type !== 'STRING') {
        this.error(fieldTok, 'Expected quoted local field name after "link"');
        continue;
      }
      this.advance();

      if (!this.expect('LBRACE', `Expected "{" after link "${fieldTok.value}"`)) {
        continue;
      }

      const props: Record<string, { value: OmdPrimitive; token: Token }> = {};
      let autoFillMap: Record<string, string> | undefined;

      while (!this.isAtEnd() && this.peek().type !== 'RBRACE') {
        const keyTok = this.peek();
        if (keyTok.type !== 'IDENT') {
          this.error(keyTok, `Expected property inside link "${fieldTok.value}"`);
          this.advance();
          continue;
        }
        this.advance();

        if (keyTok.value === 'auto_fill' && this.peek().type === 'LBRACE') {
          this.advance();
          const mapProps = this.parsePropertyBlock();
          autoFillMap = {};
          for (const [k, v] of Object.entries(mapProps)) {
            const s = this.asString(v.value);
            if (s) autoFillMap[k] = s;
          }
          continue;
        }

        if (!this.expect('COLON', `Expected ":" after property "${keyTok.value}"`)) {
          continue;
        }

        const value = this.parseValue();
        if (value !== undefined) {
          if (keyTok.value === 'auto_fill' && Array.isArray(value)) {
            autoFillMap = {};
            for (const entry of value) {
              const parts = entry.split('<-').map((s) => s.trim());
              if (parts.length === 2 && parts[0] && parts[1]) {
                autoFillMap[parts[0]] = parts[1];
              }
            }
          } else {
            props[keyTok.value] = { value, token: keyTok };
          }
        }
      }

      this.expect('RBRACE', 'Expected "}" to close link block');

      const target_branch = this.asString(props.target_branch?.value);
      const target_store = this.asString(props.target_store?.value);
      const key_field = this.asString(props.key_field?.value);
      const display_field = this.asString(props.display_field?.value);

      if (!target_branch || !target_store || !key_field || !display_field) {
        this.error(
          fieldTok,
          `link "${fieldTok.value}" requires target_branch, target_store, key_field, and display_field`,
        );
        continue;
      }

      out.push({
        local_field: fieldTok.value,
        target_branch,
        target_store,
        key_field,
        display_field,
        subtext_field: this.asString(props.subtext_field?.value),
        filter: this.asString(props.filter?.value),
        auto_fill: autoFillMap,
      });
    }

    this.expect('RBRACE', 'Expected "}" to close @correlations block');
  }

  private parseConstraintsBlock(out: ConstraintRule[]): void {
    while (!this.isAtEnd() && this.peek().type !== 'RBRACE') {
      const kw = this.peek();
      if (kw.type !== 'IDENT' || kw.value !== 'rule') {
        this.error(kw, `Expected 'rule "<name>"' inside @constraints, found "${kw.value}"`);
        this.advance();
        continue;
      }
      this.advance();

      const nameTok = this.peek();
      if (nameTok.type !== 'STRING') {
        this.error(nameTok, 'Expected quoted rule name after "rule"');
        continue;
      }
      this.advance();

      if (!this.expect('LBRACE', `Expected "{" after rule "${nameTok.value}"`)) {
        continue;
      }

      const props = this.parsePropertyBlock();
      const when = this.asString(props.when?.value);
      const error_message = this.asString(props.error_message?.value);

      if (!when || !error_message) {
        this.error(nameTok, `constraint "${nameTok.value}" requires "when" and "error_message"`);
        continue;
      }

      out.push({
        name: nameTok.value,
        when,
        error_message,
        for_each: this.asString(props.for_each?.value),
        on: this.asStringArray(props.on?.value) ?? (typeof props.on?.value === 'string' ? [props.on.value] : undefined),
      });
    }

    this.expect('RBRACE', 'Expected "}" to close @constraints block');
  }

  private parseWorkflowBlock(blockTok: Token): WorkflowConfig | undefined {
    let state_field = 'status';
    let initial: string | undefined;
    let lock_editing_in: string[] = [];
    let editable_when_locked: string[] | undefined;
    const transitions: WorkflowTransition[] = [];

    while (!this.isAtEnd() && this.peek().type !== 'RBRACE') {
      const tok = this.peek();
      if (tok.type !== 'IDENT') {
        this.error(tok, `Unexpected token "${tok.value}" inside @workflow`);
        this.advance();
        continue;
      }

      if (tok.value === 'transition') {
        this.advance();
        const nameTok = this.peek();
        if (nameTok.type !== 'STRING') {
          this.error(nameTok, 'Expected quoted name after "transition"');
          continue;
        }
        this.advance();
        if (!this.expect('LBRACE', `Expected "{" after transition "${nameTok.value}"`)) {
          continue;
        }
        const props = this.parsePropertyBlock();
        const rawFrom = props.from?.value;
        const from = Array.isArray(rawFrom)
          ? rawFrom.map(String)
          : typeof rawFrom === 'string'
            ? [rawFrom]
            : [];
        const to = this.asString(props.to?.value);
        const label = this.asString(props.label?.value) ?? nameTok.value;
        const allowed_roles = this.asStringArray(props.allowed_roles?.value) ?? ['owner', 'admin'];

        if (from.length === 0 || !to) {
          this.error(nameTok, `transition "${nameTok.value}" requires "from" and "to"`);
          continue;
        }
        const requires = this.asStringArray(props.requires?.value);
        const not_by_creator = props.not_by_creator?.value === true || undefined;
        transitions.push({ name: nameTok.value, from, to, label, allowed_roles, requires, not_by_creator });
      } else {
        this.advance();
        if (!this.expect('COLON', `Expected ":" after property "${tok.value}"`)) {
          continue;
        }
        const val = this.parseValue();
        if (tok.value === 'state_field') {
          state_field = this.asString(val) ?? 'status';
        } else if (tok.value === 'initial') {
          initial = this.asString(val);
        } else if (tok.value === 'lock_editing_in') {
          lock_editing_in = this.asStringArray(val) ?? [];
        } else if (tok.value === 'editable_when_locked') {
          editable_when_locked = this.asStringArray(val);
        }
      }
    }

    this.expect('RBRACE', 'Expected "}" to close @workflow block');
    if (!state_field && transitions.length === 0) {
      this.error(blockTok, '@workflow block must define state_field or transitions');
      return undefined;
    }
    return { state_field, initial, lock_editing_in, editable_when_locked, transitions };
  }

  private parseSlaTimersBlock(out: SlaTimerConfig[]): void {
    while (!this.isAtEnd() && this.peek().type !== 'RBRACE') {
      const kw = this.peek();
      if (kw.type !== 'IDENT' || kw.value !== 'timer') {
        this.error(kw, `Expected 'timer "<name>"' inside @sla_timers, found "${kw.value}"`);
        this.advance();
        continue;
      }
      this.advance();

      const nameTok = this.peek();
      if (nameTok.type !== 'STRING') {
        this.error(nameTok, 'Expected quoted timer name after "timer"');
        continue;
      }
      this.advance();

      if (!this.expect('LBRACE', `Expected "{" after timer "${nameTok.value}"`)) {
        continue;
      }

      const props = this.parsePropertyBlock();
      const start_when = this.asString(props.start_when?.value);
      const stop_when = this.asString(props.stop_when?.value);
      const max_duration = this.asString(props.max_duration?.value);
      const escalate_to = this.asString(props.escalate_to?.value) ?? 'owner';

      if (!start_when || !stop_when || !max_duration) {
        this.error(
          nameTok,
          `timer "${nameTok.value}" requires start_when, stop_when, and max_duration`,
        );
        continue;
      }

      out.push({
        name: nameTok.value,
        start_when,
        stop_when,
        max_duration,
        escalate_to,
      });
    }

    this.expect('RBRACE', 'Expected "}" to close @sla_timers block');
  }

  private parseAutomationBlock(out: AutomationItem[]): void {
    while (!this.isAtEnd() && this.peek().type !== 'RBRACE') {
      const kw = this.peek();
      if (kw.type !== 'IDENT' || (kw.value !== 'trigger' && kw.value !== 'rule')) {
        this.error(
          kw,
          `Expected 'trigger "<name>"' or 'rule "<name>"' inside @automation, found "${kw.value}"`,
        );
        this.advance();
        continue;
      }
      this.advance();

      const nameTok = this.peek();
      if (nameTok.type !== 'STRING') {
        this.error(nameTok, `Expected quoted name after "${kw.value}"`);
        continue;
      }
      this.advance();

      if (!this.expect('LBRACE', `Expected "{" after ${kw.value} "${nameTok.value}"`)) {
        continue;
      }

      const props = this.parsePropertyBlock();
      if (kw.value === 'trigger') {
        const trigger = this.buildTrigger(nameTok.value, props, nameTok);
        if (trigger) out.push(trigger);
      } else {
        const rule = this.buildRule(nameTok.value, props, nameTok);
        if (rule) out.push(rule);
      }
    }

    this.expect('RBRACE', 'Expected "}" to close @automation block');
  }

  private parseViewsBlock(out: KpiView[]): ViewsConfig {
    let default_sort: string | undefined;
    let exports: string[] = ['csv', 'json'];
    let export_roles: string[] | undefined;

    while (!this.isAtEnd() && this.peek().type !== 'RBRACE') {
      const kw = this.peek();
      if (kw.type === 'IDENT' && kw.value === 'kpi') {
        this.advance();

        const titleTok = this.peek();
        if (titleTok.type !== 'STRING') {
          this.error(titleTok, 'Expected quoted title after "kpi"');
          continue;
        }
        this.advance();

        if (!this.expect('LBRACE', `Expected "{" after kpi "${titleTok.value}"`)) {
          continue;
        }

        const props = this.parsePropertyBlock();
        const aggregate = this.asString(props.aggregate?.value);
        if (!aggregate) {
          this.error(titleTok, `kpi "${titleTok.value}" requires an "aggregate" expression`);
          continue;
        }

        out.push({
          title: titleTok.value,
          aggregate,
          unit: this.asString(props.unit?.value),
          filter: this.asString(props.filter?.value),
        });
      } else if (kw.type === 'IDENT') {
        this.advance();
        if (!this.expect('COLON', `Expected ":" after property "${kw.value}"`)) {
          continue;
        }
        const val = this.parseValue();
        if (kw.value === 'default_sort') {
          default_sort = this.asString(val);
        } else if (kw.value === 'exports') {
          exports = this.asStringArray(val) ?? exports;
        } else if (kw.value === 'export_roles') {
          export_roles = this.asStringArray(val);
        }
      } else {
        this.error(kw, `Expected 'kpi "<title>"' or view property inside @views, found "${kw.value}"`);
        this.advance();
      }
    }

    this.expect('RBRACE', 'Expected "}" to close @views block');
    return { kpis: out, default_sort, exports, export_roles };
  }

  private parseValue(): OmdPrimitive | undefined {
    const tok = this.peek();
    if (tok.type === 'STRING') {
      this.advance();
      return tok.value;
    }
    if (tok.type === 'NUMBER') {
      this.advance();
      return Number(tok.value);
    }
    if (tok.type === 'BOOLEAN') {
      this.advance();
      return tok.value === 'true';
    }
    if (tok.type === 'IDENT') {
      this.advance();
      return tok.value;
    }
    if (tok.type === 'LBRACKET') {
      this.advance();
      const items: string[] = [];
      while (!this.isAtEnd() && this.peek().type !== 'RBRACKET') {
        const itemTok = this.peek();
        if (itemTok.type === 'STRING' || itemTok.type === 'IDENT' || itemTok.type === 'NUMBER') {
          items.push(itemTok.value);
          this.advance();
        } else {
          this.error(itemTok, `Expected array item, found "${itemTok.value}"`);
          this.advance();
        }

        if (this.peek().type === 'COMMA') {
          this.advance();
        }
      }
      this.expect('RBRACKET', 'Expected "]" to close array');
      return items;
    }

    this.error(tok, `Unexpected value token "${tok.value}"`);
    this.advance();
    return undefined;
  }

  private buildMetaConfig(
    props: Record<string, { value: OmdPrimitive; token: Token }>,
  ): MetaConfig {
    const ver = props.schema_version?.value;
    return {
      title: this.asString(props.title?.value),
      icon: this.asString(props.icon?.value),
      code: this.asString(props.code?.value),
      schema_version: typeof ver === 'number' ? ver : 1,
      category: this.asString(props.category?.value),
      description: this.asString(props.description?.value),
    };
  }

  private buildSubPagesConfig(
    props: Record<string, { value: OmdPrimitive; token: Token }>,
  ): SubPagesConfig {
    return {
      page_field: this.asString(props.page_field?.value) ?? 'page_id',
      page_title_field: this.asString(props.page_title_field?.value) ?? 'title',
      page_store: this.asString(props.page_store?.value) ?? 'pages',
      page_branch: this.asString(props.page_branch?.value) ?? 'pages_branch',
      allow_create_page:
        typeof props.allow_create_page?.value === 'boolean'
          ? props.allow_create_page.value
          : true,
      allow_dynamic_fields:
        typeof props.allow_dynamic_fields?.value === 'boolean'
          ? props.allow_dynamic_fields.value
          : true,
      stages: this.asStringArray(props.stages?.value) ?? [],
      child_modules: this.asStringArray(props.child_modules?.value),
    };
  }

  private buildTenancyConfig(
    props: Record<string, { value: OmdPrimitive; token: Token }>,
    tok: Token,
  ): TenancyConfig {
    const modeRaw = this.asString(props.mode?.value) ?? 'strict_wall';
    const mode = modeRaw === 'shared' ? 'shared' : 'strict_wall';
    const tenant_field = this.asString(props.tenant_field?.value) ?? 'outlet_id';
    const parent_rollup_roles =
      this.asStringArray(props.parent_rollup_roles?.value) ?? ['admin', 'owner', 'franchise_hq'];

    if (!tenant_field) {
      this.error(tok, '@tenancy requires tenant_field');
    }
    return { mode, tenant_field, parent_rollup_roles };
  }

  private buildDatabaseConfig(
    props: Record<string, { value: OmdPrimitive; token: Token }>,
    blockTok: Token,
  ): DatabaseConfig | null {
    const branch = this.asString(props.branch?.value);
    const store = this.asString(props.store?.value);
    const primary_key = this.asString(props.primary_key?.value);
    const auto_id_format = this.asString(props.auto_id_format?.value);
    const secondary_keys = this.asStringArray(props.secondary_keys?.value);

    if (!branch || !store || !primary_key) {
      this.error(blockTok, '@database requires branch, store, and primary_key');
      return null;
    }

    return { branch, store, primary_key, auto_id_format, secondary_keys };
  }

  private buildAccessConfig(
    props: Record<string, { value: OmdPrimitive; token: Token }>,
  ): AccessConfig {
    const roles = this.asStringArray(props.roles?.value) ?? ['owner'];
    return {
      roles,
      screen_view: this.asStringArray(props.screen_view?.value) ?? roles,
      can_create: this.asStringArray(props.can_create?.value) ?? ['owner'],
      can_edit: this.asStringArray(props.can_edit?.value) ?? ['owner'],
      can_delete: this.asStringArray(props.can_delete?.value) ?? [],
      row_scope: this.asString(props.row_scope?.value),
    };
  }

  private buildGovernanceConfig(
    props: Record<string, { value: OmdPrimitive; token: Token }>,
  ): GovernanceConfig {
    return {
      tracked_fields: this.asStringArray(props.tracked_fields?.value) ?? [],
      require_reason:
        typeof props.require_reason?.value === 'boolean' ? props.require_reason.value : true,
      approver_roles: this.asStringArray(props.approver_roles?.value) ?? ['admin', 'owner'],
    };
  }

  private buildFieldSchema(
    name: string,
    props: Record<string, { value: OmdPrimitive; token: Token }>,
    tok: Token,
  ): FieldSchema | null {
    const label = this.asString(props.label?.value) ?? name;
    const dbTypeRaw = this.asString(props.db_type?.value) as DbFieldType | undefined;
    const uiInputRaw = this.asString(props.ui_input?.value) as UiInputType | undefined;

    if (!dbTypeRaw || !VALID_DB_TYPES.has(dbTypeRaw)) {
      this.error(
        tok,
        `Field "${name}" has invalid or missing db_type "${dbTypeRaw ?? ''}"`,
      );
      return null;
    }

    if (!uiInputRaw || !VALID_UI_INPUTS.has(uiInputRaw)) {
      this.error(
        tok,
        `Field "${name}" has invalid or missing ui_input "${uiInputRaw ?? ''}"`,
      );
      return null;
    }

    const defaultVal = props.default?.value;
    const minVal = typeof props.min?.value === 'number' ? props.min.value : undefined;
    const precisionVal =
      typeof props.precision?.value === 'number' ? props.precision.value : undefined;

    const tierRaw = this.asString(props.tier?.value);
    const tier =
      tierRaw === 'static' || tierRaw === 'dynamic' ? tierRaw : undefined;

    return {
      name,
      label,
      db_type: dbTypeRaw,
      ui_input: uiInputRaw,
      tier,
      options: this.asStringArray(props.options?.value),
      default: Array.isArray(defaultVal) ? defaultVal[0] : defaultVal,
      min: minVal,
      placeholder: this.asString(props.placeholder?.value),
      required: typeof props.required?.value === 'boolean' ? props.required.value : false,
      formula: this.asString(props.formula?.value),
      precision: precisionVal,
      alert_if: this.asString(props.alert_if?.value),
      visible_to: this.asStringArray(props.visible_to?.value),
      visible_when: this.asString(props.visible_when?.value),
      compute_when: this.asString(props.compute_when?.value),
      mask_unless: this.asStringArray(props.mask_unless?.value),
      suggest_from_history:
        typeof props.suggest_from_history?.value === 'boolean'
          ? props.suggest_from_history.value
          : false,
      readonly: props.readonly?.value === true || undefined,
      posted_only: props.posted_only?.value === true || undefined,
      pattern: this.asString(props.pattern?.value),
      show_in_form:
        typeof props.show_in_form?.value === 'boolean' ? props.show_in_form.value : true,
      show_in_table:
        typeof props.show_in_table?.value === 'boolean' ? props.show_in_table.value : true,
    };
  }

  private buildTrigger(
    name: string,
    props: Record<string, { value: OmdPrimitive; token: Token }>,
    tok: Token,
  ): AutomationTrigger | null {
    const on = this.asString(props.on?.value);
    const when = this.asString(props.when?.value);
    const target_branch = this.asString(props.target_branch?.value);
    const target_store = this.asString(props.target_store?.value);
    const match_key = this.asString(props.match_key?.value);
    const action = this.asString(props.action?.value);
    const target_field = this.asString(props.target_field?.value);
    const rawByValue = props.by_value?.value;
    const by_value =
      rawByValue === undefined || Array.isArray(rawByValue)
        ? undefined
        : String(rawByValue);

    if (
      (on !== 'record_created' && on !== 'state_changed') ||
      !target_branch ||
      !target_store ||
      !match_key ||
      (action !== 'increment' && action !== 'decrement' && action !== 'set') ||
      !target_field ||
      by_value === undefined
    ) {
      this.error(
        tok,
        `trigger "${name}" requires on ("record_created"|"state_changed"), target_branch, target_store, match_key, action ("increment"|"decrement"|"set"), target_field, and by_value`,
      );
      return null;
    }

    return {
      kind: 'trigger',
      name,
      on,
      when,
      for_each: this.asString(props.for_each?.value),
      target_branch,
      target_store,
      match_key,
      action,
      target_field,
      by_value,
    };
  }

  private buildRule(
    name: string,
    props: Record<string, { value: OmdPrimitive; token: Token }>,
    tok: Token,
  ): AutomationRule | null {
    const on = this.asString(props.on?.value);
    const when = this.asString(props.when?.value);
    const set_field = this.asString(props.set_field?.value);
    const toRaw = props.to_value?.value;
    const to_value = Array.isArray(toRaw) ? toRaw[0] : toRaw;

    if (on !== 'before_save' || !when || !set_field || to_value === undefined) {
      this.error(
        tok,
        `rule "${name}" requires on: "before_save", when, set_field, and to_value`,
      );
      return null;
    }

    return {
      kind: 'rule',
      name,
      on: 'before_save',
      when,
      set_field,
      to_value,
    };
  }

  private asString(value: OmdPrimitive | undefined): string | undefined {
    if (typeof value === 'string') return value;
    if (typeof value === 'number' || typeof value === 'boolean') return String(value);
    return undefined;
  }

  private asStringArray(value: OmdPrimitive | undefined): string[] | undefined {
    if (Array.isArray(value)) return value.map(String);
    return undefined;
  }

  private skipBracedBlock(): void {
    let depth = 1;
    while (!this.isAtEnd() && depth > 0) {
      const tok = this.advance();
      if (tok.type === 'LBRACE') depth += 1;
      else if (tok.type === 'RBRACE') depth -= 1;
    }
  }

  private synchronizeToNextAtBlock(): void {
    while (!this.isAtEnd() && this.peek().type !== 'AT_IDENT') {
      this.advance();
    }
  }

  private expect(type: TokenType, message: string): boolean {
    if (this.peek().type === type) {
      this.advance();
      return true;
    }
    this.error(this.peek(), message);
    return false;
  }

  private error(tok: Token, message: string): void {
    this.errors.push({
      message,
      line: tok.line,
      column: tok.column,
    });
  }

  private peek(): Token {
    return this.tokens[this.index] ?? this.tokens[this.tokens.length - 1];
  }

  private advance(): Token {
    const tok = this.peek();
    if (!this.isAtEnd()) this.index += 1;
    return tok;
  }

  private isAtEnd(): boolean {
    return this.peek().type === 'EOF';
  }
}

export function parseOmd(source: string): ParseResult {
  const tokenizer = new Tokenizer(source);
  const { tokens, errors: lexErrors } = tokenizer.tokenize();
  if (lexErrors.length > 0) {
    return { ok: false, errors: lexErrors };
  }
  const parser = new OmdParser(tokens);
  return parser.parse();
}
