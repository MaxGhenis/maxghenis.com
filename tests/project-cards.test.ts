import { readFileSync } from 'node:fs';
import { within } from '@testing-library/dom';
import { expect, it } from 'vitest';

it.each(['dist/index.html', 'dist/projects/index.html'])(
	'%s renders the Microcosm card with its canonical link',
	(file) => {
		const page = document.createElement('div');
		page.innerHTML = readFileSync(file, 'utf8');
		const heading = within(page).getByRole('heading', { name: 'Microcosm' });

		expect(heading.closest('a')?.getAttribute('href')).toBe('https://microcosm.institute');
	},
);
