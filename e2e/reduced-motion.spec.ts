import { expect, shatter, test } from './helpers';

const CARD = '<div id="target" style="width: 200px; height: 120px; background: teal"></div>';

test.beforeEach(({ page }) => page.emulateMedia({ reducedMotion: 'reduce' }));

test('reduced motion fades the element out instead of playing the effect', async ({ render, page }) => {
  // With a video that would need a picture otherwise.
  const target = await render(CARD.replace('></div>', '><video></video></div>'));
  const run = await shatter(target);
  await run.finished();

  await expect(target).toHaveCSS('opacity', '0');
  await expect(target).toHaveCSS('transition-property', 'opacity');
  expect(await run.completions()).toBe(1);
  // The canvas would stay until reset(), so none now means there never was one.
  await expect(page.locator('canvas[data-domolition]')).toHaveCount(0);
});

test("reducedMotion: 'ignore' plays the effect anyway", async ({ render, page }) => {
  const target = await render(CARD);
  const run = await shatter(target, { reducedMotion: 'ignore' });
  await run.canvas();
  await expect(page.locator('canvas[data-domolition]')).toHaveCount(1);
});
