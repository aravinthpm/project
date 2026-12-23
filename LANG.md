# LANG.md: the `.omd` language

Every screen, database and business rule in this ERP is a module written in **Operational Markdown (`.omd`)**. A module says what a record looks like, where it is stored, who may touch it, how it moves through its life, and what it does to other modules' stock when it moves. The engine reads the module and builds the form, the table, the database and the rules from it, with no React or SQL to write.

This file is the reference for that language and for the two small languages inside it:

| Language | Where it appears | Section |
|---|---|---|
| `.omd` module syntax | `.omd` Studio, the GUI builders, `.omd` files | [1–4](#1-where-you-write-omd) |
| Expressions | every `formula`, `when`, `filter`, `match_key`, `by_value`, … | [5](#5-expressions) |
| Quick-capture lines | Quick Log box, Control Tower notebook | [7](#7-quick-capture-line-syntax) |

Everything here was checked against the parser (`src/omd/parser.ts`), the evaluator (`src/omd/evaluator.ts`) and the engine (`src/db/branchManager.ts`). The worked example in [section 9](#9-worked-example-customer-returns) compiles, and a test runs it end to end (`src/omd/__tests__/supplychain.test.ts`).

---

## 1. Where you write `.omd`

You can work on a module in three ways. All three produce the same text and go through the same parser, so you can mix them.

| Surface | Who | What it does |
|---|---|---|
| **`.omd` Studio** (code) | Admins (`canConfigureSystem`) | Open a module, then the **.omd Studio** tab. It is a text editor with a live compiler on the right: errors show as `Line 12:5 — message` and **Save & Compile** stays disabled until the module is clean. |
| **GUI builders** | Admins | **Create New .omd Module** (opens with a QC-inspections starter to edit), **Visual Data Flow** (add/remove fields, links and triggers by form), **Excel-to-.omd** (infer a module from a spreadsheet), the sub-page **Add field** button, and **Workspace Settings**. Each one edits the parsed module and saves it back as canonical `.omd` text, which you can then open in the Studio. |
| **Terminal CLI** | Developers | `npm run omd -- …`, described below. It uses the same parser as the Studio, so the same file passes or fails in both. |

### Terminal CLI

```bash
npm run omd -- check modules/*.omd          # compile; prints file:line:col on errors, exit code 1 on any
npm run omd -- fmt modules/returns.omd      # print the canonical form (exactly what the GUI would save)
npm run omd -- export ./modules             # write the 20 demo modules out as .omd files to start from
npm run omd -- capture modules/daily_batch_log.omd "CH-01 RM-001 40kg FG-001"   # test a quick-capture line
```

A typical loop is `export`, edit in your editor, `check`, then paste into the Studio and **Save & Compile**. `fmt` output is what the GUI builders save, so a module that survives `fmt` survives a GUI edit; a test enforces this for every demo module.

---

## 2. Lexical rules

```omd
# A comment runs to the end of the line. "//" works too.
@block {
  key: "string"          # double or single quotes; one line only; \n \t \" \\ escapes
  count: 42              # numbers: 12, -3, 0.25 (no leading ".", no exponent)
  flag: true             # true / false
  mode: strict_wall      # bare identifiers are allowed: letters, digits, _ and -  (OUTLET-A is fine)
  list: ["a", b, 3]      # flat arrays; commas optional; every item becomes a string
}
```

- **No commas or semicolons between properties.** A newline or space is enough, so `field "a" { db_type: "string" ui_input: "text_box" }` on one line is valid.
- **Blocks** are `@name { … }` at the top level. An unknown `@block` is an error.
- **Unknown properties are silently ignored.** A typo such as `requried: true` raises no error; the property just does nothing. Run `fmt` and check that your property survived.
- Repeating a property keeps the last value. Repeating `@schema`, `@constraints` and similar blocks appends to them.
- Array items are always strings: `options: [1, 2]` gives `"1"` and `"2"`.
- Errors carry `line:column`. A module with any error is never saved.

---

## 3. Module anatomy

Only `@database` and at least one `field` in `@schema` are required. Blocks may appear in any order; this is the conventional order:

```omd
@meta { … }            # title, icon, quick-jump code
@tenancy { … }         # which plant/cluster a record belongs to, and who sees across
@database { … }        # REQUIRED: where records live
@access { … }          # which roles may view / create / edit / delete
@schema { field … }    # REQUIRED: the record's fields
@sub_schema { table … }# line tables inside a record (e.g. materials used)
@correlations { link … }   # foreign keys to other modules, with auto-fill
@constraints { rule … }    # conditions that block a save or a transition
@workflow { … }        # the status lifecycle and who may move it
@governance { … }      # approval required for edits to locked records
@sla_timers { timer … }    # how long a state may last before it is a breach
@automation { trigger … rule … }   # stock moves and auto-set fields
@views { kpi … }       # KPI tiles, default sort, export formats
@sub_pages { … }       # group records into pages (events, campaigns)
```

---

## 4. Block reference

Defaults are what you get if you leave a property out.

### `@meta`

| Key | Type | Default | Meaning |
|---|---|---|---|
| `title` | string | – | Screen name in the sidebar. |
| `code` | string | – | Two-letter code for the Quick Jump bar (`BL`, `PO`, …). |
| `icon` | string | – | A [lucide](https://lucide.dev/icons) icon name, e.g. `"Factory"`. |
| `category` | string | – | Sidebar group label. |
| `description` | string | – | One line shown under the title. |
| `schema_version` | number | `1` | Raise it when you add fields. On the next save the engine backfills each new field's `default` into existing records and recomputes formulas. The GUI **Add field** raises it for you. |

### `@database` (required)

| Key | Type | Default | Meaning |
|---|---|---|---|
| `branch` | string | **required** | The IndexedDB database, created as `omd_branch_<branch>`. Modules may share a branch. |
| `store` | string | **required** | The table inside the branch. |
| `primary_key` | string | **required** | Field that identifies a record. |
| `auto_id_format` | string | – | ID pattern for new records. `{SEQ:4}` is the next number, zero-padded to 4 digits; `{YYYY}` is the year. Example: `"PO-{YYYY}-{SEQ:4}"` → `PO-2026-0007`. |
| `secondary_keys` | array | – | Fields that must be unique (case-insensitive). A duplicate blocks the save. |

### `@access`

| Key | Default | Meaning |
|---|---|---|
| `roles` | `["owner"]` | Roles the module knows about. |
| `screen_view` | same as `roles` | Who sees the screen at all. |
| `can_create` | `["owner"]` | Who may add records. **The engine enforces this**, not just the UI. |
| `can_edit` | `["owner"]` | Who may change records (including Mark Paid). Enforced by the engine. |
| `can_delete` | `[]` | Who may delete. |
| `row_scope` | – | An expression each row must satisfy to be visible, e.g. `"created_by == user.id"`. |

Without an `@access` block, only `owner` can do anything. The demo roles are `admin`, `owner`, `floor_supervisor`, `outlet_manager` and `cluster_lead`, but any string works as a role.

### `@tenancy`

| Key | Default | Meaning |
|---|---|---|
| `mode` | `"strict_wall"` | `strict_wall` confines each user to records whose `tenant_field` equals their plant or cluster. `shared` switches the wall off. |
| `tenant_field` | `"outlet_id"` | The field that holds the plant or cluster code. |
| `parent_rollup_roles` | `["admin","owner","franchise_hq"]` | Roles that see and write across every tenant. |

A strict wall does all of the following for users outside the rollup roles:

- New records are stamped with the user's tenant, and writing someone else's tenant is refused.
- Rows from other tenants never load.
- Lookups may only point at rows of the user's own tenant (or at rows with no tenant).
- Triggers only move stock in the source record's own tenant.

### `@schema` → `field "name" { … }`

The field name is the key stored on the record. Expressions refer to it as `name` or `this.name`.

| Key | Default | Meaning |
|---|---|---|
| `label` | the name | Column and form label. |
| `db_type` | **required** | One of the [types below](#db_type-and-ui_input). |
| `ui_input` | **required** | One of the [inputs below](#db_type-and-ui_input). |
| `tier` | dynamic | `"static"` marks master data: changing it requires a reason, and the old record is archived as a snapshot in the change ledger. `"dynamic"` is for live operational values. |
| `options` | – | Choices for `enum`. |
| `default` | – | Initial value in the form, and the backfill value on a `schema_version` bump. |
| `min` | – | Lowest allowed number in the form. Also the floor for that field when a transition asks for it (`requires`). |
| `required` | `false` | The form **and the engine** refuse to save without it (records from the tower, imports and code are checked too). A field hidden by `visible_when` is not required. |
| `readonly` | `false` | Set by the system, never typed: an `auto_fill` from its link when the link is picked (snapshotted, so a later change to the master doesn't rewrite old records), a trigger, or `default`. The form shows it, the engine ignores typed values. Examples: the GST rate on an invoice, the book qty on a stock count. |
| `posted_only` | `false` | Typed once when the record is created (opening balance); after that only triggers change it. The form locks it on edit and the engine refuses a typed change. Use it for stock on hand. |
| `pattern` | – | A regular expression a typed value must match, e.g. a GSTIN `"^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$"`. Put an example in `placeholder`: it is shown in the error. |
| `placeholder` | – | Hint text. |
| `formula` | – | For `computed_*` types: an [expression](#5-expressions) recomputed on every save. |
| `compute_when` | – | Compute only while this is true; otherwise the field is **empty**. E.g. CGST only for an intra-state sale, scrap % only once output is known. |
| `precision` | `2` | Decimal places for computed values (`computed_int` always uses 0). |
| `alert_if` | – | Highlights the value in red. Either a shorthand that compares the field itself (`"> 5.0"`, `"< 1000"`) or a full expression (`"available_stock_kg <= reorder_level_kg"`). |
| `visible_to` | everyone | Roles that see the field in forms and tables (use it to hide costs from the floor). |
| `mask_unless` | – | Roles that see the full value; everyone else sees `••••1234`. |
| `visible_when` | – | Show the field in the form only while this expression is true. |
| `suggest_from_history` | `false` | Autocomplete from values typed before. |
| `show_in_form` / `show_in_table` | `true` | Where the field appears. |

#### `db_type` and `ui_input`

| `db_type` | Stores | Usual `ui_input` |
|---|---|---|
| `string`, `text` | text | `text_box`, `textarea`, `readonly_badge` (for IDs) |
| `integer`, `float` | numbers | `number_box` |
| `currency` | money (₹) | `currency_box` |
| `enum` | one of `options` | `dropdown`, `segmented_buttons` |
| `boolean` | true/false | `toggle` |
| `date`, `datetime` | ISO date / timestamp | `date_picker`, `datetime_picker` |
| `foreign_key` | key of a row in another module | `searchable_dropdown` (pair it with a `link`) |
| `computed_float`, `computed_int`, `computed_currency` | result of `formula` | `live_formula_pill` |

The parser rejects any other value of `db_type` or `ui_input`, naming the field.

### `@sub_schema` → `table "name" { … }`

A line table stored inside the record as an array, such as the several raw materials issued to one batch.

```omd
@sub_schema {
  table "materials" {
    label: "Raw Materials Used"
    field "material_sku" { label: "Raw Material" db_type: "foreign_key" ui_input: "searchable_dropdown" }
    field "qty_kg"       { label: "Qty (kg)" db_type: "float" ui_input: "number_box" min: 0.1 }
    field "rate_inr"     { label: "Rate / kg" db_type: "currency" ui_input: "currency_box" }
    field "line_cost_inr"{ label: "Line Cost" db_type: "computed_currency" ui_input: "live_formula_pill"
                           formula: "qty_kg * rate_inr" }
  }
}
```

- A line formula sees its own row's columns. The parent record rolls lines up with `SUM(materials.qty_kg)`, `AVG(materials.rate_inr)` and `COUNT(materials)`.
- A table named `materials` gets extra checks: at least one line, every line has a SKU and more than 0 kg, and no SKU twice from the same lot (`lot_po_id`): the same material from two coils is two lines. It also keeps a readable `material_sku` summary such as `RM-001 + RM-002`.
- A table whose columns are all `show_in_form: false` is filled by the system, like the `payments` table that **Record Payment** appends to. The form has no starter row for it and shows it as read-only history when editing. The engine keeps it too: a new record (or a copy) starts with none, and an edit from an older screen can't drop a line.
- A `readonly` column is filled from its line link on every save (the heat no. of the lot picked on that line).

### `@correlations` → `link "local_field" { … }`

This turns a field into a lookup on another module.

| Key | Required | Meaning |
|---|---|---|
| `target_branch`, `target_store` | yes | The module being looked up. |
| `key_field` | yes | The column in the target that the local value matches. |
| `display_field` | yes | What the dropdown shows. |
| `subtext_field` | | Second line in the dropdown (e.g. stock on hand). |
| `filter` | | Expression run **against each target row** to limit the choices, e.g. `"status == 'Operational'"`. Bare names are the target row; `this.<col>` is the record being edited (for a line-table column, the line over its record). Lots of the line's own material: `"po_status == 'Received' && material_sku == this.material_sku"`. Picking a new value in a line clears the columns whose link filters on it. |
| `auto_fill { local: "remote" }` | | Copies target columns into empty local fields. This happens in the form on select **and again in the engine on save**, so records made from the Control Tower or the notebook get the values too. The list form `auto_fill: ["local <- remote"]` also works. |

For a line-table column, name the link `"table.column"`, e.g. `link "materials.material_sku"`. Inside `@constraints`, a link is reachable as `lookup.<local_field>.<remote column>`.

`filter` only narrows the dropdown. To *forbid* something, write a constraint.

### `@constraints` → `rule "name" { … }`

A rule **blocks** the operation when `when` is **true**, and shows `error_message`.

| Key | Meaning |
|---|---|
| `when` | Expression; true means "this is not allowed". |
| `error_message` | Shown to the user. Say what to do, not just what is wrong. |
| `for_each` | A line table: checked per line. `this.col` is that line's column, and `lookup.<col>.<x>` is that line's lookup. |
| `on` | When the rule is checked: `"create"`, `"update"`, and/or **transition names**. Leaving `on` out means `["create", "update"]`. |

`on` matters, because a rule that is right at one moment is wrong at another:

```omd
rule "prevent_busy_machine" {
  on: ["create"]                       # once the batch exists, the machine is busy *because of it*
  when: "lookup.machine_code.status != 'Operational'"
  error_message: "Selected machine is Busy or in Maintenance. Complete its active batch first."
}
rule "prevent_fg_overdraw" {
  on: ["create", "dispatch_order"]     # re-check stock when the goods actually leave, not on Mark Paid
  when: "this.qty_pcs > lookup.fg_sku.available_pcs"
  error_message: "Insufficient finished goods stock for this order."
}
rule "over_receipt_tolerance" {
  on: ["receive_po"]                   # only meaningful at the gate
  when: "this.received_qty_kg > this.ordered_qty_kg * 1.1"
  error_message: "Received more than 10% over the PO quantity. Amend the PO before booking the excess."
}
```

A rule scoped to a transition sees the record as it will be after the transition, with any values the transition asked for (`requires`) and with formulas recomputed.

### `@workflow`

```omd
@workflow {
  state_field: "status"          # default "status"
  initial: "Running"             # every new record starts here, whatever the form sent
  lock_editing_in: ["Completed"] # closed: with @governance, edits become change requests
  editable_when_locked: ["payments", "mtc_no"]   # what a closed record still takes
  transition "complete_batch" {
    from: ["Running"]            # a string or an array
    to: "Completed"
    label: "Complete & Stock FG" # button text
    allowed_roles: ["admin", "owner", "floor_supervisor"]   # default ["owner","admin"]
    requires: ["good_output_pcs"]  # asked for at this moment: numbers >= the field's min, text non-blank
    not_by_creator: true         # maker-checker: whoever created the record can't run this
  }
}
```

The state field changes **only through transitions**. The engine refuses a plain edit that changes it, and the form shows status buttons greyed out. That is what makes the stock triggers trustworthy: a PO cannot become *Received* without being received. Bulk spreadsheet import is the one exception, because migrating history needs it.

- `requires` fields are output values that don't exist yet (good pieces, received and accepted kg, the coil's heat no.). They are cleared on create and asked for when the button is pressed. A text field must be non-blank; a number must be at least its `min`.
- `lock_editing_in` is **enforced by the engine**. In a locked state only the fields in `editable_when_locked` can change, and a line table listed there only takes new lines (payments against an invoice, never edits to old ones). With `@governance`, other edits become change requests; without it they are refused. The table shows **Edit notes** for such records and the form opens with only those fields live.
- `not_by_creator` puts a second person on a transition, e.g. approving a stock write-off.
- When a transition has `requires`, `before_save` rules are re-run on the new values. This is how `auto_qc_hold` turns *Complete* into *QC_Hold* when scrap is too high. A rule is skipped if the record is already in that rule's target state, which is why a QC accept is not sent straight back to hold.
- The record keeps a list of the state-change triggers it has fired (`_posted_triggers`). The engine uses it to correct stock when a posted quantity is later changed (see `@automation`).

### `@governance`

| Key | Default | Meaning |
|---|---|---|
| `tracked_fields` | `[]` | Fields whose changes are called out in the change request. |
| `require_reason` | `true` | The requester must give a reason. |
| `approver_roles` | `["admin","owner"]` | Who approves in **Change Approvals**. |

In a module with `@governance`, an edit to a record in a `lock_editing_in` state becomes a change request instead of a direct edit. The approver must hold one of `approver_roles` and **must not be the person who raised it**. If an approved change moves a quantity that a trigger already posted (for example a recounted batch output), the engine posts the difference to stock.

### `@sla_timers` → `timer "name" { … }`

| Key | Meaning |
|---|---|
| `start_when` / `stop_when` | Expressions. The clock starts on the save where `start_when` becomes true, and stops when `stop_when` is true. |
| `max_duration` | `"45s"`, `"30m"`, `"2h"`, `"1d"`. An unreadable value counts as 1h. |
| `escalate_to` | Role shown as responsible for the breach (default `owner`). |

### `@automation`

**Triggers** change rows in *another* module.

```omd
trigger "deduct_raw_material" {
  on: "record_created"          # or "state_changed" (fires on a transition)
  when: "this.status == 'Running'"   # optional, judged on the new record
  for_each: "materials"         # optional: run once per line
  target_branch: "inventory_branch"
  target_store: "raw_materials"
  match_key: "sku_code == this.material_sku"   # judged on each target row; this.* is the source
  action: "decrement"           # increment | decrement | set
  target_field: "available_stock_kg"
  by_value: "this.qty_kg"       # expression on the source. A text value needs inner quotes: "'Busy'"
}
```

- **Nothing goes below zero.** Before a save writes anything, the engine adds up every `increment`/`decrement` it would post per target row; if any row would end below 0 the save is refused (`Not enough on RM-003: … Nothing was saved.`). This covers creates, transitions, edits, deletes and approvals. A constraint in front of the trigger still gives a friendlier message.
- `by_value` can read the row being changed as `target.<column>`, as it is before this posting. A moving-average cost on receipt (declare it before the restock trigger):
  `by_value: "(target.available_stock_kg * target.cost_per_kg_inr + this.accepted_qty_kg * this.po_rate_inr) / (target.available_stock_kg + this.accepted_qty_kg)"` with `action: "set"`.
- After a trigger writes a target row, that module's own formulas and `before_save` rules run, so stock value and stock status follow by themselves.
- With tenancy, a trigger only touches target rows in the source record's tenant, or rows with no tenant.
- A trigger may target its own module (`match_key: "work_id == this.prev_work_id"`), e.g. counting pieces forwarded from one vendor leg to the next.
- **Postings are remembered** per record (`_posted_triggers`), and each trigger posts once per record. Later corrections use that list: an edit or approved change posts the **difference** of a posted quantity (correcting a dispatched order from 20 to 15 pcs puts 5 back), a changed line table is taken back and re-posted line by line, the field a posting matched on (`this.x` in `match_key`) is frozen, and a delete reverses every posting.

**Rules** set a field on the record itself before it is saved.

```omd
rule "auto_qc_hold" {
  on: "before_save"             # the only event
  when: "this.scrap_pct > 5.0"
  set_field: "status"
  to_value: "QC_Hold"
}
```

### `@views`

```omd
@views {
  kpi "Unpaid PO Value" { aggregate: "SUM(po_total_inr)" unit: "₹" filter: "payment_status != 'Paid'" }
  kpi "Delayed Deliveries" { aggregate: "COUNT(po_id)" filter: "po_status == 'Delayed'" }
  default_sort: "po_id desc"
  exports: ["csv", "json", "tally_xml"]   # default ["csv","json"]
  export_roles: ["admin", "owner"]
}
```

`aggregate` must be exactly `SUM(field)`, `AVG(field)` or `COUNT(field)`; anything else shows 0. `COUNT` counts non-empty values.

`tally_xml` makes vouchers only for registers that keep them: a store named like `…purchase…` (Purchase), `…order…` or a `…sales…` branch (Sales), `returns` (Credit Note) and `expenses` (Journal). Masters and production logs don't offer it.

### `@sub_pages`

Groups a module's records into pages (an event, a campaign) with their own child modules.

| Key | Default |
|---|---|
| `page_field` | `"page_id"` |
| `page_title_field` | `"title"` |
| `page_store` / `page_branch` | `"pages"` / `"pages_branch"` |
| `allow_create_page`, `allow_dynamic_fields` | `true` |
| `stages` | `[]` |
| `child_modules` | – (module ids shown inside each page) |

---

## 5. Expressions

Expressions appear inside quotes in `formula`, `compute_when`, `visible_when`, `alert_if`, `filter`, `row_scope`, `when`, `match_key`, `by_value`, `start_when` and `stop_when`. Inside a double-quoted `.omd` string, quote text with single quotes: `"status == 'Running'"`.

### Operators, loosest to tightest

| Precedence | Operators |
|---|---|
| 1 | `\|\|` |
| 2 | `&&` |
| 3 | `==` `!=` (loose: `2 == '2'` is true) |
| 4 | `>` `<` `>=` `<=` (numeric) |
| 5 | `+` `-` |
| 6 | `*` `/` |
| 7 | unary `-`, `!` |
| – | `( … )` |

Values are numbers, `'text'` or `"text"`, `true` and `false`. There is **no `null` literal**: test for a missing value with `!field`.

### Names

| Name | Means |
|---|---|
| `qty_kg` | Field of the record being evaluated (for a link `filter`, the *target* row). |
| `this.qty_kg` | The source record. Same as the bare name except in `match_key` and link `filter`, where bare names are the target row and `this.` is the record firing the trigger (or being edited). |
| `target.cost_per_kg_inr` | In a trigger's `by_value`: the row being changed, before the change. |
| `user.role`, `user.id`, `user.name`, `user.outletId`, `user.companyId` | The signed-in user. |
| `lookup.<link>.<column>` | A column of the row a link points at (constraints only). |
| `SUM(t.col)`, `AVG(t.col)`, `COUNT(t)` | Roll-ups over a line table (formulas and conditions). |

### What happens with missing values

Expressions are built not to crash on half-filled forms:

| Case | Result |
|---|---|
| Missing field | `null` |
| `null` compared with `>`, `<`, `>=` or `<=` | `false` |
| `null` in `+ - * /` | `null` |
| Division by zero | `null` |
| A computed field whose formula gives `null`, or whose `compute_when` is false | empty |
| A result that rounds to `-0` | `0` (no "₹-0.00") |
| An expression that fails to parse | evaluates to `null`, which counts as false |

The last row means a typo in a constraint makes it **never fire**. Test rules with a record that should break them (see the tests in `src/omd/__tests__/`).

### Examples from the demo modules

```omd
formula: "((qty_issued_kg - good_output_pcs * unit_weight_kg) / qty_issued_kg) * 100"   # scrap % vs standard
compute_when: "good_output_pcs > 0 && unit_weight_kg > 0"
alert_if: "available_stock_kg <= reorder_level_kg"
filter: "available_stock_kg > 0"
when: "!this.fg_sku"
row_scope: "created_by == user.id"
```

---

## 6. What the engine does on each save

Knowing the order explains most "why didn't my rule fire" questions.

Saves run one at a time across all of the browser's tabs (create, edit, transition, payment, delete, approval, import). A second click waits for the first, then sees what the first wrote.

**Create**

1. Check `can_create`.
2. Normalise material lines; fill field `default`s (not the tenant field); clear `readonly` fields and system tables (a copy of a paid invoice starts with no payments).
3. Apply `auto_fill`.
4. Compute formulas.
5. Assign the ID.
6. Force the `initial` state and clear `requires` fields.
7. Stamp the tenant and the creator.
8. Run `before_save` rules.
9. Stamp timestamps and recompute.
10. Check unique keys, material lines, tenant references, `required` and `pattern`.
11. Check constraints (`create`).
12. Start SLA clocks.
13. Record which `record_created` triggers match in `_posted_triggers`, check nothing would go below zero, **write**, then run them.

**Edit**

1. Check `can_edit` and the tenant wall.
2. Refuse any change to the state field.
3. Put back `readonly` fields (re-fill them if their link was re-picked) and every stored line of a system table (only new lines at its end are taken); refuse changes a locked state doesn't allow; refuse typed changes to `posted_only` fields.
4. Apply `auto_fill`, compute, run rules, stamp, recompute.
5. Check `required`, `pattern` and constraints (`update`).
6. Refuse a change to any field a posted trigger matched on (`this.x` in its `match_key`), e.g. the machine of a running batch.
7. Plan the re-postings (the difference for a single quantity; old lines out and new lines in for a `for_each` table) and check nothing would go below zero.
8. Archive a static-field snapshot, **write**, then post.

**Transition**

1. Start from the stored record, not the screen's copy, so an older screen can't put back old values and a double-click finds the step already done. Values the caller passes for fields outside `requires` (a vendor stage's note and channel) are applied on top.
2. Check that `from` matches, the role is allowed and, with `not_by_creator`, that the user didn't create the record.
3. Take the `requires` values, then recompute and re-run rules.
4. Check constraints (the transition's name).
5. Stamp times: a field named `<state>_at` gets the time and `<state>_by` the user's name on entering that state (`received_at`, `invoiced_at`, `approved_by`…).
6. Pick the `state_changed` triggers whose `when` matches and that have **not posted for this record before** (a posting happens once per record), check nothing would go below zero, **write**, log the asset event, then post.

**Delete** (needs `can_delete`)

1. Plan every posted increment/decrement in reverse, and refuse if that would take anything below zero (a completed batch whose pieces were sold can't be deleted).
2. A `set` hold made at creation (machine Busy) is lifted by running the module's own `state_changed` `set` trigger on the same target field, if it hasn't run yet.
3. Delete the record, then post the reversals.

**Bulk import (Excel)** is history: rows keep their states, post nothing (`_posted_triggers: []`), fill blanks from `auto_fill`, never overwrite an existing key, and pass `required`, `pattern` and `create` constraints. Because it skips the workflow and postings, importing into a module with a `@workflow` or triggers needs an admin.

**Approve a change request**

The approver needs a role in `approver_roles` and must not be the person who raised it. The patch then goes through the posted-field check, the `update` constraints and re-posting, as an edit does.

Some behaviour is switched on by **store name** or **field name**:

| When | The engine |
|---|---|
| Store name contains `batch` | stamps `started_at` on create; stamps `completed_at` and `run_hours` (hours since start) on completion; logs asset history |
| Any transition into state `X` | stamps a field named `x_at` (time) and `x_by` (user name) if the module has them |
| Store name contains `machines` | keeps `in_operation_since`, `down_since` and `last_maintenance_at` in step with the status |
| Any record with `payment_status` | stamps `paid_at` when it becomes `Paid` and clears it on `Unpaid` |
| A `payments` line table plus a `balance_due_inr` field | **Record Payment** appends a line (amount, mode, reference, who) and refuses more than the balance; **Mark Paid** pays the whole balance. Keep `amount_paid_inr: SUM(payments.amount_inr)`, `balance_due_inr` and `payment_status` (set by rules) in `.omd` |
| Line table named `materials` | runs the line checks from [`@sub_schema`](#sub_schema--table-name--) |

---

## 7. Quick-capture line syntax

This is the shop floor's "command line": the **Quick Log** box on a module's form and the Control Tower **Notebook Register**. One line is one record. Order does not matter, and matching ignores case.

| Applies to | You type | Becomes |
|---|---|---|
| any module | `field:value` or `field:"two words"` | that field (numbers converted for `integer`, `float` and `currency`) |
| any module | a word equal to an `enum` option | that enum field (e.g. `Bulk_Order`) |
| batch logs | `CH-01`, `TR-04`, `CG-02`, `HT-01`, `LOOM-02`, `PMB-01` | `machine_code` |
| batch logs | `RM-001 40kg RM-002 5kg` | two material lines |
| batch logs | `RM-001` … `50kg` | one material line |
| batch logs | `FG-001` / `CFG-002` | `fg_sku` |
| batch logs | `2440pcs` | `good_output_pcs` |
| batch logs | any leftover words | `operator_notes` (or `artisan_name` in clusters) |
| sales orders | `1500pcs`, `@8` | `qty_pcs`, `unit_price_inr`; the rest is `customer_name` |
| expenses | `6400`, `₹6400`, `rs 6400` | `amount_inr`; the rest is `description` |
| other modules | plain text | the first text field in the form |

```text
CH-01 RM-001 40kg RM-002 5kg FG-001 night shift
LOOM-02 CRM-001 12kg CRM-002 2kg CFG-001 Satyamma team
Bharat Auto 1500pcs @8 Bulk_Order
Electricity_Bill ₹6400 Shed power bill
```

The notebook checks **every line before saving any of them**. If one line names an unknown machine, a machine that is not ready, a machine used twice, or a material that does not exist, or the lines together need more of a material than is in stock, nothing is logged and the error names the line: `Nothing logged. Line 2: TR-04 is Busy, not ready`. Lines don't carry a coil lot; add it on the batch before completing it.

Test a line without touching data:

```bash
npm run omd -- capture modules/daily_batch_log.omd "CH-01 RM-001 40kg RM-002 5kg FG-001 night shift"
```

---

## 8. GUI action → `.omd` it writes

| GUI action | Writes |
|---|---|
| Create New `.omd` Module | a new module from the source in the dialog (a starter module to adapt) |
| Visual Data Flow → add field | a `field` in `@schema`, and raises `schema_version` |
| Visual Data Flow → add/remove link | a `link` in `@correlations` |
| Visual Data Flow → add/remove trigger | a `trigger` in `@automation` |
| Sub-page → Add field | a `field` in `@schema`, and raises `schema_version` |
| Excel-to-`.omd` | a full module: `record_id` key, one field per column with its type guessed from the values (dates, ₹ amounts, integers, floats, short lists become `enum`) |
| Workspace Settings | the module's `@meta` (title, description, code, category, icon), plus the workspace logo and phase breakdown |

Anything the GUI cannot express yet (constraint `on`, `@sla_timers`, `row_scope`, …) you add in the Studio. The GUI keeps it on later edits.

---

## 9. Worked example: customer returns

This is a trimmed copy of the demo's **Customer Returns (RMA)** module (`CUSTOMER_RETURNS_OMD` in `src/db/seedData.ts`). It shows most of the language working together: the returned qty may not exceed what was shipped, the FG code is pulled from the invoice, only inspected-good pieces go back into stock, and a high reject rate turns red.

The shipped module adds three things:

- **A credit note.** A second trigger on inspection increments the invoice's `credited_inr`, which lowers its balance due. Its GST is split like the sale's (CGST + SGST or IGST from the invoice's `supply_type`), so Tally reverses the output tax on its own lines.
- **A cap across RMAs.** A `record_created` trigger counts each RMA into the invoice's `returned_pcs`, and a `create` constraint refuses more than `qty_pcs - returned_pcs`. The RMA is locked from creation (only `reason` stays editable), so the count can't drift; a wrong RMA is deleted, which takes its count back.
- **The outlet from the invoice.** `outlet_id` is `readonly` and filled by `auto_fill`, so the count and the credit reach the right invoice whoever raises the RMA.

```omd
@database {
  branch: "returns_branch"
  store: "returns"
  primary_key: "rma_id"
  auto_id_format: "RMA-{YYYY}-{SEQ:4}"
}

@schema {
  field "order_id"         { label: "Original Invoice" db_type: "foreign_key" ui_input: "searchable_dropdown" required: true }
  field "fg_sku"           { label: "Finished Good" db_type: "string" ui_input: "text_box" tier: "static" }
  field "qty_returned_pcs" { label: "Qty Returned (pcs)" db_type: "integer" ui_input: "number_box" min: 1 required: true }
  field "qty_restock_pcs"  { label: "Passed Inspection (pcs)" db_type: "integer" ui_input: "number_box" min: 0 show_in_form: false }
  field "reject_pct" {
    label: "Rejected %"  db_type: "computed_float"  ui_input: "live_formula_pill"
    formula: "((qty_returned_pcs - qty_restock_pcs) / qty_returned_pcs) * 100"
    compute_when: "qty_restock_pcs >= 0"
    alert_if: "> 20"
  }
  field "status" { label: "Status" db_type: "enum" ui_input: "segmented_buttons" options: ["Received", "Inspected"] default: "Received" }
}

@correlations {
  link "order_id" {
    target_branch: "sales_branch"  target_store: "outlet_orders"
    key_field: "order_id"  display_field: "customer_name"
    filter: "status != 'Draft'"          # only invoices that actually shipped
    auto_fill { fg_sku: "fg_sku" }
  }
}

@constraints {
  rule "no_more_than_shipped" {
    when: "this.qty_returned_pcs > lookup.order_id.qty_pcs"
    error_message: "More pieces are coming back than were shipped on this invoice."
  }
  rule "restock_within_return" {
    on: ["inspect"]
    when: "this.qty_restock_pcs > this.qty_returned_pcs"
    error_message: "You cannot restock more pieces than came back."
  }
}

@workflow {
  state_field: "status"  initial: "Received"  lock_editing_in: ["Inspected"]
  transition "inspect" {
    from: "Received"  to: "Inspected"  label: "Inspect & Restock"
    allowed_roles: ["admin", "owner"]
    requires: ["qty_restock_pcs"]
  }
}

@automation {
  trigger "restock_good_pieces" {
    on: "state_changed"  when: "this.status == 'Inspected'"
    target_branch: "fg_branch"  target_store: "finished_goods"
    match_key: "fg_sku == this.fg_sku"
    action: "increment"  target_field: "available_pcs"  by_value: "this.qty_restock_pcs"
  }
}
```

The shipped module also has `@meta`, `@tenancy`, `@access` and `@views`. Write the demo modules out and check it:

```bash
npm run omd -- export ./modules
npm run omd -- check modules/customer_returns.omd
```

---

## 10. Checklist before you save a module

1. `npm run omd -- check` passes, and `fmt` still shows every property you wrote (typos are dropped silently).
2. Every stock move is a **trigger** (`record_created` for issues, otherwise on a transition). A plain edit can never move a status, so it can never move stock.
3. Stock on hand is `posted_only`, and system-filled values (book qty, tax rate copied from a master) are `readonly`.
4. A trigger that removes stock is protected by the engine's below-zero check; add a **constraint in front of it** too when the user needs a clearer message, scoped with `on:` to the moment the stock actually leaves.
5. Constraints that only make sense once (machine free, stock available at issue) use `on: ["create"]`. Otherwise they will block later edits and payments.
6. Output quantities (pieces made, kg received and accepted, heat no.) are `requires` on the transition, not form fields filled in up front.
7. A closed state lists what it still takes in `editable_when_locked` (payments, notes), and approvals of write-offs use `not_by_creator`.
8. Costs and prices have `visible_to: ["admin","owner"]`. Master data has `tier: "static"`.
9. If you added fields to a live module, raise `schema_version`.
