import { expect, expectSameLook, shatter, test } from './helpers';

const targets: Record<string, string> = {
  'with a size': '<svg id="target" width="200" height="120" style="background: teal"><rect x="10" y="10" width="50" height="50" fill="orange"/></svg>',
  'with padding, a border, a margin and styles':
    `<style>#target { width: 150px; margin: 20px; padding: 10px; border: 5px solid blue; background: teal } .shape { fill: orange }</style>
     <svg id="target" viewBox="0 0 15 10"><rect class="shape" x="1" y="1" width="5" height="5"/></svg>`,
  // It would stand on the bottom of the first line, if there was one.
  'smaller than a line of text':
    '<div style="font-size: 0; line-height: 0"><svg id="target" width="10" height="10"><rect width="10" height="10" fill="orange"/></svg></div>',
  'sized by a flexbox':
    '<div style="display: flex; width: 300px; height: 100px"><svg id="target" viewBox="0 0 10 10" style="flex: 1; background: teal"><rect width="5" height="5" fill="orange"/></svg></div>',
  'that is scaled':
    '<svg id="target" width="50" height="50" style="transform: scale(2); transform-origin: 0 0; background: teal"><rect x="10" y="10" width="20" height="20" fill="orange"/></svg>',
  'that uses icons and a gradient from elsewhere':
    `<svg width="0" height="0" style="position: absolute"><symbol id="icon"><rect fill="currentColor" width="30" height="30"/></symbol>
      <linearGradient id="gradient"><stop stop-color="lime"/></linearGradient></svg>
     <svg id="target" width="200" height="120" color="orange"><use href="#icon"/><use xlink:href="#icon" x="40"/><rect x="90" width="30" height="30" fill="url(#gradient)"/></svg>`,
};

for (const [name, html] of Object.entries(targets)) {
  test(`looks the same as on screen: an SVG by itself ${name}`, async ({ render, page }) => {
    await expectSameLook(page, await render(html));
  });
}

for (const selector of ['rect', 'svg']) {
  test(`refuses a part of an SVG and leaves it alone: ${selector}`, async ({ render, page }) => {
    await render('<svg id="target" width="200" height="120"><rect width="50" height="50"/><svg width="50" height="50"></svg></svg>');
    const part = page.locator(`#target ${selector}`);
    // This effect would hide it and draw nothing.
    const run = await shatter(part, { effect: 'grid' });
    await expect(run.finished()).rejects.toThrow(/inside an <svg>/);
    await expect(run.gone()).rejects.toThrow(/inside an <svg>/);
    await expect(part).toHaveCSS('opacity', '1');
    await expect(page.locator('canvas[data-domolition]')).toHaveCount(0);
  });
}

for (const reducedMotion of ['no-preference', 'reduce'] as const) {
  test(`reset() puts an SVG back, and until then nothing in it can be focused (reduced motion: ${reducedMotion})`, async ({ render, page }) => {
    await page.emulateMedia({ reducedMotion });
    const target = await render('<svg id="target" width="50" height="50" style="opacity: 0.9;"><g tabindex="0"><rect width="50" height="50"/></g></svg>');
    const canFocus = () =>
      target.locator('g').evaluate((shape) => {
        (shape as SVGGElement).focus();
        return document.activeElement === shape;
      });
    const before = await target.evaluate((svg) => svg.outerHTML);
    expect(await canFocus()).toBe(true);

    const run = await shatter(target);
    if (reducedMotion === 'reduce') await run.finished();
    else await run.canvas();
    await expect(target).toHaveCSS('opacity', '0');
    await expect.poll(canFocus).toBe(false);

    await run.reset();
    expect(await target.evaluate((svg) => svg.outerHTML)).toBe(before);
    expect(await canFocus()).toBe(true);
  });
}
