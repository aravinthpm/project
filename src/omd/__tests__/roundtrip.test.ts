import { describe, expect, it } from 'vitest';
import { DEFAULT_MODULES } from '../../db/seedData';
import { parseOmd } from '../parser';
import { serializeOmd } from '../serializer';

// The GUI builders save by serializing the parsed config, so nothing may be lost on the way.
describe('serialize -> parse keeps every module intact', () => {
  for (const m of DEFAULT_MODULES) {
    it(m.filename, () => {
      const first = parseOmd(m.source);
      if (!first.ok) throw new Error(JSON.stringify(first.errors));
      const second = parseOmd(serializeOmd(first.config));
      if (!second.ok) throw new Error(JSON.stringify(second.errors));
      expect(second.config).toEqual(first.config);
    });
  }
});
