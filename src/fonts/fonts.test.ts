import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const SRC = join(__dirname, '..');
const FONTS = __dirname;

const sourceFiles = readdirSync(SRC, { recursive: true, encoding: 'utf8' })
  .filter((path) => /\.(ts|tsx|css)$/.test(path) && !/\.test\.tsx?$/.test(path));

describe('fonts', () => {
  // Google Fonts sometimes answers in a shape the build cannot read, and the
  // live build then fails at random (vercel/next.js#99114).
  it('are never fetched from Google', () => {
    const offenders = sourceFiles.filter((path) =>
      /next\/font\/google|fonts\.(googleapis|gstatic)\.com/.test(readFileSync(join(SRC, path), 'utf8')),
    );

    expect(offenders).toEqual([]);
  });

  // next/font names each font family after its const, so the same name in two
  // modules would blend both fonts on a page that loads both.
  it('each have a name of their own', () => {
    const names = readdirSync(FONTS)
      .filter((file) => file.endsWith('.ts') && !file.endsWith('.test.ts'))
      .flatMap((file) => [...readFileSync(join(FONTS, file), 'utf8').matchAll(/const (\w+) = localFont\(/g)])
      .map((match) => match[1]);

    expect(names).toHaveLength(4);
    expect(new Set(names).size).toBe(names.length);
  });

  it.each(['rubik', 'karantina'])('%s ships Hebrew and Latin files with its license', (name) => {
    const folder = join(FONTS, name);

    for (const script of ['hebrew', 'latin']) {
      const file = readFileSync(join(folder, `${name}-${script}.woff2`));
      expect(file.subarray(0, 4).toString('latin1')).toBe('wOF2');
    }
    expect(readFileSync(join(folder, 'OFL.txt'), 'utf8')).toContain('SIL Open Font License, Version 1.1');
  });
});
