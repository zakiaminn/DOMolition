import type { Page } from '@playwright/test';
import { expect, shatter, test } from './helpers';

const [WIDTH, HEIGHT] = [1280, 720];
test.use({ viewport: { width: WIDTH, height: HEIGHT } });

const box = (left: number, top: number, width: number, height: number) =>
  `<div id="target" style="position: absolute; left: ${left}px; top: ${top}px; width: ${width}px; height: ${height}px; background: teal"></div>`;

/** The same random numbers every time, so it always breaks the same way. */
const fixRandom = (page: Page) =>
  page.evaluate(() => {
    let seed = 1;
    Math.random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  });

/** Plays `collapse` to the end. Returns where the rubble (teal) is then, or null when nothing is left, and if there was dust. */
const collapse = async (page: Page, selector = '#target') => {
  await fixRandom(page);
  const run = await shatter(page.locator(selector), { effect: 'collapse' });
  await run.canvas();
  const watcher = await page.evaluateHandle(() => {
    const picture = document.querySelector<HTMLCanvasElement>('canvas[data-domolition]')!;
    // Looking at a small copy keeps the effect itself fast. Good to about 4px.
    const small = document.createElement('canvas');
    small.width = window.innerWidth / 4;
    small.height = window.innerHeight / 4;
    const ctx = small.getContext('2d', { willReadFrequently: true })!;
    const look = () => {
      ctx.clearRect(0, 0, small.width, small.height);
      ctx.drawImage(picture, 0, 0, small.width, small.height);
      const { data, width } = ctx.getImageData(0, 0, small.width, small.height);
      const seen = { top: Infinity, bottom: -Infinity, hasDust: false };
      for (let i = 0; i < data.length; i += 4) {
        const [red, alpha, y] = [data[i], data[i + 3], Math.floor(i / 4 / width) * 4];
        // Dust is grey and see-through. The element is teal, so it has no red.
        if (alpha > 20 && alpha < 200 && red > 100) seen.hasDust = true;
        if (alpha < 128 || red > 20) continue;
        seen.top = Math.min(seen.top, y);
        seen.bottom = Math.max(seen.bottom, y + 4);
      }
      return seen;
    };
    const watcher = { look, hadDust: false };
    const watch = () => {
      watcher.hadDust ||= look().hasDust;
      if (!watcher.hadDust) requestAnimationFrame(watch);
    };
    watch();
    return watcher;
  });
  await run.finished();
  return watcher.evaluate(({ look, hadDust }) => {
    const { top, bottom } = look();
    return { rubble: bottom < 0 ? null : { top, bottom }, hadDust };
  });
};

const PHONE = { width: 390, height: 844 };

for (const [name, [left, top, width, height], viewport] of [
  ['an element as big as the window', [0, 0, WIDTH, HEIGHT]],
  ['an element as big as the window of a phone', [0, 0, PHONE.width, PHONE.height], PHONE],
  ['a sidebar as high as the window', [0, 0, 240, HEIGHT]],
  ['a high card with a little room below', [340, 40, 600, 640]],
  ['a bar at the bottom', [0, HEIGHT - 60, WIDTH, 60]],
  // Its pieces are long, and got stuck between the walls at the sides of the window.
  ['the end of a very high element', [0, PHONE.height - 3000, PHONE.width, 3000], PHONE],
  ['the start of a very high element', [240, 0, 800, 3000]],
] as const) {
  test(`collapse drops ${name} out of view, in a cloud of dust`, async ({ render, page }) => {
    if (viewport) await page.setViewportSize(viewport);
    await render(box(left, top, width, height));
    expect(await collapse(page)).toEqual({ rubble: null, hadDust: true });
  });
}

test('collapse drops <body> out of view', async ({ render, page }) => {
  await render('<div style="height: 100vh; background: teal"></div>');
  expect((await collapse(page, 'body')).rubble).toBeNull();
});

test('collapse sinks the heap below the window when only a part of it has room', async ({ render, page }) => {
  await render(box(480, 380, 320, 240));
  const { rubble } = await collapse(page);
  // Something is left to see, but not where most of the element was.
  expect(rubble!.bottom).toBeGreaterThan(HEIGHT - 10);
  expect(rubble!.top).toBeGreaterThan(500);
});

for (const [name, [left, top, width, height]] of [
  ['a card', [480, 340, 320, 240]],
  ['an element as wide as the window', [0, 100, WIDTH, 300]],
] as const) {
  test(`collapse leaves the whole heap of ${name} in view when there is room for it`, async ({ render, page }) => {
    await render(box(left, top, width, height));
    const { rubble } = await collapse(page);
    expect(rubble!.bottom).toBeGreaterThan(HEIGHT - 10);
    expect(rubble!.top).toBeLessThan(HEIGHT - height * 0.8);
  });
}

for (const [rows, height] of [
  ['a few rows', 3000],
  // One row is higher than the window.
  ['only one row', 12000],
] as const) {
  test(`collapse has clearly broken a very high element with ${rows} in view once it is gone`, async ({ render, page }) => {
    const target = await render(box(0, 0, WIDTH, height));
    await fixRandom(page);
    const covered = await target.evaluate(async (element) => {
      await window.DOMolition.shatter(element as HTMLElement, { effect: 'collapse' }).gone;
      const canvas = document.querySelector<HTMLCanvasElement>('canvas[data-domolition]')!;
      const { data } = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height);
      return data.filter((value, i) => i % 4 === 3 && value > 128).length / (data.length / 4);
    });
    // It covered the whole window. When the rows below the window take their time first, it still covers 95% or more.
    expect(covered).toBeLessThan(0.85);
  });
}
