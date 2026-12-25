// Installs the packed package in an empty folder, the way a user gets it, and
// checks that both entries load, that TypeScript finds their types, and that the
// script build has the licence notices of the packages inside it.
// Checks what is in dist/, so build first.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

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

  for (const [entry, name] of [['domolition', 'RageQuitWrapper'], ['domolition/vanilla', 'shatter']]) {
    // The flag makes a new Node refuse to require() ES modules, like the older ones do.
    check(`require('${entry}')`, () =>
      node('--no-experimental-require-module', '-e', `if (!require('${entry}').${name}) throw new Error('no ${name}')`));
    check(`import '${entry}'`, () =>
      node('--input-type=module', '-e', `import { ${name} } from '${entry}'; if (!${name}) throw new Error('no ${name}')`));
  }

  for (const format of ['js', 'mjs']) {
    check(`dist/index.${format} starts with "use client"`, () => {
      const [first] = readFileSync(join(dir, `node_modules/domolition/dist/index.${format}`), 'utf8').split('\n');
      if (first !== '"use client";') throw new Error(`It starts with: ${first}`);
    });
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

  // The last line fails if a type was not found and quietly became `any`.
  const source = `
    import { RageQuitWrapper } from 'domolition';
    import { shatter } from 'domolition/vanilla';
    export const wrapper = RageQuitWrapper;
    // @ts-expect-error
    shatter(1);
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
