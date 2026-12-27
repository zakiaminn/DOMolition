import type { Locator, Page, Route } from '@playwright/test';
import { css, expect, expectPaintedAt, expectSameLook, shatter, test, type Color } from './helpers';

const RED: Color = [200, 0, 0];
const BLUE: Color = [0, 0, 200];
/** For images in a row. */
const COLORS: Color[] = [RED, BLUE, [0, 160, 0], [200, 0, 200], [200, 120, 0], [0, 160, 200]];
const place = (index: number) => ({ x: index * 40, y: 0, width: 40, height: 40 });

const svg = (color: Color) => ({
  contentType: 'image/svg+xml',
  body: `<svg xmlns="http://www.w3.org/2000/svg" width="40" height="40"><rect width="40" height="40" fill="${css(color)}"/></svg>`,
});

/**
 * Holds back the answers to `/slow/…` until `answer()`: an image in the colour that is in the address.
 * `asked` has the addresses, and `read` those that the effect asked for.
 */
const holdBack = async (page: Page) => {
  const asked: string[] = [];
  const read: string[] = [];
  const waiting: Route[] = [];
  let isHeld = true;
  const send = (route: Route) => {
    const color = decodeURIComponent(new URL(route.request().url()).pathname.split('/')[2]);
    return route.fulfill(svg(color.split(',').map(Number) as Color)).catch(() => {});
  };
  await page.route('**/slow/**', (route) => {
    const { pathname } = new URL(route.request().url());
    asked.push(pathname);
    if (route.request().resourceType() === 'fetch') read.push(pathname);
    if (!isHeld) return send(route);
    waiting.push(route);
  });
  const answer = async () => {
    isHeld = false;
    await Promise.all(waiting.splice(0).map(send));
  };
  return { asked, read, answer };
};
const slow = (color: Color, name: string | number = '') => `/slow/${color}/${name}`;

/** Changes how fast the time limit for reading runs. At 0 it never ends. */
const setLimitSpeed = (page: Page, speed: number) =>
  page.evaluate((speed) => {
    const next = window.setTimeout;
    window.setTimeout = ((run: () => void, time: number) => {
      // It is counted in steps of 100 ms.
      if (time !== 100) return next(run, time);
      return speed ? next(run, time / speed) : 0;
    }) as typeof next;
  }, speed);

/** Not with `render`, which waits for the images. */
const fill = (element: Locator, html: string) => element.evaluate((node, html) => void (node.innerHTML = html), html);
const isLoaded = (image: Locator) =>
  expect.poll(() => image.evaluate((node: HTMLImageElement) => node.complete && node.naturalWidth > 0)).toBe(true);

const TARGET = '<div id="target" style="width: 400px; height: 300px; overflow: hidden"></div>';
const sized = 'width="40" height="40"';
const top = 'vertical-align: top';
const block = (style: string) => `<div style="width: 40px; height: 40px; ${style}"></div>`;

test('images that are still loading look the same as on screen, without waiting for them', async ({ render, page, browserName }) => {
  const { asked, read } = await holdBack(page);
  const target = await render(TARGET);
  await setLimitSpeed(page, 0);
  const next = `<img src="/image.svg" style="${top}">`;
  await fill(target, `
    <div><img src="${slow(RED, 1)}" ${sized} style="${top}">${next}</div>
    <div><img src="${slow(RED, 2)}" style="${top}; border: 5px solid; padding: 3px; background: gold">${next}</div>
    <div><img srcset="${slow(RED, 3)} 2x" style="${top}; width: 50%; height: 20px; object-fit: none">${next}</div>
    <div><picture><source srcset="${slow(RED, 4)}"><img src="${slow(RED, 5)}" ${sized} style="${top}"></picture>${next}</div>
    <div id="host"></div>
    <iframe style="display: block; position: relative; border: 0; width: 100px; height: 40px"></iframe>
    <div style="height: 20000px"></div>
    ${Array.from({ length: 20 }, (_, i) => `<img src="${slow(BLUE, `lazy-${i}`)}" loading="lazy" ${sized}>`).join('')}
    <img srcset="${slow(BLUE, 'lazy')}" loading="lazy">`);
  await target.evaluate((_, src) => {
    document.querySelector('#host')!.attachShadow({ mode: 'open' }).innerHTML = `<img src="${src}/shadow" width="40" height="20">`;
    const { body } = document.querySelector('iframe')!.contentDocument!;
    // The effect has everything in an iframe twice, one below the other. This puts both in one place.
    body.style.margin = '0';
    body.innerHTML = `<img src="${src}/iframe" width="40" height="40" style="position: absolute; left: 0; top: 0; background: gold">`;
  }, `/slow/${RED}`);
  await expect.poll(() => asked.filter((address) => !address.includes('lazy')).length).toBe(6);
  for (const image of await target.locator('img[src="/image.svg"]').all()) await isLoaded(image);

  const inside = await target.innerHTML();
  await expectSameLook(page, target);
  expect(read).toEqual([]);
  // Also not in another way, which the copy of an image could do.
  expect(asked).toHaveLength(new Set(asked).size);
  // In the tests, Chrome loads lazy images at once by itself.
  if (browserName !== 'chromium') expect(asked.filter((address) => address.includes('lazy'))).toEqual([]);
  expect(await target.innerHTML()).toBe(inside);
});

test('an image that loads another file is not left out while the old one is on screen', async ({ render, page, browserName }) => {
  const { answer } = await holdBack(page);
  const target = await render(TARGET.replace('></div>', '><img src="/image.svg?color=200,0,0" style="display: block"></div>'));
  await setLimitSpeed(page, 0);
  await target.locator('img').evaluate((image: HTMLImageElement, src) => void (image.src = src), slow(BLUE));
  const run = await shatter(target, { shardCount: 4 });
  // Only Firefox tells which one is on screen. The others wait for the new one, as long as reading can take.
  if (browserName !== 'firefox') await answer();
  await expectPaintedAt(run, browserName === 'firefox' ? RED : BLUE, place(0));
});

test('waits 3 seconds at most for everything else, and has it in the next effect', async ({ render, page }) => {
  const { answer } = await holdBack(page);
  const fonts: Route[] = [];
  await page.route('**/slow.woff2', (route) => void fonts.push(route));
  const target = await render(TARGET);
  const mask = `url('${slow(RED)}')`;
  const kinds = [
    block(`background: url('${slow(COLORS[0])}')`),
    block(`background: linear-gradient(transparent, transparent), url('${slow(COLORS[1])}')`),
    block(`background: ${css(COLORS[2])}; -webkit-mask-image: ${mask}; mask-image: ${mask}`),
    `<svg ${sized} style="display: block"><image href="${slow(COLORS[3])}" ${sized}/></svg>`,
    `<video ${sized} poster="${slow(COLORS[4])}" style="display: block"></video>`,
  ];
  await fill(target, `
    <style>@font-face { font-family: Slow; src: url('/slow.woff2') }</style>
    <div style="display: flex">${kinds.join('')}<img src="/image.svg?color=${COLORS[5]}"></div>
    <p style="font-family: Slow, serif">Text</p>`);
  await isLoaded(target.locator('img'));

  const start = Date.now();
  const first = await shatter(target, { shardCount: 4 });
  await first.canvas();
  expect(Date.now() - start).toBeGreaterThan(2500);
  await expectPaintedAt(first, COLORS[5], place(5));
  for (const index of kinds.keys()) expect(await first.painted(COLORS[index])).toBeNull();
  await first.reset();

  // Reading went on, so this one has all of them.
  await setLimitSpeed(page, 0);
  await answer();
  const second = await shatter(target, { shardCount: 4 });
  // The font is read again, and not remembered as something that can't be read. The page itself asked for it too.
  await expect.poll(() => fonts.filter((route) => route.request().resourceType() === 'fetch').length).toBe(2);
  await Promise.all(fonts.map((route) => route.fulfill({ status: 404 }).catch(() => {})));
  for (const index of [...kinds.keys(), 5]) await expectPaintedAt(second, COLORS[index], place(index));
});

const outside = (attributes: string) => `id="target" ${attributes} style="display: block; border: 0; width: 100px; height: 60px"`;
for (const [name, html] of Object.entries({
  'an iframe': `<iframe ${outside('')}></iframe>`,
  'a video': `<video ${outside(`poster="${slow(RED)}"`)}></video>`,
})) {
  test(`waits no longer than that when the element itself is ${name}`, async ({ render, page }) => {
    const { read, answer } = await holdBack(page);
    const target = await render(html);
    await setLimitSpeed(page, 10);
    await target.evaluate((element, src) => {
      const body = (element as HTMLIFrameElement).contentDocument?.body;
      if (body) body.innerHTML = `<div style="position: absolute; inset: 0; background: url('${src}')"></div>`;
    }, slow(RED));
    const first = await shatter(target, { shardCount: 4 });
    await first.canvas();
    expect(await first.painted(RED)).toBeNull();
    await first.reset();
    await answer();
    const second = await shatter(target, { shardCount: 4 });
    expect((await second.painted(RED))?.filled).toBeGreaterThan(0.75);
    expect(read).toHaveLength(1);
  });
}

test('draws a poster on a page that forbids to read data: addresses', async ({ render, page }) => {
  await page.route(/\/$/, async (route) => {
    const response = await route.fetch();
    await route.fulfill({ response, headers: { ...response.headers(), 'content-security-policy': "connect-src 'self'" } });
  });
  const target = await render(TARGET.replace('></div>', `><video ${sized} poster="/image.svg" style="display: block"></video></div>`));
  await expectPaintedAt(await shatter(target, { shardCount: 4 }), [0, 160, 0], place(0));
});

test('reset() while it waits, another effect meanwhile, and two elements with the same slow image', async ({ render, page }) => {
  const { read, answer } = await holdBack(page);
  const target = await render(`
    <div id="target" style="width: 40px; height: 40px"></div>
    <div id="other" style="width: 40px; height: 40px"></div>`);
  const other = page.locator('#other');
  await setLimitSpeed(page, 0);
  for (const element of [target, other]) {
    await element.evaluate((node, src) => void ((node as HTMLElement).style.background = `url('${src}')`), slow(RED));
  }
  const first = await shatter(target, { shardCount: 4 });
  await expect.poll(() => read.length).toBe(1);
  await first.reset();
  await first.finished();
  const second = await shatter(target, { shardCount: 4 });
  const third = await shatter(other, { shardCount: 4 });
  await expect(target).toHaveCSS('opacity', '1');
  await answer();
  for (const run of [second, third]) expect(await run.painted(RED)).not.toBeNull();
  await expect(target).toHaveCSS('opacity', '0');
  // None for the first one.
  await expect(page.locator('canvas[data-domolition]')).toHaveCount(2);
  expect(read).toHaveLength(1);
});

test("an effect right after reset() doesn't wait for images that are still loading either", async ({ render, page }) => {
  await holdBack(page);
  const target = await render(TARGET);
  await setLimitSpeed(page, 0);
  await fill(target, `<img src="${slow(RED)}" ${sized}>`);
  // In one go, so both start on the same element at the same time.
  await target.evaluate((node: HTMLElement) => {
    window.DOMolition.shatter(node, { effect: 'glass' }).reset();
    window.DOMolition.shatter(node, { effect: 'glass' });
  });
  await expect(page.locator('canvas[data-domolition]')).toHaveCount(1);
});

test('images that are on screen are in the picture, however they came there', async ({ render, page }) => {
  // The page can't keep these, so reading them again takes a while.
  await page.route('**/no-store/**', async (route) => {
    if (route.request().resourceType() === 'fetch') await new Promise((resolve) => setTimeout(resolve, 700));
    const color = new URL(route.request().url()).pathname.split('/')[2];
    await route.fulfill({ ...svg(decodeURIComponent(color).split(',').map(Number) as Color), headers: { 'cache-control': 'no-store' } });
  });
  const target = await render(TARGET);
  await setLimitSpeed(page, 0);
  const kinds = ['<img>', 'lazy', 'removed and put back', 'new Image()', 'data:', 'blob:'];
  await target.evaluate(async (element, addresses) => {
    element.style.display = 'flex';
    for (const [kind, address] of addresses) {
      const image = new Image(40, 40);
      if (kind === 'lazy') image.loading = 'lazy';
      let src = address;
      if (kind === 'data:') src = `data:image/svg+xml,${encodeURIComponent(await (await fetch(address)).text())}`;
      if (kind === 'blob:') src = URL.createObjectURL(await (await fetch(address)).blob());
      const loaded = new Promise((resolve) => (image.onload = resolve));
      if (kind !== 'new Image()') element.append(image);
      image.src = src;
      await loaded;
      if (kind === 'removed and put back') image.remove();
      element.append(image);
    }
  }, kinds.map((kind, index) => [kind, `/no-store/${COLORS[index]}`]));
  const run = await shatter(target, { shardCount: 4 });
  for (const index of kinds.keys()) await expectPaintedAt(run, COLORS[index], place(index));
});
