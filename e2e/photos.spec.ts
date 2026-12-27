import type { Locator, Page } from '@playwright/test';
import { css, expect, expectPaintedAt, freezeWithoutCracks, shatter, test, type Color } from './helpers';

const RED: Color = [200, 0, 0];
const BLUE: Color = [0, 0, 200];

// 1000 by 800, in the same red. Not every browser can make a WebP.
const WEBP = 'UklGRhwAAABXRUJQVlA4TA8AAAAv58PHAAcQRY7+ByKi/wEA';

type Photo = { width: number; height: number; type?: 'jpeg' | 'png' | 'webp'; clear?: 'right half' | 'all' };
const PHOTO: Photo = { width: 1600, height: 1200 };

let count = 0;
/**
 * Serves a red photo and returns its address. WebKit remembers what it has drawn, also from other tests, so there
 * is something new at the end of the file every time. Browsers don't look at that part.
 */
const serve = async (page: Page, { width, height, type = 'jpeg', clear }: Photo) => {
  const base64 = type === 'webp' ? WEBP : await page.evaluate(
    ([color, { width, height, type, clear }]) => {
      const canvas = document.createElement('canvas');
      Object.assign(canvas, { width, height });
      const ctx = canvas.getContext('2d')!;
      ctx.fillStyle = color;
      if (clear !== 'all') ctx.fillRect(0, 0, clear ? width / 2 : width, height);
      return canvas.toDataURL(`image/${type}`).split(',')[1];
    },
    [css(RED), { width, height, type, clear }] as const
  );
  const path = `/photo-${count++}`;
  const body = Buffer.concat([Buffer.from(base64, 'base64'), Buffer.from(`${process.pid} ${Date.now()} ${path}`)]);
  await page.route(`**${path}`, (route) => route.fulfill({ contentType: `image/${type}`, body }));
  return path;
};

const size = 'width: 80px; height: 60px';
const box = `display: block; ${size}`;
const mask = (src: string) => `-webkit-mask: url('${src}') 0 0 / cover; mask: url('${src}') 0 0 / cover`;

/** Every way to show a photo, all 80 by 60. */
const kinds: Record<string, (src: string) => string> = {
  '<img>': (src) => `<img src="${src}" style="${box}">`,
  '<img decoding="async">': (src) => `<img src="${src}" decoding="async" style="${box}">`,
  '<img srcset>': (src) => `<img srcset="${src} 1x, ${src} 2x" style="${box}">`,
  '<img srcset> with object-fit': (src) => `<img srcset="${src} 1x, ${src} 2x" style="${box}; object-fit: none">`,
  '<picture>': (src) => `<picture><source srcset="${src}"><img style="${box}"></picture>`,
  background: (src) => `<div style="${size}; background: url('${src}') 0 0 / cover"></div>`,
  'background in layers': (src) =>
    `<div style="${size}; background: linear-gradient(transparent, transparent), url('${src}') 0 0 / cover"></div>`,
  mask: (src) => `<div style="${size}; background: ${css(RED)}; ${mask(src)}"></div>`,
  'image in an SVG': (src) => `<svg style="${box}"><image href="${src}" width="80" height="60"/></svg>`,
};

const inTarget = (html: string, style = '') =>
  `<div id="target" style="width: 200px; height: 60px; background: ${css(BLUE)}; ${style}">${html}</div>`;
const place = { x: 0, y: 0, width: 80, height: 60 };
const expectInFirstEffect = async (target: Locator, where = place) =>
  expectPaintedAt(await shatter(target, { shardCount: 4 }), RED, where);

for (const [name, show] of Object.entries(kinds)) {
  test(`${name}: a photo is in its first effect`, async ({ render, page }) => {
    await expectInFirstEffect(await render(inTarget(show(await serve(page, PHOTO)))));
  });
}

const photos: Record<string, Photo> = {
  'small photo': { width: 400, height: 300 },
  'photo of 800 by 600': { width: 800, height: 600 },
  'photo of 1200 by 800': { width: 1200, height: 800 },
  'very large photo': { width: 4000, height: 3000 },
  PNG: { ...PHOTO, type: 'png' },
  WebP: { width: 1000, height: 800, type: 'webp' },
};
for (const [name, photo] of Object.entries(photos)) {
  for (const kind of ['<img>', 'background', 'mask']) {
    test(`${name} as ${kind} is in its first effect`, async ({ render, page }) => {
      await expectInFirstEffect(await render(inTarget(kinds[kind](await serve(page, photo)))));
    });
  }
}

for (const kind of ['<img>', 'background', 'mask']) {
  test(`${kind}: a photo is in its first effect when it is the element itself`, async ({ render, page }) => {
    const html = kinds[kind](await serve(page, PHOTO));
    await expectInFirstEffect(await render(html.replace(/^<\w+/, '$& id="target"')));
  });

  test(`${kind}: a photo in a data: address is in its first effect`, async ({ render, page }) => {
    const target = await render(inTarget(''));
    const data = await page.evaluate(async (path) => {
      const reader = new FileReader();
      reader.readAsDataURL(await (await fetch(path)).blob());
      await new Promise((resolve) => (reader.onload = resolve));
      return reader.result as string;
    }, await serve(page, PHOTO));
    await target.evaluate((element, html) => void (element.innerHTML = html), kinds[kind](data));
    await expectInFirstEffect(target);
  });

  test(`${kind}: twenty photos are in their first effect`, async ({ render, page }) => {
    const all = [];
    for (let i = 0; i < 20; i++) all.push(kinds[kind](await serve(page, PHOTO)));
    const target = await render(inTarget(all.join(''), 'display: grid; grid-template-columns: repeat(5, 80px); width: 400px; height: 240px'));
    await expectInFirstEffect(target, { x: 0, y: 0, width: 400, height: 240 });
  });

  test(`${kind}: the see-through half of a photo stays see-through`, async ({ render, page }) => {
    const target = await render(inTarget(kinds[kind](await serve(page, { ...PHOTO, type: 'png', clear: 'right half' }))));
    await expectInFirstEffect(target, { ...place, width: 40 });
  });
}

test('photos in styles leave nothing else in the picture', async ({ render, page }) => {
  // One on top of the other, and the lowest one is see-through.
  const [clear, photo] = [await serve(page, { ...PHOTO, type: 'png', clear: 'all' }), await serve(page, PHOTO)];
  const target = await render(`
    <div id="target" style="width: 200px; height: 60px; padding: 20px; background: url('${clear}')">${kinds.background(photo)}</div>`);
  await freezeWithoutCracks(page);
  const run = await shatter(target);
  await expectPaintedAt(run, RED, { ...place, x: 20, y: 20 });
  // Above it, which has the corner where they are decoded, and next to it.
  expect(await run.filled({ x: 0, y: 0, width: 240, height: 20 })).toBe(0);
  expect(await run.filled({ x: 100, y: 0, width: 140, height: 100 })).toBe(0);
});

test('the same photo as an <img> and behind it is there twice', async ({ render, page }) => {
  const photo = await serve(page, PHOTO);
  const target = await render(inTarget(kinds['<img>'](photo) + kinds.background(photo), 'height: 120px'));
  await expectInFirstEffect(target, { ...place, height: 120 });
});

// html-to-image makes an image of these by itself.
const paint = (canvas: HTMLCanvasElement, color: string) => {
  Object.assign(canvas, { width: 1600, height: 1200 });
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = color;
  ctx.fillRect(0, 0, 1600, 1200);
  // Not drawn before, as with a photo.
  ctx.fillStyle = `rgb(200, 0, ${Math.random() * 8})`;
  for (let i = 0; i < 20; i++) ctx.fillRect(Math.random() * 1600, Math.random() * 1200, 9, 9);
};
for (const [name, inside] of [['a canvas', true], ['the element, when it is a canvas,', false]] as const) {
  test(`${name} is in its first effect`, async ({ render, page }) => {
    const canvas = `<canvas id="${inside ? '' : 'target'}" style="${box}"></canvas>`;
    const target = await render(inside ? inTarget(canvas) : canvas);
    await page.locator('canvas').evaluate(paint, css(RED));
    await expectInFirstEffect(target);
  });
}
for (const [name, inside] of [['a video', true], ['the element, when it is a video,', false]] as const) {
  test(`${name} is in its first effect with its poster`, async ({ render, page }) => {
    const video = `<video id="${inside ? '' : 'target'}" poster="${await serve(page, PHOTO)}" style="${box}"></video>`;
    await expectInFirstEffect(await render(inside ? inTarget(video) : video));
  });
}
