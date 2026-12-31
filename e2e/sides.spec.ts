import type { Page } from '@playwright/test';
import { expect, shatter, test } from './helpers';

const [WIDTH, HEIGHT] = [1280, 720];
test.use({ viewport: { width: WIDTH, height: HEIGHT } });

type Place = readonly [left: number, top: number, width: number, height: number];

/** `fixed`, so the page can't scroll to what sticks out. */
const box = ([left, top, width, height]: Place, style = '', inside = '') =>
  `<div id="target" style="position: fixed; left: ${left}px; top: ${top}px; width: ${width}px; height: ${height}px; background: teal; ${style}">${inside}</div>`;

/** Red boxes over what sticks out at the sides. Not a gradient: Firefox can paint all of it red. */
const redSides = ([left, , width]: Place) =>
  [['left', -left], ['right', left + width - WIDTH]]
    .map(([side, size]) => `<div style="position: absolute; top: 0; ${side}: 0; width: ${Math.max(0, Number(size))}px; height: 100%; background: red"></div>`)
    .join('');

/** How much of the window the part between its sides covers (0 to 1). What is above the window counts, because it falls in. */
const shareOf = ([left, top, width, height]: Place) =>
  ((Math.min(left + width, WIDTH) - Math.max(left, 0)) * (Math.min(top + height, HEIGHT) - top)) / (WIDTH * HEIGHT);

/** Plays an effect to the end. Returns how much of the window is covered then, and how much of it is red (0 to 1). */
const endOf = async (page: Page, effect: 'glass' | 'grid' | 'collapse') => {
  // The same random numbers every time, so it always breaks the same way.
  await page.evaluate(() => {
    let seed = 1;
    Math.random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  });
  const run = await shatter(page.locator('#target'), { effect });
  await run.finished();
  return page.evaluate(() => {
    const canvas = document.querySelector<HTMLCanvasElement>('canvas[data-domolition]')!;
    const { data, width, height } = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height);
    let [filled, red] = [0, 0];
    for (let i = 0; i < data.length; i += 4) {
      if (data[i + 3] < 128) continue;
      filled++;
      if (data[i] > 128) red++;
    }
    return { filled: filled / (width * height), red: red / (width * height) };
  });
};

for (const effect of ['glass', 'grid', 'collapse'] as const) {
  for (const [name, place] of [
    ['at the right', [996, 150, 900, 260]],
    ['at the left', [-680, 150, 900, 260]],
    // With pieces of 800px wide, so the ones at the sides are mostly out of view.
    ['far, at both sides', [-2600, 150, 6400, 200]],
    ['at the top and at the right', [900, -200, 900, 460]],
  ] as const) {
    test(`${effect} breaks only the part in view of an element that sticks out ${name}`, async ({ render, page }) => {
      await render(box(place, '', redSides(place)));
      const { filled, red } = await endOf(page, effect);
      // At most the 2px that stay at each side.
      expect(red).toBeLessThan(0.003);
      expect(filled).toBeLessThan(shareOf(place) + 0.005);
      // All of the part in view is still there. In a heap, pieces can lie over each other a little.
      expect(filled).toBeGreaterThan(shareOf(place) * 0.8);
    });
  }

  test(`${effect} breaks only the part in view of a turned element that sticks out`, async ({ render, page }) => {
    // Its middle is at the side of the window, so half of it is in view.
    const place = [WIDTH - 300, 100, 600, 200] as const;
    await render(box(place, 'rotate: 20deg'));
    const { filled } = await endOf(page, effect);
    const half = (600 * 200) / 2 / (WIDTH * HEIGHT);
    expect(filled).toBeLessThan(half + 0.005);
    expect(filled).toBeGreaterThan(half * 0.8);
  });

  // The places of a closed menu. The width isn't whole, so it can seem to be in view by less than a pixel.
  for (const [side, style] of [
    ['left', 'left: 0; transform: translateX(-100%)'],
    ['right', 'left: 100%'],
  ] as const) {
    test(`${effect} shows nothing of an element that is completely out of view at the ${side}, and finishes`, async ({ render, page }) => {
      await render(`<div id="target" style="position: fixed; top: 0; width: 333.33px; height: 400px; background: teal; ${style}"></div>`);
      expect((await endOf(page, effect)).filled).toBe(0);
    });
  }

  test(`${effect} leaves all of an element that is exactly between the sides of the window`, async ({ render, page }) => {
    const place = [0, 100, WIDTH, 200] as const;
    await render(box(place, '', redSides(place)));
    const { filled, red } = await endOf(page, effect);
    expect(red).toBe(0);
    expect(filled).toBeGreaterThan(shareOf(place) * 0.9);
  });
}
