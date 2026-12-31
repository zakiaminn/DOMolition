import type { Page } from '@playwright/test';
import { expect, shatter, test } from './helpers';

const [WIDTH, HEIGHT] = [1280, 720];
const PHONE = { width: 390, height: 844 };
test.use({ viewport: { width: WIDTH, height: HEIGHT } });

const box = (left: number, top: number, width: number, height: number, style = '') =>
  `<div id="target" style="position: absolute; left: ${left}px; top: ${top}px; width: ${width}px; height: ${height}px; background: teal; ${style}"></div>`;

/** Plays an effect to the end. Returns how much of the window is covered with rubble then (0 to 1), and where it lies. */
const heapOf = async (page: Page, effect: 'glass' | 'grid', selector = '#target') => {
  // The same random numbers every time, so it always breaks the same way.
  await page.evaluate(() => {
    let seed = 1;
    Math.random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  });
  const run = await shatter(page.locator(selector), { effect });
  await run.finished();
  return page.evaluate(() => {
    const canvas = document.querySelector<HTMLCanvasElement>('canvas[data-domolition]')!;
    const { data, width, height } = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height);
    const scale = height / window.innerHeight;
    let [count, top, bottom] = [0, Infinity, -Infinity];
    for (let i = 0; i < data.length; i += 4) {
      if (data[i + 3] < 128) continue;
      const y = Math.floor(i / 4 / width) / scale;
      count++;
      top = Math.min(top, y);
      bottom = Math.max(bottom, y);
    }
    return { filled: count / (width * height), top, bottom };
  });
};

for (const effect of ['glass', 'grid'] as const) {
  for (const [name, [left, top, width, height], viewport] of [
    ['an element as big as the window', [0, 0, WIDTH, HEIGHT]],
    ['an element as big as the window of a phone', [0, 0, PHONE.width, PHONE.height], PHONE],
    ['the end of a very high element', [240, HEIGHT - 3000, 800, 3000]],
    ['a bar at the bottom', [0, HEIGHT - 110, WIDTH, 110]],
    ['a sheet at the bottom', [0, HEIGHT - 324, WIDTH, 324]],
    ['a sheet at the bottom of a phone', [0, PHONE.height - 380, PHONE.width, 380], PHONE],
    ['a sheet at the bottom of a phone with a small gap around it', [16, PHONE.height - 396, PHONE.width - 32, 380], PHONE],
  ] as const) {
    test(`${effect} drops ${name} out of view`, async ({ render, page }) => {
      if (viewport) await page.setViewportSize(viewport);
      await render(box(left, top, width, height));
      expect((await heapOf(page, effect)).filled).toBe(0);
    });
  }

  test(`${effect} drops <body> out of view`, async ({ render, page }) => {
    await render('<div style="height: 100vh; background: teal"></div>');
    expect((await heapOf(page, effect, 'body')).filled).toBe(0);
  });

  test(`${effect} sinks a part of the heap when the element covers a little more than half of the window`, async ({ render, page }) => {
    await render(box(256, 0, 768, HEIGHT));
    const heap = await heapOf(page, effect);
    // The element covers 60%. Something is left to see, but not where most of it was.
    expect(heap.filled).toBeGreaterThan(0.1);
    expect(heap.filled).toBeLessThan(0.35);
    expect(heap.bottom).toBeGreaterThan(HEIGHT - 10);
    expect(heap.top).toBeGreaterThan(HEIGHT * 0.4);
  });

  // They cover 45% and 25% of the window. Higher up there would be room for all of it.
  for (const [name, [left, top, width, height]] of [
    ['a sheet with a little room below', [0, 266, WIDTH, 324]],
    ['a card at the bottom that is a little wider than half of the window', [288, HEIGHT - 324, 704, 324]],
  ] as const) {
    test(`${effect} sinks a part of the heap of ${name}`, async ({ render, page }) => {
      await render(box(left, top, width, height));
      const heap = await heapOf(page, effect);
      expect(heap.filled).toBeGreaterThan(0.02);
      expect(heap.filled).toBeLessThan(((width * height) / (WIDTH * HEIGHT)) * 0.7);
      expect(heap.bottom).toBeGreaterThan(HEIGHT - 10);
    });
  }

  // Here the heap stays below the middle of the element and of the window, so all of it stays in view.
  for (const [name, [left, top, width, height], style] of [
    ['a card', [480, 200, 320, 240]],
    ['a high card with a little room below', [340, 40, 600, 640]],
    ['a sidebar as high as the window', [0, 0, 240, HEIGHT]],
    ['an element that covers almost half of the window', [333, 0, 614, HEIGHT]],
    ['a card in a bottom corner', [WIDTH - 336, HEIGHT - 256, 320, 240]],
    ['a card at the bottom that is almost half as wide as the window', [340, HEIGHT - 240, 600, 240]],
    ['a bar with just enough room below', [0, 340, WIDTH, 250]],
    ['a bar at the top', [0, 0, WIDTH, 250]],
    // The box around it covers more than half of the window.
    ['a turned element', [290, 160, 700, 400], 'rotate: 30deg'],
  ] as const) {
    test(`${effect} leaves the whole heap of ${name} in view`, async ({ render, page }) => {
      await render(box(left, top, width, height, style));
      const heap = await heapOf(page, effect);
      expect(heap.filled).toBeGreaterThan(((width * height) / (WIDTH * HEIGHT)) * 0.95);
      expect(heap.bottom).toBeGreaterThan(HEIGHT - 10);
    });
  }
}
