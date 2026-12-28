import type { Page } from '@playwright/test';
import { differentPixels, expect, failCapture, freezeWithoutCracks, shatter, test, type Color } from './helpers';

// What is open inside the element: modal dialogs, popovers and fullscreen elements.
// Small, and one pixel per pixel. Nothing here depends on it, and it keeps WebKit fast.
test.use({ deviceScaleFactor: 1, viewport: { width: 640, height: 480 } });

const RED: Color = [220, 20, 60];
const SIZE = 'padding: 0; border: 0; outline: 0; width: 160px; height: 100px';
const block = (style: string) => `<div style="width: 30px; height: 30px; background: gold; ${style}"></div>`;
/** Every row has its own colour, so any shift shows. */
const rows = (count: number) => Array.from({ length: count }, (_, row) => `<div style="height: 40px; background: rgb(${(row * 37) % 256}, 170, ${(row * 91) % 256})"></div>`).join('');
const element = (html: string, style = '') => `<div id="target" style="background: khaki; margin: 10px 30px; height: 400px; ${style}">${rows(5)}${html}</div>`;
const dialog = (id: string, style = '', html = block(''), attributes = '') => `<dialog id="${id}" ${attributes} style="${SIZE}; background: rgb(${RED}); ${style}">${html}</dialog>`;
const popover = (id: string, style = '', html = block(''), kind = 'manual') =>
  `<div popover="${kind}" id="${id}" style="${SIZE}; margin: 0; inset: 60px auto auto 80px; background: royalblue; ${style}">${html}</div>`;
/** With `html` in its shadow root, and `slotted` in the element itself. */
const component = (html: string, slotted = '') => `<div class="host" data-html='${html}'>${slotted}</div>`;
const css = (rules: string) => `<style>${rules}</style>`;

interface Case {
  html: string;
  /** The ids of what to open, in this order. */
  open?: string[];
  scroll?: number;
  target?: string;
  /** Browsers smooth the edges of something turned differently in a picture. */
  isSmoothed?: boolean;
}

const show = (page: Page, { html, open = [], scroll = 0 }: Case) =>
  page.evaluate(async ([html, scroll, ...open]) => {
    document.body.replaceChildren(document.createRange().createContextualFragment(html));
    const hosts = [...document.querySelectorAll<HTMLElement>('.host')];
    const roots = [document, ...hosts.map((host) => host.attachShadow({ mode: 'open' }))];
    hosts.forEach((host) => (host.shadowRoot!.innerHTML = host.dataset.html!));
    for (const id of open) {
      const part = roots.map((root) => root.getElementById(id)).find(Boolean)!;
      if (part instanceof HTMLDialogElement && !part.popover) part.showModal();
      else part.showPopover();
    }
    // No outline around what has the focus.
    (document.activeElement as HTMLElement).blur();
    for (const list of document.querySelectorAll('.scrolled')) list.scrollTop = 50;
    window.scrollTo(0, Number(scroll));
    if (window.scrollY !== Number(scroll)) throw new Error('The test could not scroll that far');
    await Promise.all(document.getAnimations().map((animation) => animation.finished));
  }, [html, String(scroll), ...open]);

const canvases = (page: Page) => page.locator('canvas[data-domolition]');

/** How everything that is open in the element looks to the page. Playwright looks in shadow roots too. */
const openParts = (page: Page, target: string) =>
  page.locator(`${target} :is(:modal, :popover-open, :fullscreen):not([data-domolition])`).evaluateAll((parts) =>
    (parts as HTMLElement[]).map((part) => ({ id: part.id, opacity: getComputedStyle(part).opacity, inert: part.inert, style: part.style.cssText })));

/** Checks that the page looks the same when the effect starts, with everything that is open hidden, and that reset() brings it back. */
const expectSameLook = async (page: Page, name: string, { target = '#target', open = [], isSmoothed = false }: Case) => {
  const [look, before] = [await page.screenshot(), await openParts(page, target)];
  expect.soft(before.length, name).toBe(open.length);
  const handle = await page.locator(target).evaluateHandle((element) => window.DOMolition.shatter(element as HTMLElement));
  await canvases(page).waitFor({ state: 'attached' });
  const during = await page.screenshot();
  expect.soft(await differentPixels(page, look, during, isSmoothed ? 128 : 8), `${name}: when the effect starts`).toBeLessThanOrEqual(isSmoothed ? 300 : 0);
  expect.soft(await openParts(page, target), `${name}: hidden and still open`).toEqual(before.map((part) => ({ ...part, opacity: '0', inert: true })));
  await handle.evaluate((handle) => handle.reset());
  expect.soft(await openParts(page, target), `${name}: after reset()`).toEqual(before);
  await expect.soft(canvases(page), name).toHaveCount(0);
};

const small = (style: string, html: string) => `<div style="height: 20px; ${style}">${html}</div>`;
const OVER = 'left: 60px; top: 30px; background: teal';

const looks: Record<string, Record<string, Case>> = {
  'every kind, in the same order': {
    'a modal dialog': { html: element(dialog('a')), open: ['a'] },
    'an auto popover': { html: element(popover('a', '', block(''), 'auto')), open: ['a'] },
    'a manual popover': { html: element(popover('a')), open: ['a'] },
    'a dialog that is a popover': { html: element(dialog('a', '', block(''), 'popover')), open: ['a'] },
    'two dialogs': { html: element(dialog('a') + dialog('b', OVER)), open: ['a', 'b'] },
    'two dialogs, the last one first': { html: element(dialog('a') + dialog('b', OVER)), open: ['b', 'a'] },
    'a dialog in a dialog': { html: element(dialog('a', 'width: 300px; height: 250px', dialog('b', OVER))), open: ['a', 'b'] },
    'a popover in a dialog': { html: element(dialog('a', '', popover('b', 'inset: 250px auto auto 300px', '', 'auto'))), open: ['a', 'b'] },
    'a dialog in front of a popover': { html: element(popover('a', 'inset: 150px auto auto 200px') + dialog('b')), open: ['a', 'b'] },
    'a popover in front of a dialog': { html: element(popover('a', 'inset: 150px auto auto 200px') + dialog('b')), open: ['b', 'a'] },
    'three popovers': {
      html: element(popover('a') + popover('b', 'inset: 80px auto auto 100px; background: green') + popover('c', 'inset: 100px auto auto 120px; background: orange')),
      open: ['a', 'c', 'b'],
    },
    'in shadow roots': { html: element(component(dialog('a')) + component(popover('b', 'inset: 200px auto auto 250px'))), open: ['a', 'b'] },
    'around a slot with a popover in it': { html: element(component(dialog('a', '', '<slot></slot>'), block('background: lime') + popover('b', 'inset: 150px auto auto 200px'))), open: ['a', 'b'] },
    'in a slot': { html: element(component('<div style="overflow: hidden; height: 20px; transform: translate(3px, 3px)"><slot></slot></div>', dialog('a'))), open: ['a'] },
    'not modal, and closed ones': { html: element(`<dialog open style="${SIZE}; margin: 10px 0 0 60px; background: crimson"></dialog>${dialog('a')}${popover('b')}`) },
  },
  'whatever is around it': {
    'overflow: hidden': { html: element(small('overflow: hidden; position: relative', dialog('a'))), open: ['a'] },
    'a transform': { html: element(small('transform: translate(30px, -20px) rotate(10deg) scale(0.7); background: none', dialog('a'))), open: ['a'] },
    'a filter and opacity': { html: element(small('filter: grayscale(1) blur(2px); opacity: 0.3', dialog('a'))), open: ['a'] },
    'display: contents': { html: element(small('display: contents', dialog('a'))), open: ['a'] },
    'clip-path and contain': { html: element(small('clip-path: inset(0 50% 0 0); contain: paint', dialog('a'))), open: ['a'] },
    'a scrolled list': { html: element(`<div class="scrolled" style="overflow: auto; scrollbar-width: none; height: 100px">${rows(3)}${dialog('a')}${rows(3)}</div>`), open: ['a'] },
    'something with a high z-index': { html: element(css('::backdrop { display: none }') + dialog('a') + block('position: absolute; z-index: 99999; left: 280px; top: 200px')), open: ['a'] },
    'the highest z-index, outside the element': { html: element(dialog('a')) + block('position: absolute; z-index: 2147483647; left: 280px; top: 200px'), open: ['a'] },
    'something hidden': { html: element(dialog('a') + small('display: none', popover('b'))), open: ['a'] },
    'an element that is see-through': { html: element(dialog('a'), 'opacity: 0.5'), open: ['a'] },
    'an element that is scaled': { html: element(dialog('a'), 'transform: scale(0.5); transform-origin: 0 0'), open: ['a'] },
    'an element that is zoomed': { html: element(dialog('a'), 'zoom: 1.5; height: 250px'), open: ['a'] },
    'a page that is zoomed': { html: css('html { zoom: 1.5 }') + element(dialog('a'), 'height: 250px'), open: ['a'] },
    'a dialog around the element': { html: dialog('outer', 'width: 400px; height: 300px', `<div id="target" style="background: khaki; height: 200px">${dialog('a', 'background: teal')}</div>`), open: ['outer', 'a'] },
  },
  'its backdrop and its own styles': {
    'no backdrop': { html: css('::backdrop { display: none }') + element(dialog('a')), open: ['a'] },
    'a coloured backdrop': { html: css('::backdrop { background: rgb(0 60 120 / 0.6); opacity: 0.7 }') + element(dialog('a')), open: ['a'] },
    'an element without a background': { html: element(dialog('a'), 'background: none'), open: ['a'] },
    'a fade-in that keeps its last frame': {
      html: css('@keyframes in { from { opacity: 0 } to { opacity: 1 } } dialog { animation: in 1ms both } dialog::backdrop { animation: in 1ms both }') + element(dialog('a')),
      open: ['a'],
    },
    'see-through': { html: element(dialog('a', 'opacity: 0.6')), open: ['a'] },
    'an outline and a hard shadow': { html: element(dialog('a', 'outline: 5px solid black; box-shadow: 10px 10px rgb(0 0 0 / 0.5)')), open: ['a'] },
    'its own transform': { html: element(dialog('a', 'margin: 0; left: 50%; top: 50%; transform: translate(-50%, -50%) scale(0.5); translate: 10px 10px')), open: ['a'] },
    'turned': { html: element(dialog('a', 'rotate: 20deg')), open: ['a'], isSmoothed: true },
    'fixed and absolute parts in it': { html: element(small('transform: translate(5px, 5px)', dialog('a', '', block('position: fixed; left: 320px; top: 260px') + block('position: absolute; right: 5px; bottom: 5px')))), open: ['a'] },
    'scrolled': { html: element(dialog('a', 'scrollbar-width: none', rows(8), 'class="scrolled"')), open: ['a'] },
    'a place in the page': { html: element(popover('a', 'position: absolute; inset: 500px auto auto 200px'), 'height: 1500px'), open: ['a'], scroll: 300 },
  },
  'also when it is not over the element': {
    'next to it': { html: element(dialog('a'), 'width: 120px; height: 80px; overflow: hidden'), open: ['a'] },
    'half over it': { html: element(popover('a'), 'width: 120px; height: 100px; overflow: hidden'), open: ['a'] },
    // Browsers give a dialog a `max-width` that is a part of the window.
    'bigger, as wide as it can be': { html: element(dialog('a', 'width: 100%; height: 380px; margin: 10px'), 'width: 120px; height: 80px; overflow: hidden'), open: ['a'] },
    'half off screen': { html: element(dialog('a', 'margin: 0; left: -60px; top: 420px')), open: ['a'] },
    'off screen': { html: element(popover('a', 'left: -3000px') + dialog('b')), open: ['a', 'b'] },
    'without a size': { html: element(popover('a', 'width: 0; height: 0; overflow: visible', block('position: fixed; left: 100px; top: 300px'))), open: ['a'] },
    'in an element without a size': { html: `<div id="target">${dialog('a')}</div>`, open: ['a'] },
    'in <body>, scrolled': { html: dialog('a') + rows(40), open: ['a'], scroll: 500, target: 'body' },
    'in something turned in <body>': { html: small('overflow: hidden; rotate: 180deg', dialog('a')) + rows(5), open: ['a'], target: 'body' },
  },
};

for (const [name, cases] of Object.entries(looks)) {
  test(`what is open in the element breaks with it, and looks the same at first: ${name}`, async ({ page, site }) => {
    await page.goto(site);
    await freezeWithoutCracks(page);
    for (const [name, one] of Object.entries(cases)) {
      await show(page, one);
      // Of what is open, this one isn't in the element.
      await expectSameLook(page, name, { ...one, open: one.open?.filter((id) => id !== 'outer') });
    }
  });
}

test('an element that is fullscreen breaks with what it is in, and stays fullscreen', async ({ page, site }) => {
  await page.goto(site);
  await freezeWithoutCracks(page);
  await show(page, { html: element(`<div id="a" style="background: teal">${block('')}</div>`) });
  // Browsers only allow it after a click.
  await page.locator('#a').evaluate((part) => addEventListener('click', () => void part.requestFullscreen(), { once: true }));
  await page.mouse.click(5, 5);
  await page.waitForFunction(() => document.fullscreenElement);
  await expectSameLook(page, 'fullscreen', { html: '', open: ['a'] });
  expect(await page.evaluate(() => document.fullscreenElement?.id)).toBe('a');
});

test('nothing is drawn between the element and a dialog next to it', async ({ page, site }) => {
  await page.goto(site);
  await show(page, { html: css('::backdrop { display: none }') + element(dialog('a'), 'width: 120px; height: 80px; overflow: hidden'), open: ['a'] });
  const run = await shatter(page.locator('#target'), { effect: 'glass' });
  await run.canvas();
  const card = (await page.locator('#target').boundingBox())!;
  const part = (await page.locator('#a').boundingBox())!;
  expect([await run.filled(card), await run.filled(part)]).toEqual([1, 1]);
  // Above the dialog, to the right of the element. Cracks can stick out by a pixel or two.
  const right = card.x + card.width + 3;
  expect(await run.filled({ x: right, y: 0, width: 640 - right, height: part.y - 3 })).toBe(0);
});

/** Holds a capture right before the picture is drawn, and returns what lets it go on. */
const holdCapture = async (page: Page) => {
  await page.evaluate(() => {
    const { decode } = HTMLImageElement.prototype;
    const released = new Promise<void>((release) => Object.assign(window, { release, isHeld: false }));
    HTMLImageElement.prototype.decode = async function () {
      Object.assign(window, { isHeld: true });
      await released;
      HTMLImageElement.prototype.decode = decode;
      return decode.call(this);
    };
  });
  return {
    held: () => page.waitForFunction(() => (window as unknown as { isHeld: boolean }).isHeld),
    release: () => page.evaluate(() => (window as unknown as { release: () => void }).release()),
  };
};

test('slice drops <body> out of view together with an open dialog', async ({ page, site }) => {
  await page.goto(site);
  await show(page, { html: css('::backdrop { display: none }') + rows(40) + dialog('a'), open: ['a'], scroll: 500, target: 'body' });
  const run = await shatter(page.locator('body'), { effect: 'slice' });
  await run.finished();
  const isEmpty = await canvases(page).evaluate((canvas: HTMLCanvasElement) =>
    !canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height).data.some(Boolean));
  expect(isEmpty).toBe(true);
});

const openDialog = (page: Page) => page.locator('dialog').evaluate((dialog) => (dialog as HTMLDialogElement).showModal());
const closeDialog = (page: Page) => page.locator('dialog').evaluate((dialog) => (dialog as HTMLDialogElement).close());
const VISIBLE = [{ id: 'a', opacity: '1', inert: false }];
const HIDDEN = [{ id: 'a', opacity: '0', inert: true }];

test('what opens or closes while the picture is taken is not in it', async ({ page, site }) => {
  await page.goto(site);
  for (const isOpen of [false, true]) {
    await test.step(isOpen ? 'closes' : 'opens', async () => {
      await show(page, { html: element(dialog('a')), open: isOpen ? ['a'] : [] });
      const capture = await holdCapture(page);
      const run = await shatter(page.locator('#target'));
      await capture.held();
      await (isOpen ? closeDialog : openDialog)(page);
      await capture.release();
      await run.canvas();
      expect(await run.painted(RED)).toBeNull();
      expect(await openParts(page, '#target')).toMatchObject(isOpen ? [] : VISIBLE);
      // Behind what was opened, as with any effect on the page.
      expect(await canvases(page).evaluate((canvas) => canvas.matches(':popover-open'))).toBe(false);
      await run.reset();
      if (isOpen) await openDialog(page);
      expect(await openParts(page, '#target')).toMatchObject(VISIBLE);
    });
  }
});

test('what the page opens during the effect can be seen, also when it was broken before', async ({ page, site }) => {
  await page.goto(site);
  await show(page, { html: element(dialog('a') + popover('b')), open: ['a'] });
  const run = await shatter(page.locator('#target'));
  await run.canvas();
  expect(await openParts(page, '#target')).toMatchObject(HIDDEN);
  await closeDialog(page);
  await page.locator('#b').evaluate((part) => (part as HTMLElement).showPopover());
  await openDialog(page);
  const both = [...VISIBLE, { id: 'b', opacity: '1', inert: false }];
  expect(await openParts(page, '#target')).toMatchObject(both);
  await run.reset();
  expect(await openParts(page, '#target')).toMatchObject(both);
});

test('reset() at any time brings it back, and it breaks again', async ({ page, site }) => {
  await page.goto(site);
  await show(page, { html: element(dialog('a')), open: ['a'] });
  const target = page.locator('#target');
  const look = await page.screenshot();
  const expectBack = async (when: string) => {
    expect(await openParts(page, '#target'), when).toMatchObject(VISIBLE);
    expect(await differentPixels(page, look, await page.screenshot()), when).toBe(0);
    await expect(canvases(page), when).toHaveCount(0);
  };

  const capture = await holdCapture(page);
  const early = await shatter(target);
  await capture.held();
  await early.reset();
  await capture.release();
  await expectBack('while the picture is taken');

  // Right after each other, so the second picture is taken while the first effect has just gone.
  const during = await shatter(target);
  await during.canvas();
  await during.reset();
  const second = await shatter(target, { effect: 'glass' });
  expect(await second.painted(RED)).not.toBeNull();
  await second.reset();
  await expectBack('during a second effect');

  const late = await shatter(target, { effect: 'melt', clearRubbleAfter: 0 });
  await late.finished();
  await expect(canvases(page)).toHaveCount(0);
  expect(await openParts(page, '#target')).toMatchObject(HIDDEN);
  await late.reset();
  await expectBack('after the effect');

  await failCapture(page);
  const failed = await shatter(target);
  await expect(failed.finished()).rejects.toThrow('No picture');
  await expectBack('after a failed capture');
});

test('the page keeps its own styles, its focus and what it opened, and hears of nothing', async ({ page, site }) => {
  await page.goto(site);
  await show(page, {
    html: element(dialog('a', 'opacity: 0.9; transition: opacity 5s', '<button>OK</button>') + popover('b', 'opacity: 0.9; transition: opacity 5s', '', 'auto')),
    open: ['a', 'b'],
  });
  const before = await openParts(page, '#target');
  const html = await page.locator('#target').innerHTML();
  await page.evaluate(() => {
    const events: string[] = [];
    Object.assign(window, { events });
    for (const type of ['close', 'cancel', 'beforetoggle', 'toggle', 'transitionrun']) {
      addEventListener(type, ({ target }) => void ((target as HTMLElement).dataset.domolition || events.push(type)), true);
    }
  });
  const run = await shatter(page.locator('#target'));
  await run.canvas();
  const focus = () => page.locator('button').evaluate((button) => {
    button.focus();
    return document.activeElement === button;
  });
  await expect.poll(focus).toBe(false);
  await run.reset();
  // At once: its own transition doesn't fade it in.
  expect(await openParts(page, '#target')).toEqual(before);
  expect(await page.locator('#target').innerHTML()).toBe(html);
  expect(await focus()).toBe(true);
  // Long enough for a frame, in which browsers tell about these.
  await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => setTimeout(done, 50))));
  expect(await page.evaluate(() => (window as unknown as { events: string[] }).events)).toEqual([]);
});

test('Escape still closes a dialog that is broken', async ({ page, site }) => {
  await page.goto(site);
  await show(page, { html: element(dialog('a')), open: ['a'] });
  const run = await shatter(page.locator('#target'), { effect: 'slice' });
  await run.canvas();
  await page.keyboard.press('Escape');
  await expect.poll(() => openParts(page, '#target')).toEqual([]);
  await run.reset();
  await openDialog(page);
  expect(await openParts(page, '#target')).toMatchObject(VISIBLE);
});

test('a dialog can have an effect of its own at the same time', async ({ page, site }) => {
  await page.goto(site);
  for (const order of [['#target', '#a'], ['#a', '#target']]) {
    for (const isSwapped of [false, true]) {
      await show(page, { html: element(dialog('a')), open: ['a'] });
      const runs = await Promise.all(order.map((target) => shatter(page.locator(target))));
      await expect(canvases(page)).toHaveCount(2);
      expect(await openParts(page, '#target')).toMatchObject(HIDDEN);
      for (const run of isSwapped ? runs.reverse() : runs) await run.reset();
      expect(await openParts(page, '#target')).toMatchObject(VISIBLE);
      await expect(page.locator('#target')).toHaveCSS('opacity', '1');
    }
  }
});

test('with reduced motion, it fades out together with the element', async ({ page, site }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto(site);
  await show(page, { html: element(dialog('a')), open: ['a'] });
  const frames = await page.evaluate(async () => {
    const nodes = ['target', 'a'].map((id) => document.getElementById(id)!);
    const frames: number[][] = [];
    const handle = window.DOMolition.shatter(nodes[0]);
    let isOver = false;
    void handle.finished.then(() => (isOver = true));
    while (!isOver) {
      await new Promise(requestAnimationFrame);
      frames.push(nodes.map((node) => Number(getComputedStyle(node).opacity)));
    }
    Object.assign(window, { handle });
    return frames;
  });
  expect(frames.some((both) => both.every((opacity) => opacity > 0.05 && opacity < 0.95)), `a fade in ${JSON.stringify(frames)}`).toBe(true);
  for (const opacity of frames.at(-1)!) expect(opacity).toBeCloseTo(0);
  await page.evaluate(() => (window as unknown as { handle: { reset: () => void } }).handle.reset());
  expect(await openParts(page, '#target')).toMatchObject(VISIBLE);
});
