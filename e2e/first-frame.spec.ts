import type { DestructionEffect } from '../src/shatter';
import { expect, test } from './helpers';

const EFFECTS: DestructionEffect[] = ['grid', 'glass', 'implode', 'collapse', 'slice', 'melt', 'disintegrate'];
const STYLE = 'width: 400px; height: 240px; margin: 40px; background: teal';
const CARD = `<div id="target" style="${STYLE}"></div>`;
const SVG = `<svg id="target" style="${STYLE}"></svg>`;

for (const [effect, name, html] of EFFECTS.flatMap((effect) => [[effect, 'element', CARD], [effect, '<svg>', SVG]] as const)) {
  test(`${effect} is on the canvas in the first frame without the ${name}`, async ({ render }) => {
    const target = await render(html);
    const painted = await target.evaluate(async (element, effect) => {
      // How much of the element's place is painted on the canvas, from 0 to 1.
      const look = () => {
        const canvas = document.querySelector<HTMLCanvasElement>('canvas[data-domolition]');
        if (!canvas) return 0;
        const scale = canvas.width / window.innerWidth;
        const { left, top, width, height } = element.getBoundingClientRect();
        const { data } = canvas.getContext('2d')!.getImageData(left * scale, top * scale, width * scale, height * scale);
        return data.filter((value, i) => i % 4 === 3 && value > 127).length / (data.length / 4);
      };

      // Callbacks run in the order they were asked for. This one always asks first, so it runs
      // before the effect draws its next frame, and sees what the last one left on the screen.
      // That holds on a slow machine too: no frame can slip by in between.
      const firstFrame = new Promise<number>((resolve) => {
        const watch = () => {
          requestAnimationFrame(watch);
          if (getComputedStyle(element).opacity === '0') resolve(look());
        };
        requestAnimationFrame(watch);
      });

      const { finished } = window.DOMolition.shatter(element as HTMLElement | SVGSVGElement, { effect });
      // Rejects with the real reason if the capture fails.
      return Promise.race([firstFrame, finished.then(() => 'finished without a frame')]);
    }, effect);

    // Not all of it: `grid` and `implode` turn their pieces at once, which leaves gaps.
    expect(painted).toBeGreaterThan(0.5);
  });
}

test('an effect that cannot draw gives the element back', async ({ render, page }) => {
  const target = await render(CARD);
  const outcomes = await target.evaluate((element) => {
    CanvasRenderingContext2D.prototype.clearRect = () => {
      throw new Error('Cannot draw');
    };
    const uncaught = new Promise<string>((resolve) => window.addEventListener('error', () => resolve('not caught')));
    const { gone, finished } = window.DOMolition.shatter(element as HTMLElement, { effect: 'grid' });
    return Promise.all(
      [gone, finished].map((promise) => Promise.race([uncaught, promise.then(() => 'resolved', (error: Error) => error.message)]))
    );
  });
  expect(outcomes).toEqual(['Cannot draw', 'Cannot draw']);
  await expect(target).toHaveCSS('opacity', '1');
  expect(await target.evaluate((element) => (element as HTMLElement).inert)).toBe(false);
  await expect(page.locator('canvas[data-domolition]')).toHaveCount(0);
});
