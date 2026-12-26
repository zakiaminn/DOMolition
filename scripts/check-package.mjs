// Installs the packed package in an empty folder, the way a user gets it, and
// checks that every entry loads, that TypeScript finds their types, that importing a
// single effect leaves out what it doesn't use, and that the script build has the licence
// notices of the packages inside it.
// Checks what is in dist/, so build first.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { gzipSync } from 'node:zlib';
import { buildSync } from 'esbuild'; // comes with tsup

const root = resolve(import.meta.dirname, '..');
const tsc = join(root, 'node_modules/typescript/bin/tsc');
const { devDependencies } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
const dir = mkdtempSync(join(tmpdir(), 'domolition-'));

const run = (command, args, cwd = dir) => execFileSync(command, args, { cwd, encoding: 'utf8', stdio: 'pipe' });
const node = (...args) => run(process.execPath, args);

let failed = false;
const check = (name, test) => {
  try {
    test();
    console.log(`ok    ${name}`);
  } catch (error) {
    failed = true;
    console.error(`FAIL  ${name}\n${error.stdout || error.stderr || error.message}`);
  }
};

try {
  const [{ filename }] = JSON.parse(run('npm', ['pack', '--json', '--pack-destination', dir], root));
  writeFileSync(join(dir, 'package.json'), '{ "private": true }');
  const react = ['react', '@types/react'].map((name) => `${name}@${devDependencies[name]}`);
  run('npm', ['install', '--no-audit', '--no-fund', '--ignore-scripts', `./${filename}`, ...react]);

  for (const [entry, name] of [
    ['domolition', 'RageQuitWrapper'],
    ['domolition/vanilla', 'shatter'],
    ['domolition/effects', 'melt'],
    ['domolition/effects/react', 'RageQuitWrapper'],
  ]) {
    // The flag makes a new Node refuse to require() ES modules, like the older ones do.
    check(`require('${entry}')`, () =>
      node('--no-experimental-require-module', '-e', `if (!require('${entry}').${name}) throw new Error('no ${name}')`));
    check(`import '${entry}'`, () =>
      node('--input-type=module', '-e', `import { ${name} } from '${entry}'; if (!${name}) throw new Error('no ${name}')`));
  }

  for (const file of ['index.js', 'index.mjs', 'effects-react.js', 'esm/effects-react.mjs']) {
    check(`dist/${file} starts with "use client"`, () => {
      const [first] = readFileSync(join(dir, 'node_modules/domolition/dist', file), 'utf8').split('\n');
      if (first !== '"use client";') throw new Error(`It starts with: ${first}`);
    });
  }

  // An app that imports one effect gets none of these packages, and at most this many kB gzipped.
  const voronoi = ['d3-delaunay', 'delaunator'];
  const physics = ['matter-js', ...voronoi];
  for (const [effect, unused, limit] of [
    ['melt', physics, 15],
    ['disintegrate', physics, 15],
    ['grid', voronoi, 45],
    ['implode', voronoi, 45],
    ['collapse', voronoi, 45],
    ['slice', voronoi, 45],
    ['glass', [], 52],
  ]) {
    for (const [entry, name] of [['domolition/effects', 'shatter'], ['domolition/effects/react', 'RageQuitWrapper']]) {
      check(`only ${effect} from '${entry}' stays small`, () => {
        const { outputFiles, metafile } = buildSync({
          stdin: { contents: `import { ${name}, ${effect} } from '${entry}'; console.log(${name}, ${effect});`, resolveDir: dir },
          absWorkingDir: dir,
          bundle: true,
          minify: true,
          format: 'esm',
          external: ['react', 'react/jsx-runtime'],
          metafile: true,
          write: false,
        });
        const files = Object.values(metafile.outputs).flatMap(({ inputs }) => Object.keys(inputs));
        const extra = files.find((file) => unused.some((name) => file.includes(`node_modules/${name}/`)));
        if (extra) throw new Error(`It has ${extra} in it`);
        const size = gzipSync(outputFiles[0].contents).length / 1000;
        if (size > limit) throw new Error(`It is ${size} kB gzipped, and should be at most ${limit}`);
      });
    }
  }

  const script = readFileSync(join(dir, 'node_modules/domolition/dist/domolition.global.js'), 'utf8');
  for (const name of ['html-to-image', 'd3-delaunay', 'delaunator', 'matter-js']) {
    check(`dist/domolition.global.js has the notice of ${name}`, () => {
      const licence = readFileSync(join(root, `node_modules/${name}/LICENSE`), 'utf8');
      for (const line of licence.match(/^Copyright.*/gm)) {
        if (!script.includes(line)) throw new Error(`Missing: ${line}`);
      }
    });
  }

  // The lines after `@ts-expect-error` have to fail. They don't if a type was not found and quietly became `any`.
  const source = `
    import { RageQuitWrapper } from 'domolition';
    import { shatter } from 'domolition/vanilla';
    import * as effects from 'domolition/effects';
    import { RageQuitWrapper as EffectWrapper, melt, type Effect, type RageQuitWrapperProps } from 'domolition/effects/react';
    export const wrappers = [RageQuitWrapper, EffectWrapper];
    shatter(document.body, { effect: 'melt' });
    // @ts-expect-error
    shatter(1);

    const either: Effect[] = [melt, effects.melt];
    effects.shatter(document.body, { effect: either[0], clearRubbleAfter: 800 });
    // @ts-expect-error
    effects.shatter(document.body, { effect: 'melt' });
    // @ts-expect-error
    effects.shatter(document.body, {});
    // @ts-expect-error
    effects.shatter(document.body);

    export const props: RageQuitWrapperProps = { children: null, effect: effects.glass };
    // @ts-expect-error
    export const withName: RageQuitWrapperProps = { children: null, effect: 'glass' };
    // @ts-expect-error
    export const withoutEffect: RageQuitWrapperProps = { children: null };
  `;
  for (const extension of ['ts', 'mts', 'cts']) writeFileSync(join(dir, `user.${extension}`), source);

  for (const [resolution, module, files] of [
    ['node10', 'commonjs', ['user.ts']],
    ['node16', 'node16', ['user.mts', 'user.cts']],
    ['nodenext', 'nodenext', ['user.mts', 'user.cts']],
    ['bundler', 'esnext', ['user.ts']],
  ]) {
    // Without --skipLibCheck, so an error inside our own type files counts too.
    // TypeScript 6 wants to be told that node10 is still used on purpose.
    const options = ['--moduleResolution', resolution, '--module', module, '--ignoreDeprecations', '6.0'];
    check(`types with ${resolution}`, () =>
      node(tsc, '--noEmit', '--strict', '--esModuleInterop', ...options, ...files));
  }
} finally {
  rmSync(dir, { recursive: true, force: true });
}

process.exitCode = failed ? 1 : 0;
