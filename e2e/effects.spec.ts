import type { DestructionEffect } from '../src/shatter';
import { expect, shatter, test } from './helpers';

const EFFECTS: DestructionEffect[] = ['grid', 'glass', 'implode', 'collapse', 'slice', 'melt', 'disintegrate'];
const CARD = '<div id="target" style="width: 200px; height: 120px; margin: 40px; background: teal; color: white">Goodbye</div>';

test('every effect in the library is tested here', async ({ render, page }) => {
  await render(CARD);
  expect(await page.evaluate(() => window.DOMolition.EFFECTS)).toEqual(EFFECTS);
});

for (const effect of EFFECTS) {
  test(`${effect} plays to the end and completes once`, async ({ render, page }) => {
    const target = await render(CARD);
    const run = await shatter(target, { effect });
    await run.canvas();
    await expect(page.locator('canvas[data-domolition]')).toHaveAttribute('data-domolition', effect);
    expect(await run.completions()).toBe(0);

    await run.finished();
    // A second call would come from a later frame, so let two go by.
    await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
    expect(await run.completions()).toBe(1);

    await run.reset();
    expect(await run.completions()).toBe(1);
  });
}
