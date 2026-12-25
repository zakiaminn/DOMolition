import type { Locator } from '@playwright/test';
import { expect, shatter, test } from './helpers';

const card = (style = '') => `<div id="target" style="width: 200px; height: 120px; background: teal; ${style}"></div>`;

const inlineStyles = (target: Locator) =>
  target.evaluate(({ style }) => ({
    opacity: style.opacity,
    pointerEvents: style.pointerEvents,
    transition: style.transition,
  }));

for (const reducedMotion of ['no-preference', 'reduce'] as const) {
  for (const [name, style] of [
    ['its own inline styles', 'opacity: 0.9; pointer-events: auto; transition: color 1s'],
    ['no inline styles', ''],
  ]) {
    test(`reset() restores an element with ${name} (reduced motion: ${reducedMotion})`, async ({ render, page }) => {
      await page.emulateMedia({ reducedMotion });
      const target = await render(card(style));
      const before = await inlineStyles(target);

      const run = await shatter(target);
      if (reducedMotion === 'reduce') await run.finished();
      else await run.canvas();
      expect(await inlineStyles(target)).toMatchObject({ opacity: '0', pointerEvents: 'none' });

      await run.reset();
      expect(await inlineStyles(target)).toEqual(before);
      await expect(page.locator('canvas[data-domolition]')).toHaveCount(0);
    });
  }
}

test('triggering twice and resetting both leaves the element visible', async ({ render, page }) => {
  const target = await render(card());
  const first = await shatter(target);
  await first.canvas();
  const second = await shatter(target);

  await first.reset();
  await second.reset();
  expect(await inlineStyles(target)).toEqual({ opacity: '', pointerEvents: '', transition: '' });
  await expect(page.locator('canvas[data-domolition]')).toHaveCount(0);
});

test('triggering twice plays one effect and calls both onComplete callbacks', async ({ render, page }) => {
  const target = await render(card());
  // An effect that leaves rubble, so a second one would leave a second canvas.
  const first = await shatter(target, { effect: 'slice' });
  await first.canvas();
  const second = await shatter(target, { effect: 'slice' });

  await second.finished();
  expect(await first.completions()).toBe(1);
  expect(await second.completions()).toBe(1);
  await expect(page.locator('canvas[data-domolition]')).toHaveCount(1);
});
