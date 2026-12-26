import type { Locator } from '@playwright/test';
import { expect, shatter, test } from './helpers';

const [WIDTH, HEIGHT] = [1280, 720];
test.use({ viewport: { width: WIDTH, height: HEIGHT } });

// With `Math.random` stuck on one number, the cut is always the same. Three quite different ones.
const CUTS = [0.1, 0.4, 0.6];

/** Slices the element and follows its colour (teal) on the canvas. Good to about 4px. */
const slice = async (element: Locator, cut: number) => {
  await element.evaluate((_, cut) => void (Math.random = () => cut), cut);
  const run = await shatter(element, { effect: 'slice' });
  await run.canvas();
  // One watcher in the page, so no frame is lost on the way to the test.
  const watcher = await element.page().evaluateHandle(() => {
    const picture = document.querySelector<HTMLCanvasElement>('canvas[data-domolition]')!;
    const small = document.createElement('canvas');
    small.width = window.innerWidth / 4;
    small.height = window.innerHeight / 4;
    const ctx = small.getContext('2d', { willReadFrequently: true })!;
    const look = () => {
      ctx.clearRect(0, 0, small.width, small.height);
      ctx.drawImage(picture, 0, 0, small.width, small.height);
      const { data, width } = ctx.getImageData(0, 0, small.width, small.height);
      const box = { top: Infinity, right: -Infinity, bottom: -Infinity };
      for (let i = 0; i < data.length; i += 4) {
        const isTeal = data[i] < 20 && Math.abs(data[i + 1] - 128) < 20 && Math.abs(data[i + 2] - 128) < 20;
        if (!isTeal || data[i + 3] < 250) continue;
        const y = Math.floor(i / 4 / width) * 4;
        box.top = Math.min(box.top, y);
        box.bottom = Math.max(box.bottom, y + 4);
        box.right = Math.max(box.right, ((i / 4) % width) * 4 + 4);
      }
      return box.bottom < 0 ? null : box;
    };
    const watcher = { look, highest: Infinity };
    const watch = () => {
      watcher.highest = Math.min(watcher.highest, look()?.top ?? Infinity);
      requestAnimationFrame(watch);
    };
    watch();
    return watcher;
  });
  const look = () => watcher.evaluate(({ look }) => look());

  await run.gone();
  const parted = await look();
  await run.finished();
  return { parted, end: await look(), highest: await watcher.evaluate(({ highest }) => highest) };
};

const box = (left: number, top: number, width: number, height: number) =>
  `<div id="target" style="position: absolute; left: ${left}px; top: ${top}px; width: ${width}px; height: ${height}px; background: teal"></div>`;

for (const cut of CUTS) {
  for (const [name, left, width] of [['an element', 290, 700], ['an element as wide as the window', 0, WIDTH]] as const) {
    test(`slice drops ${name} that runs past the bottom out of view (cut ${cut})`, async ({ render }) => {
      const { highest, end } = await slice(await render(box(left, 200, width, 700)), cut);
      expect(highest).toBeGreaterThan(200 - 30);
      expect(end).toBeNull();
    });
  }

  test(`slice does not throw up an element just above the bottom (cut ${cut})`, async ({ render }) => {
    const { highest, end } = await slice(await render(box(290, 200, 700, HEIGHT - 200 - 10)), cut);
    expect(highest).toBeGreaterThan(200 - 30);
    // It fits, so its halves still end up lying on the bottom edge.
    expect(end!.bottom).toBeGreaterThan(HEIGHT - 10);
  });

  test(`slice drops the halves of a turned element onto the bottom (cut ${cut})`, async ({ render }) => {
    const target = await render(box(440, 200, 400, 200));
    await target.evaluate((element) => void (element.style.rotate = '25deg'));
    const { end } = await slice(target, cut);
    // They lie on their own edges, and not on the empty corners of the picture.
    expect(end!.bottom).toBeGreaterThan(HEIGHT - 10);
    expect(end!.top).toBeGreaterThan(HEIGHT - 200 - 10);
  });

  test(`slice does not push an element in from the side (cut ${cut})`, async ({ render }) => {
    const { parted } = await slice(await render(box(-300, 100, 600, 200)), cut);
    // Parting and turning moves the edge by less than 80px. The wall used to add hundreds.
    expect(Math.abs(parted!.right - 300)).toBeLessThan(120);
  });
}
