import type { Page } from '@playwright/test';
import { css, expect, expectPaintedAt, imageIn, shatter, test, type Color } from './helpers';

const RED: Color = [200, 0, 0];
const BLUE: Color = [0, 0, 200];

type Answer = { status?: number; contentType?: string; body: string } | 'dropped';
const image = (color: Color | 'none'): Answer => ({
  contentType: 'image/svg+xml',
  body: `<svg xmlns="http://www.w3.org/2000/svg" width="40" height="40">
    <rect width="40" height="40" fill="${color === 'none' ? color : css(color)}"/>
  </svg>`,
});
// An error page is no image, whatever its address looks like.
const errorPage = (status: number): Answer => ({ status, contentType: 'text/html', body: '<h1>Sorry</h1>' });

/**
 * Answers requests for `path`. The page itself always gets the image. The effect, which reads it
 * again, gets the answers in `reads` one by one, and then the image. Returns the paths it has read.
 */
const serve = async (page: Page, path: string, color: Color | 'none', ...reads: Answer[]) => {
  const read: string[] = [];
  await page.route(`**${path}`, (route) => {
    let answer = image(color);
    if (route.request().resourceType() === 'fetch') {
      read.push(new URL(route.request().url()).pathname);
      answer = reads.shift() ?? answer;
    }
    return answer === 'dropped' ? route.abort() : route.fulfill(answer);
  });
  return read;
};

const block = (style: string) => `<div style="width: 40px; height: 40px; ${style}"></div>`;
const drawing = (inside: string) => `<svg width="40" height="40" style="display: block">${inside}</svg>`;

/** Every way to show an image, all 40 by 40. */
const kinds: Record<string, (src: string) => string> = {
  '<img>': (src) => `<img src="${src}" style="display: block">`,
  'lazy <img>': (src) => `<img src="${src}" loading="lazy" style="display: block">`,
  '<img> with srcset': (src) => `<img src="${src}" srcset="${src} 1x, ${src} 2x" width="40" height="40" style="display: block">`,
  background: (src) => block(`background: linear-gradient(transparent, transparent), url('${src}')`),
  mask: (src) => block(`background: ${css(RED)}; -webkit-mask-image: url('${src}'); mask-image: url('${src}')`),
  'image in an SVG': (src) => drawing(`<image href="${src}" width="40" height="40"/>`),
  'image in an SVG with xlink:href': (src) => drawing(`<image xlink:href="${src}" width="40" height="40"/>`),
};

const inTarget = (html: string, style = '') => `<div id="target" style="width: 120px; height: 40px; ${style}">${html}</div>`;
const square = { x: 0, y: 0, width: 40, height: 40 };

for (const [name, show] of Object.entries(kinds)) {
  test(`${name}: drawn in the next effect after it could not be read once`, async ({ render, page }) => {
    const read = await serve(page, '/flaky.svg', RED, errorPage(500));
    const target = await render(inTarget(show('/flaky.svg'), `background: ${css(BLUE)}`));

    const first = await shatter(target, { shardCount: 4 });
    // Left out, but the rest is there.
    await expectPaintedAt(first, BLUE, { x: 0, y: 0, width: 120, height: 40 });
    expect(await first.painted(RED)).toBeNull();
    await first.reset();

    const second = await shatter(target, { shardCount: 4 });
    await expectPaintedAt(second, RED, square);
    await second.reset();

    // Once it is read, it is remembered.
    const third = await shatter(target, { shardCount: 4 });
    await expectPaintedAt(third, RED, square);
    expect(read).toHaveLength(2);
  });

  test(`${name}: not mixed up when the address has the letters of a font type in it`, async ({ render, page }) => {
    // "geotag" has "eot" in it. The first image is empty, so the second one can't be drawn as that.
    await serve(page, '/geotag/a/1.svg', 'none');
    await serve(page, '/geotag/b/1.svg', RED);
    // One inside the other, so they are not read at the same time.
    const target = await render(inTarget(show('/geotag/b/1.svg'), "background-image: url('/geotag/a/1.svg')"));
    await expectPaintedAt(await shatter(target, { shardCount: 4 }), RED, square);
  });
}

const failures: Record<string, Answer> = {
  'a 404': errorPage(404),
  'a dropped connection': 'dropped',
  'a login page instead of the image': errorPage(200),
};

for (const [name, answer] of Object.entries(failures)) {
  test(`draws an image in the next effect after ${name}`, async ({ render, page }) => {
    await serve(page, '/flaky.png', RED, answer);
    const target = await render(inTarget(kinds['<img>']('/flaky.png'), `background: ${css(BLUE)}`));
    const first = await shatter(target, { shardCount: 4 });
    await expectPaintedAt(first, BLUE, { x: 0, y: 0, width: 120, height: 40 });
    await first.reset();
    await expectPaintedAt(await shatter(target, { shardCount: 4 }), RED, square);
  });
}

test('draws the image in an SVG part from elsewhere on the page', async ({ render, page }) => {
  await serve(page, '/flaky.svg', RED, errorPage(500));
  const target = await render(`
    <svg style="display: none"><symbol id="photo">${kinds['image in an SVG']('/flaky.svg')}</symbol></svg>
    ${inTarget(drawing('<use href="#photo"/>'), `background: ${css(BLUE)}`)}`);
  const first = await shatter(target, { shardCount: 4 });
  await expectPaintedAt(first, BLUE, { x: 0, y: 0, width: 120, height: 40 });
  await first.reset();
  await expectPaintedAt(await shatter(target, { shardCount: 4 }), RED, square);
});

test('draws the right image in an SVG when the same relative address means another file', async ({ render, page }) => {
  await serve(page, '/red/photo.svg', RED);
  await serve(page, '/blue/photo.svg', BLUE);
  const target = await render(inTarget(kinds['image in an SVG']('/red/photo.svg')));
  for (const [path, color] of [['/red/', RED], ['/blue/', BLUE]] as const) {
    // As when a single-page app goes to another page.
    await page.evaluate((path) => {
      history.pushState(null, '', path);
      document.querySelector('image')!.setAttribute('href', 'photo.svg');
    }, path);
    const run = await shatter(target, { shardCount: 4 });
    await expectPaintedAt(run, color, square);
    await run.reset();
  }
});

test('reads an image once, however often it is shown', async ({ render, page }) => {
  const read = await serve(page, '/photo.svg', RED);
  const target = await render(inTarget(Object.values(kinds).map((show) => show('/photo.svg')).join('')));
  for (let i = 0; i < 3; i++) {
    const run = await shatter(target, { shardCount: 4 });
    await run.canvas();
    await run.reset();
  }
  expect(read).toEqual(['/photo.svg']);
});

test('forgets the images used longest ago when they get too big to keep', async ({ render, page }) => {
  const target = await render(inTarget(''));
  await page.evaluate(() => {
    // A pixel with 15 MB behind it that nothing looks at. Three of these are over the limit.
    const pixel = atob('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7');
    const parts = [Uint8Array.from(pixel, (letter) => letter.charCodeAt(0)), new Uint8Array(15_000_000)];
    const images = ['a', 'b', 'c'].map((name) => [name, URL.createObjectURL(new Blob(parts, { type: 'image/gif' }))]);
    const read: string[] = [];
    const { fetch } = window;
    window.fetch = (...request) => {
      read.push(images.find(([, address]) => address === request[0])![0]);
      return fetch(...request);
    };
    Object.assign(window, { images: Object.fromEntries(images), read });
  });
  type Test = { images: Record<string, string>; read: string[] };
  for (const name of ['a', 'b', 'a', 'c', 'a', 'b']) {
    await target.evaluate((element, name) => {
      element.style.backgroundImage = `url('${(window as unknown as Test).images[name]}')`;
    }, name);
    const run = await shatter(target, { shardCount: 4 });
    await run.canvas();
    await run.reset();
  }
  // Only `b` was forgotten, when `c` came: `a` was used after it.
  expect(await page.evaluate(() => (window as unknown as Test).read)).toEqual(['a', 'b', 'c', 'b']);
});

test("an image's own onload and onerror don't run for its copy", async ({ render, page }) => {
  await serve(page, '/flaky.svg', RED, errorPage(500));
  const count = 'window.events = (window.events ?? 0) + 1';
  const target = await render(`
    ${inTarget(`<img src="${imageIn(BLUE)}" onload="${count}"><img src="/flaky.svg" onload="${count}" onerror="${count}">`)}`);
  const events = () => page.evaluate(() => (window as { events?: number }).events);
  await expect.poll(events).toBe(2);
  const run = await shatter(target, { shardCount: 4 });
  await run.canvas();
  expect(await events()).toBe(2);
});
