import { describe, it, expect } from 'vitest';
import { glob } from 'glob';
import { readFileSync } from 'fs';
import { join } from 'path';

// Reads the built site, like social-cards.test.ts: run `bun run build` first.
describe('Tables in posts', () => {
	it('each sit in their own scroll box that keyboard users can focus', async () => {
		const distDir = join(process.cwd(), 'dist');
		const files = await glob('blog/**/index.html', { cwd: distDir });
		let tables = 0;
		const unwrapped: string[] = [];

		for (const file of files) {
			const html = readFileSync(join(distDir, file), 'utf-8');
			// Matched as text: parsing whole pages here would load their iframes.
			for (const [, box] of html.matchAll(/(<div class="table-scroll" tabindex="0">\s*)?<table\b/g)) {
				tables++;
				if (!box) unwrapped.push(file);
			}
		}

		expect(tables).toBeGreaterThan(0);
		expect(unwrapped).toEqual([]);
	});
});
