import { editToml, parseToml, readTomlValue } from '../codex/tomlEdit';

function makeRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

describe('editToml surgical editing properties', () => {
  it('preserves BOM, EOL, comments, multiline strings, and idempotency across random TOML documents', () => {
    const rng = makeRng(0x7031e);
    const themes = ['woodfish-dark', 'woodfish-light', 'dracula', 'nord'];

    for (let i = 0; i < 120; i += 1) {
      const bom = i % 3 === 0 ? '\uFEFF' : '';
      const eol = i % 2 === 0 ? '\r\n' : '\n';
      const hasSection = rng() > 0.35;
      const hasKey = hasSection && rng() > 0.4;
      const hasFakeMultiline = rng() > 0.5;
      const comment = `# user note ${i}`;

      const parts: string[] = [comment];
      if (hasFakeMultiline) {
        parts.push('notes = """', '[appearance]', 'theme = "inside-string"', '"""');
      }
      parts.push('[other]', `count = ${i}`);
      if (hasSection) {
        parts.push('', '[appearance]');
        if (hasKey) parts.push('theme = "previous" # keep-comment');
        parts.push('keep = true');
      }
      const original = bom + parts.join(eol) + (rng() > 0.3 ? eol : '');
      const targetTheme = themes[Math.floor(rng() * themes.length)];

      const first = editToml(original, {
        sets: [{ table: ['appearance'], key: 'theme', value: targetTheme }],
      });
      // Preserves BOM, comment, unrelated keys, and sets target value
      expect(first.text.startsWith('\uFEFF')).toBe(bom.length > 0);
      expect(first.text).toContain(comment);
      const parsed1 = parseToml(first.text);
      expect(readTomlValue(parsed1, ['appearance'], 'theme')).toBe(targetTheme);
      expect(readTomlValue(parsed1, ['other'], 'count')).toBe(i);
      if (hasFakeMultiline) {
        expect(readTomlValue(parsed1, [], 'notes')).toBe(
          `[appearance]${eol}theme = "inside-string"${eol}`
        );
      }

      // Idempotency: setting the same value again produces byte-identical text
      const second = editToml(first.text, {
        sets: [{ table: ['appearance'], key: 'theme', value: targetTheme }],
      });
      expect(second.text).toBe(first.text);

      // Removing the key removes it cleanly and drops empty created tables
      const removed = editToml(first.text, {
        removes: [{ table: ['appearance'], key: 'theme' }],
        removeTablesIfEmpty: [['appearance']],
      });
      const parsedRemoved = parseToml(removed.text);
      expect(readTomlValue(parsedRemoved, ['appearance'], 'theme')).toBeUndefined();
      expect(readTomlValue(parsedRemoved, ['other'], 'count')).toBe(i);
      if (!hasSection) {
        expect(readTomlValue(parsedRemoved, [], 'appearance')).toBeUndefined();
      } else {
        expect(readTomlValue(parsedRemoved, ['appearance'], 'keep')).toBe(true);
      }
    }
  });
});
