import type { Page } from '@playwright/test';
import type { DestructionEffect } from '../src/vanilla';
import { differentPixels, expect, failCapture, freezeWithoutCracks, shatter, test } from './helpers';

// Small, and one pixel per pixel. Nothing here depends on it, and it keeps WebKit fast.
test.use({ deviceScaleFactor: 1, viewport: { width: 640, height: 480 } });

/** Every row has its own colour, so any shift shows. */
const rows = (count: number, style = 'width: 300px') =>
  Array.from({ length: count }, (_, row) => `<div style="height: 40px; background: rgb(${(row * 37) % 256}, ${(row * 91) % 256}, 120); ${style}"></div>`).join('');
const block = (style: string) => `<div style="width: 60px; height: 40px; background: crimson; ${style}"></div>`;

interface Case {
  css?: string;
  html: string;
  /** For the `<html>` tag. */
  attributes?: string;
  /** How far the page is scrolled: sideways and down. */
  scroll?: [left: number, top: number];
  /** How far `<body>` is scrolled down, when it does that by itself. */
  scrollBody?: number;
  /** Leave it out for an old page, where browsers have other rules for `<body>`. */
  doctype?: string;
}

const open = async (page: Page, { css = '', html, attributes = '', scroll: [left, top] = [0, 0], scrollBody = 0, doctype = '<!doctype html>' }: Case) => {
  await page.setContent(`${doctype}<html ${attributes}><head><style>${css}</style><script src="/domolition.global.js"></script></head><body>${html}</body></html>`);
  await page.evaluate(([left, top, scrollBody]) => {
    window.scrollTo(left, top);
    if (scrollBody) document.body.scrollTop = scrollBody;
    const isThere = window.scrollX === left && window.scrollY === top && (!scrollBody || document.body.scrollTop === scrollBody);
    if (!isThere) throw new Error('The test could not scroll that far');
  }, [left, top, scrollBody]);
};

/** Everything that would change if the page jumped, or got other scrollbars. */
const layout = (page: Page) =>
  page.evaluate(() => {
    const { documentElement: root, body } = document;
    return [root, body].flatMap((node) => [
      node.scrollLeft, node.scrollTop, node.scrollWidth, node.scrollHeight, node.clientWidth, node.clientHeight, JSON.stringify(node.getBoundingClientRect()),
    ]);
  });

const canvases = (page: Page) => page.locator('canvas[data-domolition]');

/** Breaks `<body>` or `<html>`, and checks that nothing seems to change: not when the effect starts, and not after `reset()`. */
const expectSamePage = async (page: Page, name: string, tag: 'body' | 'html' = 'body') => {
  await freezeWithoutCracks(page);
  const [look, places] = [await page.screenshot(), await layout(page)];
  const handle = await page.locator(tag).evaluateHandle((element) => window.DOMolition.shatter(element as HTMLElement));
  // Next to <body>, so this isn't the rubble of something in it.
  await page.locator('html > canvas[data-domolition]').waitFor({ state: 'attached' });
  await expect.soft(page.locator('body'), name).toHaveCSS('opacity', '0');
  expect.soft(await differentPixels(page, look, await page.screenshot()), `${name}: when the effect starts`).toBe(0);
  expect.soft(await layout(page), `${name}: when the effect starts`).toEqual(places);
  await handle.evaluate((handle) => handle.reset());
  expect.soft(await differentPixels(page, look, await page.screenshot()), `${name}: after reset()`).toBe(0);
  expect.soft(await layout(page), `${name}: after reset()`).toEqual(places);
};

const BLUE = 'background: lightblue';
const GRADIENT = 'linear-gradient(rgb(200, 40, 40), rgb(40, 40, 200))';
const header = '<div style="position: sticky; top: 0; height: 30px; background: navy"></div>';
const fixed = `${block('position: fixed; right: 10px; bottom: 10px')}${block('position: fixed; left: 0; top: 0; width: 100%; height: 20px')}`;
const absolute = `${block('position: absolute; right: 0; top: 10px')}${block('position: absolute; left: 350px; bottom: 0')}`;

const pages: Record<string, Record<string, Case>> = {
  // Browsers paint the background of <body> on the whole window, unless <html> has one too.
  backgrounds: {
    none: { css: 'body { margin: 40px }', html: rows(3) },
    'on <body>': { css: `body { margin: 40px; ${BLUE} }`, html: rows(3) },
    'on <html>': { css: 'html { background: khaki } body { margin: 40px }', html: rows(3) },
    'on both, scrolled': { css: `html { background: khaki } body { margin: 40px; ${BLUE} }`, html: rows(40), scroll: [0, 500] },
    'a gradient on <body>': { css: `body { margin: 40px; background: ${GRADIENT} }`, html: rows(3) },
    'a gradient that is fixed': { css: `body { margin: 0; background: ${GRADIENT} fixed }`, html: rows(40), scroll: [0, 500] },
    'an image on <body>, scrolled': { css: 'body { margin: 30px; background: url(/image.svg) }', html: rows(40), scroll: [0, 510] },
    'an image on <html>': { css: `html { background: url(/image.svg) } body { margin: 30px; ${BLUE} }`, html: rows(3) },
    'half see-through': { css: 'body { background: rgba(255, 0, 0, 0.3) }', html: rows(3) },
    'a dark page': { css: ':root { color-scheme: dark }', html: rows(3) },
  },
  'long and short pages': {
    'scrolled down': { css: `body { margin: 0; ${BLUE} }`, html: rows(40), scroll: [0, 755] },
    'scrolled down very far': { css: `body { margin: 0; ${BLUE} }`, html: rows(500), scroll: [0, 15055] },
    'scrolled down and sideways': { css: `body { margin: 20px; ${BLUE} }`, html: rows(30, 'width: 1500px') + rows(9, 'margin-left: 700px'), scroll: [333, 900] },
    'longer than height: 100%': { css: `html, body { height: 100%; margin: 0 } body { ${BLUE} }`, html: rows(40), scroll: [0, 755] },
    'everything absolute, so <body> has no height': { css: `body { margin: 0; ${BLUE} }`, html: absolute },
    '<body> scrolls by itself': { css: `html { overflow: hidden } body { margin: 10px; border: 5px solid red; padding: 7px; height: 300px; overflow: auto; ${BLUE} }`, html: rows(40), scrollBody: 333 },
    'overflow on <body> that counts for the window': { css: `body { margin: 0; height: 300px; overflow: auto; ${BLUE} }`, html: rows(40), scroll: [0, 333] },
    'overflow-x: hidden, with margins that stick out': { css: `body { margin: 0; overflow-x: hidden; ${BLUE} }`, html: `<div style="margin: 30px 0">${rows(40)}</div>`, scroll: [0, 333] },
    'no scrolling at all': { css: `body { margin: 0; overflow: hidden; ${BLUE} }`, html: `<div style="margin: 30px 0">${rows(40)}</div>` },
    'from right to left': { css: `body { margin: 20px; ${BLUE} }`, html: rows(4) + rows(30, 'width: 1500px'), attributes: 'dir="rtl"', scroll: [-300, 222] },
  },
  layouts: {
    'narrow, in the middle': { css: `html { background: khaki } body { max-width: 400px; margin: 20px auto; ${BLUE} }`, html: rows(4) },
    'min-height: 100vh and flex': { css: `body { margin: 0; min-height: 100vh; display: flex; align-items: center; justify-content: center; ${BLUE} }`, html: block('') + block('height: 80px') },
    'min-height: 100vh and grid': { css: `body { margin: 0; min-height: 100vh; display: grid; place-items: center; ${BLUE} }`, html: block('') + block('height: 80px') },
    'in a flex container': { css: `html { display: flex } body { margin: auto; ${BLUE} }`, html: `<div style="margin: 20px 0">${rows(4)}</div>` },
    'sizes in percent': { css: `html { height: 50% } body { margin: 20px; border: 5px solid red; width: 900px; max-width: 80%; min-height: 80%; ${BLUE} }`, html: rows(2) },
    'moved and see-through': { css: `html { background: khaki } body { margin: 20px; position: relative; left: 30px; top: 50px; opacity: 0.6; ${BLUE} }`, html: rows(4) },
    'scaled and turned': { css: `body { margin: 0; width: 400px; height: 400px; transform: translateX(100px) scale(0.5) rotate(90deg); ${BLUE} }`, html: rows(5) },
    'not only what can be seen': { css: `body { margin: 0; ${BLUE} }`, html: `<noscript>Please turn on JavaScript</noscript><script>'<&>'</script><template>text</template>${rows(3)}` },
  },
  'fixed, sticky and absolute parts': {
    'fixed, on a short page': { css: `body { margin: 20px; ${BLUE} }`, html: rows(3) + fixed },
    'fixed, scrolled': { css: `body { margin: 0; ${BLUE} }`, html: rows(40) + fixed, scroll: [0, 444] },
    'sticky, scrolled': { css: `body { margin: 30px; ${BLUE} }`, html: rows(2) + header + rows(40), scroll: [0, 444] },
    'sticky, with overflow-x: hidden': { css: `body { margin: 0; overflow-x: hidden; ${BLUE} }`, html: rows(2) + header + rows(40), scroll: [0, 444] },
    'absolute, scrolled': { css: `body { margin: 20px; ${BLUE} }`, html: rows(40) + absolute, scroll: [0, 200] },
    'absolute, from <body>': { css: `body { margin: 20px; position: relative; ${BLUE} }`, html: rows(4) + absolute },
    'fixed and sticky, where <body> scrolls by itself': { css: `html { overflow: hidden; height: 100% } body { margin: 0; height: 100%; overflow: auto; ${BLUE} }`, html: header + rows(40) + fixed, scrollBody: 333 },
  },
  // On whole pixels, as browsers smooth other edges differently in a picture.
  'zoomed and old pages': {
    'zoom on <html>': { css: `html { zoom: 1.5 } body { margin: 20px; ${BLUE} }`, html: rows(3) },
    'zoom on <html>, scrolled': { css: `html { zoom: 2 } body { margin: 20px; ${BLUE} }`, html: rows(1) + header + rows(20) + block('position: fixed; right: 10px; bottom: 10px'), scroll: [0, 300] },
    'zoom on <body>, scrolled': { css: `body { zoom: 0.5; margin: 20px; ${BLUE} }`, html: rows(1) + header + rows(80), scroll: [0, 300] },
    'zoom on both': { css: 'html { zoom: 2 } body { zoom: 1.5; margin: 20px; background: url(/image.svg) }', html: rows(3) },
    'no doctype': { css: `body { margin: 20px; ${BLUE} }`, html: rows(3) + fixed, doctype: '' },
    'no doctype, scrolled': { css: `body { margin: 20px; ${BLUE} }`, html: rows(1) + header + rows(40) + fixed + absolute, doctype: '', scroll: [0, 444] },
    'no doctype, and overflow on <body>': { css: `body { margin: 0; overflow-x: hidden; ${BLUE} }`, html: rows(1) + header + rows(40) + fixed, doctype: '', scroll: [0, 444] },
  },
};

for (const [name, cases] of Object.entries(pages)) {
  test(`breaking <body> looks the same as the page at first: ${name}`, async ({ page, site }) => {
    await page.goto(site);
    for (const [name, one] of Object.entries(cases)) {
      await open(page, one);
      await expectSamePage(page, name);
    }
  });
}

test('breaking <html> does the same as breaking <body>', async ({ page, site }) => {
  await page.goto(site);
  await open(page, { css: `html { background: khaki } body { margin: 40px; ${BLUE} }`, html: rows(40) + fixed, scroll: [0, 444] });
  await expectSamePage(page, 'on <html>', 'html');
  const isShared = await page.evaluate(() => {
    const [first, second] = [document.documentElement, document.body].map((element) => window.DOMolition.shatter(element));
    first.reset();
    return first === second;
  });
  expect(isShared).toBe(true);
});

const EFFECTS: DestructionEffect[] = ['grid', 'glass', 'implode', 'collapse', 'slice', 'melt', 'disintegrate'];

for (const effect of EFFECTS) {
  test(`${effect} plays on when <body> is replaced once it is gone`, async ({ page, site }) => {
    await page.goto(site);
    await open(page, { css: `body { margin: 20px; ${BLUE} }`, html: rows(20) });
    const result = await page.evaluate(async (effect) => {
      const events: string[] = [];
      const { gone, finished } = window.DOMolition.shatter(document.body, { effect, zIndex: 5, clearRubbleAfter: 50, onComplete: () => void events.push('onComplete') });
      await gone;
      // A new one can be seen. The canvas isn't in it.
      document.body = document.createElement('body');
      const canvas = document.querySelector<HTMLCanvasElement>('canvas[data-domolition]')!;
      const { zIndex } = canvas.style;
      const before = canvas.toDataURL();
      let isPlaying = false;
      for (let i = 0; i < 60 && canvas.isConnected && !isPlaying; i++) {
        await new Promise(requestAnimationFrame);
        isPlaying = canvas.isConnected && canvas.toDataURL() !== before;
      }
      await finished;
      return { events, isPlaying, zIndex, opacity: getComputedStyle(document.body).opacity };
    }, effect);
    expect(result).toEqual({ events: ['onComplete'], isPlaying: true, zIndex: '5', opacity: '1' });
    await expect(canvases(page)).toHaveCount(0);
  });
}

test('only the background of the page is left, and reset() brings back the rest', async ({ page, site }) => {
  await page.goto(site);
  // As high as the window. `slice` leaves nothing in it, instead of two halves that stand on the bottom.
  await open(page, { css: `body { margin: 0; min-height: 100vh; background: ${GRADIENT} }`, html: rows(5) + fixed });
  const full = await page.screenshot();
  await page.addStyleTag({ content: '.hidden * { visibility: hidden }' });
  await page.evaluate(() => document.documentElement.classList.add('hidden'));
  const empty = await page.screenshot();
  await page.evaluate(() => document.documentElement.classList.remove('hidden'));

  const run = await shatter(page.locator('body'), { effect: 'slice' });
  await run.finished();
  expect(await differentPixels(page, empty, await page.screenshot())).toBe(0);
  await run.reset();
  expect(await differentPixels(page, full, await page.screenshot())).toBe(0);
  await expect(canvases(page)).toHaveCount(0);
  const kept = await page.evaluate(() => ({ style: document.body.style.cssText, inert: document.body.inert, tags: [...document.documentElement.children].map((node) => node.localName) }));
  expect(kept).toEqual({ style: '', inert: false, tags: ['head', 'body'] });
});

test('something else can break before and during the effect', async ({ page, site }) => {
  await page.goto(site);
  await open(page, { css: `body { margin: 20px; ${BLUE} }`, html: `<div id="card" style="width: 200px; height: 80px; background: crimson"></div>${rows(5)}` });
  const card = await shatter(page.locator('#card'), { effect: 'slice' });
  await card.finished();
  // Its rubble is on the page, so that breaks too.
  await expectSamePage(page, 'with rubble');
  await card.reset();

  const run = await shatter(page.locator('body'), { effect: 'melt' });
  await run.canvas();
  const inside = await shatter(page.locator('#card'), { effect: 'melt' });
  await inside.finished();
  await run.finished();
  await inside.reset();
  await run.reset();
  await expect(canvases(page)).toHaveCount(0);
  await expect(page.locator('body')).toHaveCSS('opacity', '1');
  await expectSamePage(page, 'once more');
});

test('reduced motion and a failed capture leave no canvas', async ({ page, site }) => {
  await page.goto(site);
  await open(page, { html: rows(3) });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const faded = await shatter(page.locator('body'));
  await faded.finished();
  await expect(page.locator('body')).toHaveCSS('opacity', '0');
  await faded.reset();

  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await failCapture(page);
  await expect((await shatter(page.locator('body'))).finished()).rejects.toThrow('No picture');
  await expect(page.locator('body')).toHaveCSS('opacity', '1');
  await expect(canvases(page)).toHaveCount(0);
});

for (const tag of ['html', 'body'] as const) {
  test(`the effect can be seen when <${tag}> is fullscreen`, async ({ page, site }) => {
    await page.goto(site);
    await open(page, { css: `body { margin: 0; ${BLUE} }`, html: rows(3) + fixed });
    // Browsers only allow it after a click.
    await page.locator(tag).evaluate((element) => addEventListener('click', () => void element.requestFullscreen(), { once: true }));
    await page.mouse.click(400, 200);
    await page.waitForFunction(() => document.fullscreenElement);
    await expectSamePage(page, 'fullscreen');
  });
}

const changes: Record<string, [change: (page: Page) => Promise<unknown>, seenBefore: { width: number; height: number }]> = {
  'the page is scrolled': [(page) => page.evaluate(() => window.scrollTo(0, 160)), { width: 640, height: 420 }],
  'the page gets longer': [(page) => page.evaluate(() => document.body.append(Object.assign(document.createElement('p'), { style: 'height: 900px' }))), { width: 640, height: 480 }],
  'the window gets smaller': [(page) => page.setViewportSize({ width: 500, height: 400 }), { width: 500, height: 400 }],
  'the window gets bigger': [(page) => page.setViewportSize({ width: 800, height: 600 }), { width: 640, height: 480 }],
};

for (const [name, [change, seenBefore]] of Object.entries(changes)) {
  test(`the picture is in the right place when ${name} while it is taken`, async ({ page, site }) => {
    await page.goto(site);
    await open(page, { css: `body { margin: 20px; ${BLUE} }`, html: rows(40), scroll: [0, 100] });
    await freezeWithoutCracks(page);
    // Holds the capture right before the picture is drawn.
    await page.evaluate(() => {
      const { decode } = HTMLImageElement.prototype;
      const released = new Promise<void>((release) => Object.assign(window, { release }));
      HTMLImageElement.prototype.decode = async function () {
        Object.assign(window, { isHeld: true });
        await released;
        return decode.call(this);
      };
    });
    const handle = await page.evaluateHandle(() => window.DOMolition.shatter(document.body));
    await page.waitForFunction(() => 'isHeld' in window);
    await change(page);
    await page.evaluate(() => (window as unknown as { release: () => void }).release());
    await canvases(page).waitFor({ state: 'attached' });
    // What wasn't on screen when the picture was taken isn't in it.
    const clip = { x: 0, y: 0, ...seenBefore };
    const during = await page.screenshot({ clip });
    await handle.evaluate((handle) => handle.reset());
    expect(await differentPixels(page, during, await page.screenshot({ clip }))).toBe(0);
  });
}
