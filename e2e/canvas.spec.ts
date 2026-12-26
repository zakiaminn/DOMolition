import type { Locator } from '@playwright/test';
import type { DestructionEffect } from '../src/shatter';
import { expect, shatter, test } from './helpers';

const CARD = '<div id="target" style="width: 200px; height: 120px; margin: 40px; background: teal"></div>';

// Counts the canvases inside the page, at the very moment the effect reports it is over.
const canvasesWhenOver = (target: Locator, effect: DestructionEffect) =>
  target.evaluate(async (element, effect) => {
    const count = () => document.querySelectorAll('canvas[data-domolition]').length;
    let onComplete: number | undefined;
    const { finished } = window.DOMolition.shatter(element as HTMLElement, { effect, onComplete: () => void (onComplete = count()) });
    await finished;
    return { onComplete, finished: count() };
  }, effect);

for (const effect of ['implode', 'melt', 'disintegrate'] as const) {
  test(`${effect} removes its canvas when it is over`, async ({ render, page }) => {
    const target = await render(CARD);
    expect(await canvasesWhenOver(target, effect)).toEqual({ onComplete: 0, finished: 0 });
    // Only the canvas goes. The element stays hidden until reset().
    await expect(target).toHaveCSS('opacity', '0');
    expect(await target.evaluate((element) => (element as HTMLElement).inert)).toBe(true);

    // A late call gets the finished run back, and can still reset it.
    const late = await shatter(target, { effect });
    await late.finished();
    await expect.poll(late.completions).toBe(1);
    await expect(page.locator('canvas[data-domolition]')).toHaveCount(0);
    await late.reset();
    await expect(target).toHaveCSS('opacity', '1');
  });
}

for (const effect of ['grid', 'glass', 'collapse', 'slice'] as const) {
  test(`${effect} keeps its rubble until reset()`, async ({ render, page }) => {
    const target = await render(CARD);
    const run = await shatter(target, { effect });
    await run.finished();
    // Longer than a fade takes.
    await page.waitForTimeout(600);
    const canvas = page.locator('canvas[data-domolition]');
    await expect(canvas).toHaveCount(1);
    await expect(canvas).toHaveCSS('opacity', '1');

    await run.reset();
    await expect(canvas).toHaveCount(0);
  });
}

test('clearRubbleAfter removes the rubble', async ({ render, page }) => {
  const target = await render(CARD);
  const run = await shatter(target, { effect: 'slice', clearRubbleAfter: 100 });
  await run.finished();
  await expect(page.locator('canvas[data-domolition]')).toHaveCount(0);
  await expect(target).toHaveCSS('opacity', '0');
});

test('an effect cut off by the time limit fades out before its canvas goes', async ({ render }) => {
  // So tall that implode still has pieces on screen after 9 seconds.
  const target = await render(
    '<div id="target" style="position: absolute; top: -1440px; width: 200px; height: 3600px; background: teal"></div>'
  );
  const removed = await target.evaluate(async (element) => {
    const opacity = new Promise<string>((resolve) => {
      new MutationObserver((records) => {
        for (const node of records.flatMap((record) => [...record.removedNodes])) {
          if (node instanceof HTMLCanvasElement && node.dataset.domolition) resolve(node.style.opacity);
        }
      }).observe(document.body, { childList: true });
    });
    await window.DOMolition.shatter(element as HTMLElement, { effect: 'implode' }).finished;
    const left = document.querySelectorAll('canvas[data-domolition]').length;
    return { left, opacity: left ? null : await opacity };
  });
  expect(removed).toEqual({ left: 0, opacity: '0' });
});
