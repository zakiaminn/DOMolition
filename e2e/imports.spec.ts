import path from 'node:path';
import type { Page } from '@playwright/test';
import { build } from 'esbuild'; // comes with tsup
import type { DestructionEffect } from '../src/vanilla';
import { expect, shatter, test } from './helpers';

const EFFECTS: DestructionEffect[] = ['grid', 'glass', 'implode', 'collapse', 'slice', 'melt', 'disintegrate'];
const CARD = '<div id="target" style="width: 200px; height: 120px; margin: 40px; background: teal"></div>';

let script: string;
test.beforeAll(async () => {
  const { outputFiles } = await build({
    entryPoints: [path.join(__dirname, 'imports-page.tsx')],
    bundle: true,
    write: false,
    // Instead of tsconfig.json, which points the entries to the source, for the types.
    tsconfigRaw: { compilerOptions: { jsx: 'react-jsx' } },
  });
  script = outputFiles[0].text;
});

const canvas = (page: Page) => page.locator('canvas[data-domolition]');

for (const effect of EFFECTS) {
  test(`imported ${effect} plays to the end`, async ({ render, page }) => {
    const target = await render(CARD);
    await page.addScriptTag({ content: script });
    const run = await shatter(target, { effect });
    await run.canvas();
    await expect(canvas(page)).toHaveAttribute('data-domolition', effect);
    await run.gone();
    await run.finished();
    expect(await run.completions()).toBe(1);
    // Rubble stays, and the effects that leave none take their canvas with them.
    await expect(canvas(page)).toHaveCount(['implode', 'melt', 'disintegrate'].includes(effect) ? 0 : 1);
    await run.reset();
    await expect(target).toHaveCSS('opacity', '1');
  });

  test(`imported ${effect} plays to the end in the wrapper`, async ({ render, page }) => {
    await render('');
    await page.addScriptTag({ content: script });
    const played = await page.evaluate((effect) => {
      const added = window.imports.canvasAdded();
      window.imports.renderWrapper(effect);
      return added;
    }, effect);
    expect(played).toBe(effect);
    await expect.poll(() => page.evaluate(() => window.imports.calls), { timeout: 20_000 }).toEqual(['onGone', 'onShatterComplete']);
  });
}

test('an element only breaks once, whichever files the calls come from', async ({ render, page }) => {
  await render(CARD);
  await page.addScriptTag({ content: script });
  const results = await page.evaluate(async () => {
    const { ways, canvasAdded } = window.imports;
    const target = document.querySelector<HTMLElement>('#target')!;
    const results = [];
    for (const [first, start] of Object.entries(ways)) {
      const added = canvasAdded();
      const handle = start(target, { effect: 'melt' });
      const joined = Object.values(ways).filter((shatter) => shatter(target, { effect: 'melt' }) === handle).length;
      await added;
      // A second effect would have taken its picture at the same time, so give it a few frames to show up.
      for (let i = 0; i < 5; i++) await new Promise(requestAnimationFrame);
      const canvases = document.querySelectorAll('canvas[data-domolition]').length;
      handle.reset();
      results.push({ first, joined, canvases });
    }
    return results;
  });
  expect(results).toHaveLength(9);
  for (const { first, ...result } of results) expect(result, `started by ${first}`).toEqual({ joined: 9, canvases: 1 });
});

test('onComplete of a second call from another file is called too', async ({ render, page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await render(CARD);
  await page.addScriptTag({ content: script });
  const { calls, handles, ways } = await page.evaluate(async () => {
    const target = document.querySelector<HTMLElement>('#target')!;
    const calls: string[] = [];
    const ways = Object.entries(window.imports.ways);
    const handles = ways.map(([name, shatter]) => shatter(target, { onComplete: () => calls.push(name) }));
    await handles[0].finished;
    return { calls, handles: new Set(handles).size, ways: ways.map(([name]) => name) };
  });
  expect(handles).toBe(1);
  expect(calls).toEqual(ways);
});

test('an image is read once, whichever files the effects come from', async ({ render, page }) => {
  await render(`<div id="target" style="width: 40px"><img src="/image.svg?color=200,0,0" width="40" height="40"></div>`);
  await page.addScriptTag({ content: script });
  let reads = 0;
  page.on('request', (request) => void (request.resourceType() === 'fetch' && reads++));
  await page.evaluate(async () => {
    const { ways, canvasAdded } = window.imports;
    const target = document.querySelector<HTMLElement>('#target')!;
    for (const shatter of Object.values(ways)) {
      const added = canvasAdded();
      const { reset } = shatter(target, { effect: 'melt' });
      await added;
      reset();
    }
  });
  expect(reads).toBe(1);
});

for (const [name, given] of [
  ['the name of an effect', "'melt'"],
  ['no effect', 'undefined'],
  ['something else', '[object Object]'],
]) {
  test(`${name} instead of an imported one is a clear error`, async ({ render, page }) => {
    const target = await render(CARD);
    await page.addScriptTag({ content: script });
    const message = `TypeError: DOMolition: effect has to be an imported effect, such as melt from 'domolition/effects', not ${given}`;
    const errors = await target.evaluate((element, given) => {
      const { shatter } = window.imports.effects;
      const handles = {
        "'melt'": () => [shatter(element, { effect: 'melt' })],
        'undefined': () => [shatter(element, {}), shatter(element)],
        '[object Object]': () => [shatter(element, { effect: {} })],
      }[given]!();
      const failed = (promise: Promise<void>) => promise.then(() => 'no error', String);
      return Promise.all(handles.flatMap(({ gone, finished }) => [failed(gone), failed(finished)]));
    }, given);
    expect(new Set(errors)).toEqual(new Set([message]));
    await expect(target).toHaveCSS('opacity', '1');
  });
}

test('a wrapper without an effect calls onError, and the UI stays', async ({ render, page }) => {
  const target = await render('');
  await page.addScriptTag({ content: script });
  await page.evaluate(() => window.imports.renderWrapper('explode'));
  await expect.poll(() => page.evaluate(() => window.imports.calls)).toEqual([
    "TypeError: DOMolition: effect has to be an imported effect, such as melt from 'domolition/effects', not undefined",
  ]);
  await expect(target).toBeVisible();
  await expect(canvas(page)).toHaveCount(0);
});

test('in the entries that take a name, an unknown one plays glass and an imported effect plays itself', async ({ render, page }) => {
  const target = await render(CARD);
  await page.addScriptTag({ content: script });
  const played = await target.evaluate(async (element) => {
    const { vanilla, effects, canvasAdded } = window.imports;
    const played = [];
    for (const effect of [undefined, 'explode', effects.melt]) {
      const added = canvasAdded();
      const { reset } = vanilla.shatter(element, { effect });
      played.push(await added);
      reset();
    }
    return played;
  });
  expect(played).toEqual(['glass', 'glass', 'melt']);
});
