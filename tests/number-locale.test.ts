import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { join } from 'path';

// Without a locale, toLocaleString follows the reader's browser: a German
// reader sees 1.000 for 1,000. Code that runs in the browser must name one.
const read = (path: string) => readFileSync(join(process.cwd(), path), 'utf-8');
const withoutLocale = (code: string) =>
	code.split('\n').filter((line) => /\.toLocaleString\(\s*\)/.test(line));

describe('Numbers formatted in the browser name a locale', () => {
	it('drinking-ai.astro browser script', () => {
		const script = read('src/pages/drinking-ai.astro').match(/<script is:inline[\s\S]*?<\/script>/)?.[0] ?? '';
		expect(script).toContain('toLocaleString(');
		expect(withoutLocale(script)).toEqual([]);
	});

	it('QalyExplorer.tsx', () => {
		const code = read('src/components/QalyExplorer.tsx');
		expect(code).toContain('toLocaleString(');
		expect(withoutLocale(code)).toEqual([]);
	});
});
