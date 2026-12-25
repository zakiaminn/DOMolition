import { readFileSync } from 'node:fs';
import { defineConfig, type Options } from 'tsup';

// d3-delaunay and the packages it uses are published as ES modules only, which
// Node before 20.19 / 22.12 can't require(). So the CommonJS files carry their
// own copy, while the ESM files keep importing the package.
// The ISC licence of the first two asks for its notice in every copy. The third,
// robust-predicates, is public domain and doesn't.
const notices = ['d3-delaunay', 'delaunator']
  .map((name) => `${name}\n\n${readFileSync(`node_modules/${name}/LICENSE`, 'utf8').trim()}`)
  .join('\n\n');

const commonJs: Options = {
  format: ['cjs'],
  noExternal: ['d3-delaunay'],
  footer: { js: `/*! Includes code from:\n\n${notices}\n*/` },
};
const esm: Options = { format: ['esm'] };

// The React entry. esbuild strips module directives when bundling, so we put
// "use client" back as a banner, otherwise Next.js App Router users would
// hit "useState only works in Client Components" on import.
const react: Options = {
  entry: { index: 'src/index.ts' },
  dts: true,
  banner: { js: '"use client";' },
};

// Framework-free entry: `import { shatter } from 'domolition/vanilla'`.
// Never imports React, so it works in Vue, Svelte, Astro, plain HTML...
const vanilla: Options = {
  entry: { vanilla: 'src/vanilla.ts' },
  dts: true,
};

export default defineConfig([
  { ...react, ...commonJs },
  { ...react, ...esm },
  { ...vanilla, ...commonJs },
  { ...vanilla, ...esm },
  // Drop-in <script> build with everything bundled, exposed as window.DOMolition.
  // Served by unpkg/jsdelivr, so CodePens and bookmarklets can just load it.
  {
    entry: { domolition: 'src/vanilla.ts' },
    format: ['iife'],
    globalName: 'DOMolition',
    platform: 'browser',
    noExternal: [/.*/],
    minify: true,
    target: 'es2019',
  },
]);
