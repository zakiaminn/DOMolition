import type { Locator, Page } from '@playwright/test';
import { css, expect, expectPaintedAt, expectSameLook, shatter, test, type Color } from './helpers';

const RED: Color = [200, 0, 0];
const GREEN: Color = [0, 160, 0];
const BLUE: Color = [0, 0, 200];

const svg = (color: Color, size: number) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}"><rect width="100%" height="100%" fill="${css(color)}"/></svg>`;
const data = (color: Color, size = 40) => `data:image/svg+xml,${encodeURIComponent(svg(color, size))}`;

/**
 * Answers `/red-40.svg`, `/blue-80.svg` and so on with a square of that colour and size.
 * Returns the names of the images that the effect has read.
 */
const serve = async (page: Page) => {
  const read: string[] = [];
  await page.route(/\/(red|green|blue)-\d+\.svg$/, (route) => {
    const name = new URL(route.request().url()).pathname.slice(1);
    const [color, size] = name.split(/[-.]/);
    if (route.request().resourceType() === 'fetch') read.push(name);
    return route.fulfill({ contentType: 'image/svg+xml', body: svg({ red: RED, green: GREEN, blue: BLUE }[color]!, Number(size)) });
  });
  return read;
};

const block = 'style="display: block"';
const picture = (sources: string, image = `<img src="/blue-40.svg" ${block}>`, style = '') =>
  `<picture style="${style}">${sources}${image}</picture>`;
const atOwnSize = (fit: string) => `style="display: block; width: 60px; height: 60px; object-fit: ${fit}"`;
/** Waits for an image that was added or changed after `render`. */
const loaded = (image: Locator) =>
  expect.poll(() => image.evaluate((node: HTMLImageElement) => node.complete && node.naturalWidth > 0)).toBe(true);
const inTarget = (html: string) => `<div id="target" style="width: 200px; height: 120px">${html}</div>`;

const looks: Record<string, string> = {
  // The page is 1280 pixels wide, and the picture that is made of the element only 200.
  '<picture> with a <source> that fits': picture('<source srcset="/red-40.svg">'),
  '<picture> with a <source> that fits by media': picture('<source media="(min-width: 1000px)" srcset="/red-40.svg">'),
  '<picture> with a <source> that fits by type': picture(
    '<source type="image/nope" srcset="/green-40.svg"><source type="image/svg+xml" srcset="/red-40.svg">'
  ),
  '<picture> with no <source> that fits': picture('<source media="(max-width: 300px)" srcset="/red-40.svg">'),
  '<picture> with several <source>s that fit': picture('<source srcset="/red-40.svg"><source srcset="/green-40.svg">'),
  '<picture> with an <img> without src': picture('<source srcset="/red-40.svg">', `<img ${block}>`),
  '<picture> with a size on the <source>': picture('<source srcset="/red-40.svg" width="60" height="50">'),
  '<picture> with a data: address': picture(`<source srcset="${data(RED)}">`),
  'lazy <picture>': picture('<source srcset="/red-40.svg">', `<img src="/blue-40.svg" loading="lazy" ${block}>`),
  // The elements without a picture of their own take part in the layout too.
  '<picture> that is a grid': picture('<source media="print" srcset="/green-40.svg"><source srcset="/red-40.svg">', undefined, 'display: grid; gap: 10px'),
  '<picture> with styles for its first child': `
    <style>picture :first-child { display: block; height: 10px; background: ${css(GREEN)} }</style>
    ${picture('<source srcset="/red-40.svg">')}`,
  '<img> with only a srcset': `<img srcset="/red-40.svg" ${block}>`,
  '<img> with src and srcset': `<img src="/blue-40.svg" srcset="/red-40.svg 1x, /green-80.svg 2x" ${block}>`,
  '<img> with widths and sizes': `<img src="/blue-40.svg" srcset="/red-40.svg 40w, /green-80.svg 80w" sizes="40px" ${block}>`,
  '<img> with only a 2x image': `<img srcset="/red-80.svg 2x" ${block}>`,
  '<img> with a data: address in srcset': `<img src="/blue-40.svg" srcset="${data(RED)}" loading="lazy" ${block}>`,
  '<img> with a data: address in src': `<img src="${data(BLUE)}" srcset="/red-40.svg 1x, /green-80.svg 2x" ${block}>`,
  'object-fit: none, with a 2x image': `<img srcset="/red-80.svg 2x" ${atOwnSize('none')}>`,
  'object-fit: none, with widths and sizes': `<img srcset="/red-80.svg 80w" sizes="40px" ${atOwnSize('none')}>`,
  'object-fit: none, with a 2x <source>': picture('<source srcset="/red-80.svg 2x">', `<img src="/blue-40.svg" ${atOwnSize('none')}>`),
  'object-fit: none, with a 2x data: address': `<img srcset="${data(RED, 80)} 2x" ${atOwnSize('none')}>`,
  'object-fit: none, with a data: address that is not encoded': picture(
    '<source media="print" srcset="/green-40.svg">',
    `<img src="data:image/svg+xml,${svg(RED, 40).replaceAll('"', "'")}" ${atOwnSize('none')}>`
  ),
  'object-fit: scale-down, with a 2x image': `<img srcset="/red-80.svg 2x" ${atOwnSize('scale-down')}>`,
  'object-fit: none, with only a src': `<img src="/red-80.svg" ${atOwnSize('none')}>`,
};

for (const deviceScaleFactor of [1, 2]) {
  test.describe(`${deviceScaleFactor}x screen`, () => {
    test.use({ deviceScaleFactor });

    for (const [name, html] of Object.entries(looks)) {
      test(`looks the same as on screen: ${name}`, async ({ render, page }) => {
        await serve(page);
        await expectSameLook(page, await render(inTarget(html)));
      });
    }
  });
}

test('looks the same as on screen: the <img> in a <picture> as the element', async ({ render, page }) => {
  await serve(page);
  await expectSameLook(page, await render(picture('<source srcset="/red-40.svg">', `<img id="target" src="/blue-40.svg" ${block}>`)));
});

test('looks the same as on screen: a <picture> as the element', async ({ render, page }) => {
  await serve(page);
  const target = await render(`<picture id="target" ${block}><source srcset="/red-40.svg"><img src="/blue-40.svg" ${block}></picture>`);
  await expectSameLook(page, target);
});

test('looks the same as on screen: a <picture> in a shadow root', async ({ render, page }) => {
  await serve(page);
  const target = await render(inTarget('<div id="host"></div>'));
  await page.locator('#host').evaluate((host, html) => {
    host.attachShadow({ mode: 'open' }).innerHTML = html;
  }, picture('<source srcset="/red-40.svg">'));
  await loaded(page.locator('#host img'));
  await expectSameLook(page, target);
});

test('looks the same as on screen: a <picture> in an iframe', async ({ render, page }) => {
  await serve(page);
  const target = await render(inTarget('<iframe style="display: block; border: 0; width: 100px; height: 60px"></iframe>'));
  await page.locator('iframe').evaluate((iframe: HTMLIFrameElement, html) => {
    iframe.contentDocument!.body.style.margin = '0';
    iframe.contentDocument!.body.innerHTML = html;
    // The effect has everything in an iframe twice, one below the other. This puts both in one place.
  }, picture('<source srcset="/red-40.svg">', undefined, 'position: absolute; top: 0; left: 0'));
  await loaded(page.frameLocator('iframe').locator('img'));
  await expectSameLook(page, target);
});

test('looks the same as on screen: a <picture> with blob: addresses', async ({ render, page }) => {
  const target = await render(inTarget(picture('<source>')));
  await target.evaluate((element, files) => {
    const [red, blue] = files.map((file) => URL.createObjectURL(new Blob([file], { type: 'image/svg+xml' })));
    element.querySelector('source')!.srcset = red;
    element.querySelector('img')!.src = blue;
  }, [svg(RED, 40), svg(BLUE, 40)]);
  await loaded(target.locator('img'));
  await expectSameLook(page, target);
});

test('reads only the image that is on screen, and only once', async ({ render, page }) => {
  const read = await serve(page);
  const target = await render(inTarget(looks['<picture> with a <source> that fits'] + looks['<picture> with no <source> that fits'].replace('blue', 'red')));
  for (let i = 0; i < 3; i++) {
    const run = await shatter(target, { shardCount: 4 });
    await expectPaintedAt(run, RED, { x: 0, y: 0, width: 40, height: 80 });
    await run.reset();
  }
  expect(read).toEqual(['red-40.svg']);
});

test('the page keeps its <picture> as it was', async ({ render, page }) => {
  await serve(page);
  const target = await render(inTarget(looks['<picture> with a <source> that fits']));
  const inside = await target.innerHTML();
  const run = await shatter(target, { shardCount: 4 });
  await run.canvas();
  expect(await target.innerHTML()).toBe(inside);
  expect(await target.locator('img').evaluate((image: HTMLImageElement) => image.currentSrc)).toContain('/red-40.svg');
});

const notShown: Record<string, string> = {
  'a <source> that fails to load': picture('<source srcset="/nope.svg">', `<img src="/red-40.svg" alt="" ${block}>`),
  'a srcset that fails to load': `<img src="/red-40.svg" srcset="/nope.svg" alt="" ${block}>`,
  'an <img> without an address': `${picture('', `<img ${block}>`)}<img srcset="" ${block}>`,
};

for (const [name, html] of Object.entries(notShown)) {
  test(`leaves out ${name}, and nothing else`, async ({ render, page }) => {
    await serve(page);
    const target = await render(inTarget(`<div style="width: 40px; height: 40px; background: ${css(BLUE)}"></div>${html}`));
    const run = await shatter(target, { shardCount: 4 });
    await expectPaintedAt(run, BLUE, { x: 0, y: 0, width: 40, height: 40 });
    expect(await run.painted(RED)).toBeNull();
  });
}

test('leaves out a <source> from another site without CORS headers', async ({ render, otherSite }) => {
  const target = await render(
    inTarget(`<div style="width: 40px; height: 40px; background: ${css(BLUE)}"></div>${picture(`<source srcset="${otherSite}/image.svg">`)}`)
  );
  const run = await shatter(target, { shardCount: 4 });
  await expectPaintedAt(run, BLUE, { x: 0, y: 0, width: 40, height: 40 });
  expect(await run.painted(GREEN)).toBeNull();
});

test('draws a <source> from another site with CORS headers', async ({ render, page }) => {
  await page.route('https://cdn.example/red.svg', (route) =>
    route.fulfill({ contentType: 'image/svg+xml', headers: { 'access-control-allow-origin': '*' }, body: svg(RED, 40) })
  );
  await expectSameLook(page, await render(inTarget(picture('<source srcset="https://cdn.example/red.svg">'))));
});

const stillLoading: Record<string, string> = {
  '<picture>': picture('<source srcset="/never.svg">'),
  'lazy <picture>': `<div style="height: 20000px"></div>${picture('<source srcset="/never.svg">', '<img src="/blue-40.svg" loading="lazy">')}`,
  '<img> with src and srcset': `<img src="/blue-40.svg" srcset="/never.svg" ${block}>`,
  '<img> with only a srcset': `<img srcset="/never.svg" ${block}>`,
};

for (const [name, html] of Object.entries(stillLoading)) {
  test(`doesn't wait for an image that is still loading: ${name}`, async ({ render, page }) => {
    await serve(page);
    // Never answered.
    await page.route('**/never.svg', () => {});
    const target = await render('<div id="target" style="width: 200px; height: 120px; overflow: hidden; background: teal"></div>');
    await target.evaluate((element, html) => void (element.innerHTML = html), html);
    const run = await shatter(target, { shardCount: 4 });
    await run.canvas();
  });
}

test("the image's own onload and onerror don't run for its copy", async ({ render, page }) => {
  await serve(page);
  const count = 'window.events = (window.events ?? 0) + 1';
  const target = await render(
    inTarget(`<img src="/blue-40.svg" srcset="${data(RED)}" onload="${count}"><img src="/blue-40.svg" srcset="/nope.svg" onerror="${count}">`)
  );
  const events = () => page.evaluate(() => (window as { events?: number }).events);
  await expect.poll(events).toBe(2);
  const run = await shatter(target, { shardCount: 4 });
  await run.canvas();
  expect(await events()).toBe(2);
});
