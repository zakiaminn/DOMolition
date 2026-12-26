import { readFileSync } from 'node:fs';
import { defineConfig, type Options } from 'tsup';

// Licences ask for their notice in every copy, so a file that carries a package's
// code ends with its notice.
const noticesOf = (...names: string[]) => {
  const notices = names.map((name) => `${name}\n\n${readFileSync(`node_modules/${name}/LICENSE`, 'utf8').trim()}`);
  return { js: `/*! Includes code from:\n\n${notices.join('\n\n')}\n*/` };
};

// d3-delaunay and the packages it uses are published as ES modules only, which
// Node before 20.19 / 22.12 can't require(). So the CommonJS files carry their
// own copy, while the ESM files keep importing the package.
// One of those packages, robust-predicates, is public domain and needs no notice.
const commonJs: Options = {
  format: ['cjs'],
  noExternal: ['d3-delaunay'],
  footer: noticesOf('d3-delaunay', 'delaunator'),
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
  entry: { vanilla: 'src/shatter.ts' },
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
    entry: { domolition: 'src/shatter.ts' },
    format: ['iife'],
    globalName: 'DOMolition',
    platform: 'browser',
    noExternal: [/.*/],
    minify: true,
    target: 'es2019',
    // matter-js is in here too, but its code already comes with its full notice.
    footer: noticesOf('html-to-image', 'd3-delaunay', 'delaunator'),
  },
]);
