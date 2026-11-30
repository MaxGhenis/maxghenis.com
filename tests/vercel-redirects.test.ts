// @vitest-environment node
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseFrontmatter } from 'astro/markdown';
import { globSync } from 'glob';
import { describe, expect, it, vi } from 'vitest';
import astroConfig from '../astro.config.mjs';
import { collections } from '../src/content.config';

type Route = { source: string; destination: string };
type CollectionGlob = { base: string; pattern: string | string[] };

// Capture the collection globs without starting Astro's content pipeline.
vi.mock('astro:content', () => ({ defineCollection: (options: unknown) => options }));
vi.mock('astro/loaders', () => ({ glob: (options: CollectionGlob) => options }));

const root = new URL('../', import.meta.url);
const { redirects, rewrites }: { redirects: Route[]; rewrites: Route[] } =
	JSON.parse(readFileSync(new URL('vercel.json', root), 'utf8'));

function filesIn(directory: string, pattern: string | string[]) {
	return globSync(pattern, { cwd: new URL(directory, root), nodir: true, posix: true });
}

function withoutTrailingSlash(path: string) {
	return path.replace(/\/$/, '') || '/';
}

function matchesSource(source: string, path: string) {
	const prefix = source.replace(/\/:path\*\/?$/, '');
	if (prefix === source) return path === source;

	return (!source.endsWith('/') || path.endsWith('/'))
		&& (path === prefix || path.startsWith(`${prefix}/`));
}

// Use the same segment slugger as Astro's glob loader.
const { slug } = createRequire(import.meta.resolve('astro/package.json'))('github-slugger') as {
	slug: (segment: string) => string;
};

function collectionIds(collection: keyof typeof collections) {
	const config = collections[collection];
	if (!('loader' in config)) throw new Error(`Expected a glob loader for ${collection}`);

	const { base: directory, pattern } = config.loader as unknown as CollectionGlob;
	const base = `${directory}/`;
	const folder = fileURLToPath(new URL(base, root));
	return filesIn(base, pattern).map(file => {
		const { frontmatter } = parseFrontmatter(readFileSync(join(folder, file), 'utf8'));
		if (typeof frontmatter.slug === 'string' && frontmatter.slug) return frontmatter.slug;

		const segments = file.replace(/\.mdx?$/, '').split('/');
		return segments.map(segment => slug(segment)).join('/').replace(/\/index$/, '');
	});
}

// The URL parameters follow getStaticPaths in the corresponding page files.
const blogIds = collectionIds('blog');
const dynamicPages = new Map([
	['blog/[...slug]/index.astro', blogIds.map(id => `/blog/${id}`)],
	['blog/[...slug]/crosspost.astro', blogIds.map(id => `/blog/${id}/crosspost`)],
	['voter-guides/[election]/index.astro', collectionIds('elections')
		.map(id => `/voter-guides/${id.replace('/index', '')}`)],
	['voter-guides/[election]/[rec].astro', collectionIds('recommendations')
		.map(id => `/voter-guides/${id}`)],
]);

const pagePaths = new Set<string>();
for (const file of filesIn('src/pages/', '**/*.{astro,html,md,mdx,js,ts}')) {
	const dynamicPaths = dynamicPages.get(file);
	if (dynamicPaths) {
		for (const path of dynamicPaths) pagePaths.add(path);
	} else if (!file.includes('[') && !file.split('/').some(segment => segment.startsWith('_'))) {
		const path = `/${file.replace(/\.[^.]+$/, '')}`.replace(/\/index$/, '/');
		pagePaths.add(withoutTrailingSlash(path));
	}
}

const publicPaths = new Map<string, string>();
for (const file of globSync('**/*', { cwd: new URL('public/', root), dot: true, nodir: true, posix: true })) {
	publicPaths.set(`/${file}`, file);
	if (file === 'index.html' || file.endsWith('/index.html')) {
		const directory = `/${file.slice(0, -'index.html'.length)}`;
		publicPaths.set(directory, file);
		publicPaths.set(withoutTrailingSlash(directory), file);
	}
}

const astroRedirects = new Set(Object.keys(astroConfig.redirects ?? {}).map(withoutTrailingSlash));
const internalRedirects = redirects.filter(({ destination }) =>
	destination.startsWith('/') && !destination.startsWith('//'),
);
const pathname = (destination: string) => decodeURI(new URL(destination, astroConfig.site).pathname);

describe('Vercel redirects', () => {
	it.each(internalRedirects)('$source resolves to $destination', ({ destination }) => {
		const path = pathname(destination);
		const page = withoutTrailingSlash(path);
		const rewrite = rewrites.some(({ source }) => matchesSource(withoutTrailingSlash(source), page));
		expect(
			pagePaths.has(page) || publicPaths.has(path) || rewrite || astroRedirects.has(page),
			`No route serves ${path}`,
		).toBe(true);
	});

	it('does not shadow public files', () => {
		const shadows = redirects.flatMap(({ source }) =>
			Array.from(publicPaths, ([path, file]) => ({ path, file }))
				.filter(({ path }) => matchesSource(source, path))
				.map(({ path, file }) => `${source} matches ${path} (public/${file})`),
		);
		expect(shadows).toEqual([]);
	});

	it('does not send visitors through a second redirect', () => {
		const chains = internalRedirects.filter(({ destination }) => {
			const path = pathname(destination);
			return redirects.some(({ source }) => matchesSource(source, path))
				|| astroRedirects.has(withoutTrailingSlash(path));
		});
		expect(chains).toEqual([]);
	});
});
