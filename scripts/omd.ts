/**
 * Terminal companion to the in-app .omd editor. Same parser, same rules.
 *   npm run omd -- check <file.omd> [...]    compile; prints file:line:col errors, exit 1 on any
 *   npm run omd -- fmt <file.omd>            print the canonical form (what the GUI builders save)
 *   npm run omd -- export <dir>              write the seeded demo modules out as .omd files
 *   npm run omd -- capture <file.omd> "<line>"   show what a Quick Log / notebook line becomes
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseOmd } from '../src/omd/parser';
import { serializeOmd } from '../src/omd/serializer';
import { parseQuickCaptureLine } from '../src/utils/quickCapture';

const [cmd, ...args] = process.argv.slice(2);

function load(file: string) {
  const parsed = parseOmd(readFileSync(file, 'utf8'));
  if (!parsed.ok) {
    for (const e of parsed.errors) console.error(`${file}:${e.line}:${e.column}  ${e.message}`);
  }
  return parsed;
}

async function main(): Promise<number> {
  if (cmd === 'check' && args.length) {
    let bad = 0;
    for (const file of args) {
      const p = load(file);
      if (p.ok) {
        const c = p.config;
        console.log(
          `ok  ${file}  omd_branch_${c.database.branch}/${c.database.store}  ` +
            `${c.schema.length} fields, ${c.constraints.length} rules, ` +
            `${c.workflow?.transitions.length ?? 0} transitions, ${c.automations.length} automations`,
        );
      } else bad += 1;
    }
    return bad ? 1 : 0;
  }
  if (cmd === 'fmt' && args.length === 1) {
    const p = load(args[0]);
    if (!p.ok) return 1;
    process.stdout.write(serializeOmd(p.config));
    return 0;
  }
  if (cmd === 'export' && args.length === 1) {
    // Imported here so the other commands do not load Dexie and the seed set.
    const { DEFAULT_MODULES } = await import('../src/db/seedData');
    mkdirSync(args[0], { recursive: true });
    for (const m of DEFAULT_MODULES) writeFileSync(join(args[0], m.filename), m.source + '\n');
    console.log(`wrote ${DEFAULT_MODULES.length} modules to ${args[0]}`);
    return 0;
  }
  if (cmd === 'capture' && args.length === 2) {
    const p = load(args[0]);
    if (!p.ok) return 1;
    const r = parseQuickCaptureLine(args[1], p.config);
    console.log(r ? JSON.stringify(r.draft, null, 2) : 'Nothing recognised in that line.');
    return r ? 0 : 1;
  }
  console.error(readFileSync(new URL(import.meta.url), 'utf8').split('*/')[0]);
  return 2;
}

main().then((code) => process.exit(code));
