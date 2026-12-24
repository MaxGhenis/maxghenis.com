import { satteri } from '@astrojs/markdown-satteri';
import mdx from '@astrojs/mdx';
import sitemap from '@astrojs/sitemap';
import { defineConfig } from 'astro/config';

import react from '@astrojs/react';
import tailwindcss from '@tailwindcss/vite';

// Puts each table in a post inside its own box that scrolls sideways, so a wide
// table can't run past a phone's edge. tabindex lets keyboard users scroll it.
const tableScroll = {
  name: 'table-scroll',
  element: {
    filter: ['table'],
    visit(node, ctx) {
      ctx.wrapNode(node, {
        type: 'element',
        tagName: 'div',
        properties: { className: ['table-scroll'], tabindex: 0 },
        children: [],
      });
    },
  },
};

// https://astro.build/config
export default defineConfig({
  site: 'https://maxghenis.com',
  // Astro 7 defaults to 'jsx', which strips whitespace between inline elements
  compressHTML: true,
  integrations: [
    mdx(),
    sitemap({
      // Crosspost pages are copy-paste staging, not canonical content;
      // underscore-prefixed slugs are unlisted posts
      filter: (page) => !page.includes('/crosspost/') && !page.includes('/_'),
    }),
    react(),
  ],

  redirects: {
    '/blog/three-days-with-fable': '/blog/us-gutted-anthropic-rd',
  },

  vite: {
    // @ts-ignore - tailwindcss vite plugin type mismatch
    plugins: [tailwindcss()],
  },

  markdown: {
    processor: satteri({ hastPlugins: [tableScroll] }),
    shikiConfig: {
      theme: 'github-dark',
    },
  },
});