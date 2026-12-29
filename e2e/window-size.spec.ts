import { expect, expectSameLook, freezeWithoutCracks, shatter, test } from './helpers';

// Thin stripes from top to bottom, so any stretching shows. 4px is a whole number of pixels at every scale used here.
const STRIPES = 'width: 240px; height: 600px; background: repeating-linear-gradient(teal 0 4px, orange 4px 8px)';

test.describe('on a phone with the address bar showing', () => {
  // The size doesn't depend on it, and WebKit would use 2, which is a lot slower.
  test.use({ deviceScaleFactor: 1, viewport: { width: 400, height: 720 } });

  const elements: Record<string, [html: string, target: string]> = {
    'an element': [`<div id="target" style="${STRIPES}"></div>`, '#target'],
    'a dialog': [`<dialog id="target" style="${STRIPES}; padding: 0; border: 0; outline: 0; margin: 0; max-height: none"></dialog>`, '#target'],
    '<body>': [`<div style="${STRIPES}"></div>`, 'body'],
  };
  for (const [name, [html, selector]] of Object.entries(elements)) {
    test(`the effect plays exactly over ${name}`, async ({ render, page }) => {
      await render(html);
      // Phones count `100vh` without the address bar, so it is more than there is room for.
      await page.evaluate(() => {
        Object.defineProperty(window, 'innerHeight', { value: 640 });
        document.querySelector('dialog')?.showModal();
      });
      await expectSameLook(page, page.locator(selector));
    });
  }

  test('the rubble stays on the bottom of the window, and keeps its size', async ({ render, page }) => {
    const target = await render(`<div id="target" style="${STRIPES}"></div>`);
    await freezeWithoutCracks(page);
    await (await shatter(target)).canvas();
    const place = () => page.locator('canvas[data-domolition]').boundingBox();
    expect(await place()).toEqual({ x: 0, y: 0, width: 400, height: 720 });
    // The address bar goes away, and the phone is turned.
    await page.setViewportSize({ width: 400, height: 800 });
    await expect.poll(place).toEqual({ x: 0, y: 80, width: 400, height: 720 });
    await page.setViewportSize({ width: 800, height: 400 });
    await expect.poll(place).toEqual({ x: 0, y: -320, width: 400, height: 720 });
  });
});

// Playwright can only pretend to have a scale, and then every window has a whole number of pixels.
for (const scale of [1.25, 1.5]) {
  test(`the effect isn't stretched on a real screen with scale ${scale}`, async ({ playwright, browserName, launchOptions, channel, site }) => {
    test.skip(browserName !== 'chromium', 'Only Chromium can start with another scale');
    const browser = await playwright.chromium.launch({ ...launchOptions, channel, args: [`--force-device-scale-factor=${scale}`] });
    try {
      const page = await browser.newPage({ viewport: null, deviceScaleFactor: undefined });
      const devtools = await page.context().newCDPSession(page);
      const { windowId } = await devtools.send('Browser.getWindowForTarget');
      const parts: number[] = [];
      for (const height of [800, 801, 802, 803]) {
        await devtools.send('Browser.setWindowBounds', { windowId, bounds: { width: 900, height } });
        for (const selector of ['#target', 'body']) {
          await page.goto(site);
          await page.evaluate((style) => document.body.insertAdjacentHTML('beforeend', `<div id="target" style="${style}"></div>`), STRIPES);
          await expectSameLook(page, page.locator(selector));
        }
        parts.push(await page.evaluate(() => (window.innerHeight * window.devicePixelRatio) % 1));
      }
      expect(parts.some((part) => part > 0), 'one of the windows has to end in the middle of a pixel').toBe(true);
    } finally {
      await browser.close();
    }
  });
}
