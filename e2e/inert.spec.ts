import type { Locator } from '@playwright/test';
import { expect, shatter, test } from './helpers';

const card = (attribute = '') =>
  `<div id="target" ${attribute} style="width: 200px; height: 120px; background: teal"><button>Delete</button></div>`;

// Calls focus() instead of pressing Tab, because WebKit doesn't tab to buttons by default.
const canFocusButton = (target: Locator) =>
  target.locator('button').evaluate((button) => {
    button.focus();
    return document.activeElement === button;
  });

for (const reducedMotion of ['no-preference', 'reduce'] as const) {
  test(`a button inside can't be focused until reset() (reduced motion: ${reducedMotion})`, async ({ render, page }) => {
    await page.emulateMedia({ reducedMotion });
    const target = await render(card());
    expect(await canFocusButton(target)).toBe(true);

    const run = await shatter(target);
    // The reduced-motion fade hides the element straight away, so there is nothing to wait for.
    if (reducedMotion === 'no-preference') await run.canvas();
    // The button still has the focus from above. Browsers take it away a frame later, not at once.
    await expect.poll(() => canFocusButton(target)).toBe(false);

    await run.reset();
    expect(await canFocusButton(target)).toBe(true);
  });

  test(`an element that was already inert stays inert after reset() (reduced motion: ${reducedMotion})`, async ({ render, page }) => {
    await page.emulateMedia({ reducedMotion });
    const target = await render(card('inert'));

    const run = await shatter(target);
    if (reducedMotion === 'no-preference') await run.canvas();
    expect(await canFocusButton(target)).toBe(false);

    await run.reset();
    expect(await canFocusButton(target)).toBe(false);
  });
}

test('a button inside can still be focused while the picture is taken', async ({ render }) => {
  const target = await render(card());
  // In one go, so the capture can't be over yet.
  const focused = await target.evaluate((element) => {
    window.DOMolition.shatter(element as HTMLElement);
    const button = element.querySelector('button')!;
    button.focus();
    return document.activeElement === button;
  });
  expect(focused).toBe(true);
});
