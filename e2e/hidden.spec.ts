import type { Page } from '@playwright/test';
import type { ShatterConfig, ShatterHandle } from '../src/vanilla';
import { expect, failCapture, test } from './helpers';

// Animations and `!important` in a style sheet win from the usual inline styles. The element has to go all the same,
// and get its own styles back. What fades here takes very long, or is over at once, so the machine doesn't matter.
const SLOW = 'opacity 1000s linear';
const KEYFRAMES = `
  @keyframes in { from { opacity: 0.6 } to { opacity: 1 } }
  @keyframes start { from { opacity: 0.6 } }
  @keyframes shown { from { visibility: visible } to { visibility: visible } }
  @keyframes turn { to { rotate: 1turn } }`;

// Small, and one pixel per pixel. Nothing here depends on it, and it keeps WebKit fast.
test.use({ deviceScaleFactor: 1, viewport: { width: 640, height: 480 } });

declare global {
  interface Window {
    /** Every element of the test, by name. */
    targets: Record<string, HTMLElement>;
    handles: ShatterHandle[];
    /** What the page hears about its own animations. */
    heard: string[];
    breakAll: (config?: ShatterConfig) => Promise<void>;
  }
}

interface Case {
  /** `&` is the element. */
  css?: string;
  style?: string;
  /** An element of its own instead of a box. */
  html?: string;
  /** Runs when it is on the page, and can return another element. */
  script?: string;
}

const box = 'width: 40px; height: 40px; background: teal';

/** Puts all of them next to each other on the page, 50 pixels apart. */
const show = async (page: Page, site: string, cases: Record<string, Case>) => {
  await page.goto(site);
  await page.evaluate(async ({ cases, KEYFRAMES, box }) => {
    const all = Object.entries(cases);
    // Without the effect, which is in front of the element.
    const css = ['canvas[data-domolition] { opacity: 0 !important }', KEYFRAMES, ...all.map(([, { css = '' }], i) => css.replaceAll('&', `#cell${i} > *`))];
    const cells = all.map(([, { style = '', html = `<div style="${style}; ${box}"></div>` }], i) =>
      `<div id="cell${i}" style="position: absolute; left: ${(i % 12) * 50}px; top: ${Math.floor(i / 12) * 50}px">${html}</div>`);
    document.body.innerHTML = `<style>${css.join('\n')}</style>${cells.join('')}`;
    window.targets = {};
    for (const [i, [name, { script = '' }]] of all.entries()) {
      const element = document.querySelector<HTMLElement>(`#cell${i} > *`)!;
      window.targets[name] = new Function('element', script)(element) ?? element;
    }
    // Until the short ones are over, and the page has heard of it.
    for (let frame = 0; frame < 3; frame++) await new Promise(requestAnimationFrame);
    await new Promise((resolve) => setTimeout(resolve, 50));
    window.heard = [];
    for (const type of ['animationstart', 'animationend', 'animationcancel']) {
      document.addEventListener(type, ({ target }) => window.heard.push(`${type}: ${Object.keys(window.targets).find((name) => window.targets[name] === target)}`), true);
    }
    window.breakAll = async (config) => {
      const elements = Object.values(window.targets);
      window.handles = elements.map((element) => window.DOMolition.shatter(element, { effect: 'glass', shardCount: 4, ...config }));
      while (!elements.every((element) => element.inert || element.style.visibility === 'hidden')) await new Promise(requestAnimationFrame);
      for (let frame = 0; frame < 2; frame++) await new Promise(requestAnimationFrame);
    };
  }, { cases, KEYFRAMES, box });
};

/** Which of them can be seen on screen. */
const seen = async (page: Page) => {
  const screenshot = (await page.screenshot()).toString('base64');
  return page.evaluate(async (screenshot) => {
    const image = new Image();
    image.src = `data:image/png;base64,${screenshot}`;
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = image.width;
    canvas.height = image.height;
    const ctx = canvas.getContext('2d')!;
    ctx.drawImage(image, 0, 0);
    return Object.keys(window.targets).filter((_, i) =>
      ctx.getImageData((i % 12) * 50 + 20, Math.floor(i / 12) * 50 + 20, 1, 1).data.some((value) => value < 250));
  }, screenshot);
};

/** The `style` attribute as text, with `!important` and all. The order doesn't matter. */
const styles = (page: Page) =>
  page.evaluate(() =>
    Object.fromEntries(Object.entries(window.targets).map(([name, element]) => [name, element.getAttribute('style') && element.style.cssText.split(/;\s*/).sort()])));

/** The animations of the page itself, and if they still run. Its transitions start again after `reset()`. */
const animations = (page: Page) =>
  page.evaluate(() =>
    Object.fromEntries(Object.entries(window.targets).map(([name, element]) => [
      name,
      element.getAnimations().filter((one) => !(one instanceof CSSTransition)).map(({ playState }) => playState),
    ])));

const svg = (style = '') => `<svg width="40" height="40" style="display: block; ${style}"><rect width="40" height="40" fill="teal"/></svg>`;

const elements: Record<string, Case> = {
  'nothing special': {},
  'no style attribute': { css: `& { ${box} }`, html: '<div></div>' },
  'a finished animation': { css: '& { animation: in 1ms both }' },
  'one with only a start': { css: '& { animation: start 1ms both }' },
  'a running one': { css: '& { animation: start 1000s both }' },
  'one with a delay': { css: '& { animation: start 1s 1000s both }' },
  'an endless one': { css: '& { animation: start 1s infinite alternate }' },
  'a spinner': { css: `& { animation: turn 1s infinite; transition: ${SLOW} }` },
  'one that follows the scroll': { css: '& { animation: start linear both; animation-timeline: view() }' },
  'one with a transition': { css: `& { animation: in 1ms both; transition: ${SLOW} }` },
  'one with a view transition name': { css: '& { animation: in 1ms both; view-transition-name: card }' },
  'one from a script': { script: 'element.animate({ opacity: [0.6, 1] }, { duration: 1, fill: "both" })' },
  'a running one from a script': { script: 'element.animate({ opacity: [0.6, 1] }, 1e6)' },
  'an important opacity': { css: '& { opacity: 1 !important }' },
  'one in a layer': { css: '@layer page { & { opacity: 1 !important } }' },
  'one with an animation': { css: '& { animation: in 1ms both; opacity: 1 !important }' },
  'an important transition': { css: `& { transition: ${SLOW} !important }` },
  'both important': { css: `& { opacity: 1 !important; transition: ${SLOW} !important }` },
  'important pointer events': { css: '& { animation: in 1ms both; pointer-events: auto !important }' },
  'a running transition': { css: `& { opacity: 0.6; transition: ${SLOW} }`, script: 'getComputedStyle(element).opacity; element.style.opacity = 1' },
  'important inline styles': { style: `opacity: 0.5 !important; color: red; transition: ${SLOW} !important; pointer-events: auto !important` },
  'one part of a transition': { style: 'transition-delay: 1s; color: red; opacity: 0.5' },
  'two parts of a transition': { style: 'transition-property: opacity; transition-duration: 1000s !important; color: red' },
  'a transition from a variable': { css: `& { --fade: ${SLOW} }`, style: 'transition: var(--fade); color: red' },
  'an animated <svg>': { css: '& { animation: in 1ms both, shown 1s infinite }', html: svg() },
  'an important <svg>': { css: '&, & * { opacity: 1 !important; visibility: visible !important }', html: svg() },
  'an <svg> with inline styles': { html: svg('visibility: visible !important; opacity: 0.5 !important; color: red') },
  'visible children': { css: '& { animation: in 1ms both } & * { visibility: visible; pointer-events: auto; opacity: 1 }', html: `<div style="${box}"><div style="${box}"></div></div>` },
  'in a shadow root': {
    html: '<div></div>',
    script: `element.attachShadow({ mode: 'open' }).innerHTML = '<style>div { ${box}; opacity: 1 !important }</style><div></div>'; return element.shadowRoot.querySelector('div')`,
  },
};

for (const reducedMotion of ['no-preference', 'reduce'] as const) {
  test(`nothing keeps the element on screen, and it comes back as it was (reduced motion: ${reducedMotion})`, async ({ page, site }) => {
    await page.emulateMedia({ reducedMotion });
    await show(page, site, elements);
    const before = { styles: await styles(page), animations: await animations(page) };
    expect(await seen(page)).toEqual(Object.keys(elements));
    for (const time of ['the first', 'the second']) {
      await page.evaluate(async (isReduced) => {
        await window.breakAll();
        // With reduced motion it is only gone at the end of the fade.
        if (isReduced) await Promise.all(window.handles.map(({ finished }) => finished));
      }, reducedMotion === 'reduce');
      expect(await seen(page), `during ${time} effect`).toEqual([]);
      await page.evaluate(() => window.handles.forEach(({ reset }) => reset()));
      expect({ styles: await styles(page), animations: await animations(page) }, `after ${time} reset()`).toEqual(before);
    }
    expect(await page.evaluate(() => window.heard)).toEqual([]);
  });
}

test('its styles also come back when no effect was played', async ({ page, site }) => {
  await show(page, site, elements);
  const before = await styles(page);
  await page.evaluate(async () => {
    const handles = Object.values(window.targets).map((element) => window.DOMolition.shatter(element));
    await Promise.resolve();
    handles.forEach(({ reset }) => reset());
  });
  expect(await styles(page), 'reset() while it takes the picture').toEqual(before);

  await page.evaluate(async () => {
    const cells = Object.keys(window.targets).map((_, i) => document.getElementById(`cell${i}`)!);
    cells.forEach(({ style }) => (style.display = 'none'));
    await window.breakAll();
    window.handles.forEach(({ reset }) => reset());
    cells.forEach(({ style }) => (style.display = ''));
  });
  expect(await styles(page), 'without a size').toEqual(before);

  await failCapture(page);
  const results = await page.evaluate(async () => {
    const all = await Promise.allSettled(Object.values(window.targets).map((element) => window.DOMolition.shatter(element).finished));
    return [...new Set(all.map(({ status }) => status))];
  });
  expect(results).toEqual(['rejected']);
  expect(await styles(page), 'a failed capture').toEqual(before);
});

test('with reduced motion, an animated element fades out like any other', async ({ page, site }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const names = ['nothing special', 'a finished animation', 'a spinner', 'one from a script', 'an important opacity', 'one with an animation', 'both important', 'an animated <svg>'];
  await show(page, site, Object.fromEntries(names.map((name) => [name, elements[name]])));
  const halfway = await page.evaluate(() =>
    Object.entries(window.targets).map(([name, element]) => {
      const own = element.getAnimations();
      window.DOMolition.shatter(element);
      for (const fade of element.getAnimations().filter((one) => !own.includes(one))) {
        fade.pause();
        fade.currentTime = 100;
      }
      const { opacity, filter, visibility } = getComputedStyle(element);
      const [, filtered = 1] = /opacity\((.+)\)/.exec(filter) ?? [];
      return [name, Math.round(Number(opacity) * Number(filtered) * 100), visibility];
    }));
  expect(halfway).toEqual(names.map((name) => [name, 20, 'visible']));
});

test('<body> goes too when it is animated or important', async ({ page, site }) => {
  for (const css of ['animation: in 1ms both', 'animation: start 1s infinite alternate', 'opacity: 1 !important; transition: opacity 1000s !important']) {
    await page.goto(site);
    await page.evaluate(([css, KEYFRAMES, box]) => {
      document.head.insertAdjacentHTML('beforeend', `<style>canvas[data-domolition] { opacity: 0 !important } ${KEYFRAMES} body { ${css} }</style>`);
      document.body.innerHTML = `<div style="${box}"></div>`;
      window.targets = { 'the page': document.body };
    }, [css, KEYFRAMES, box]);
    await page.evaluate(async () => {
      window.handles = [window.DOMolition.shatter(document.body, { effect: 'glass', shardCount: 4 })];
      while (!document.body.inert) await new Promise(requestAnimationFrame);
      for (let frame = 0; frame < 2; frame++) await new Promise(requestAnimationFrame);
    });
    expect.soft(await seen(page), css).toEqual([]);
    await page.evaluate(() => window.handles[0].reset());
    expect.soft(await styles(page), css).toEqual({ 'the page': null });
  }
});

const dialog = (style = '') => `<div style="${box}"><dialog style="position: absolute; inset: 0 auto auto 0; margin: 0; border: 0; padding: 0; outline: 0; ${box}; ${style}"></dialog></div>`;
const popover = dialog().replace('<dialog', '<section popover').replace('</dialog', '</section');
const open = 'const part = element.firstChild; if (part.showModal) part.showModal(); else part.showPopover();';

const parts: Record<string, Case> = {
  'nothing special': { html: dialog() },
  'an important opacity': { css: '& > * { opacity: 1 !important }', html: dialog() },
  'an important popover': { css: '& > * { opacity: 1 !important }', html: popover },
  'both important': { css: `& > * { opacity: 1 !important; transition: ${SLOW} !important }`, html: dialog() },
  'a running animation': { css: '& > * { animation: start 1000s linear both }', html: dialog() },
  'still fading in': { css: `& > * { transition: ${SLOW} } @starting-style { & > [open] { opacity: 0.6 } }`, html: dialog() },
  'faded in by a script': { html: dialog('opacity: 0'), script: 'part.animate({ opacity: [0, 1] }, { duration: 1, fill: "forwards" })' },
};

test('nothing keeps an open dialog in the element on screen, and it comes back', async ({ page, site }) => {
  // Each on a page of its own, as they all open in the same corner.
  for (const [name, { css = '', html, script = '' }] of Object.entries(parts)) {
    await show(page, site, { [name]: { css: `${css} ::backdrop { display: none }`, html, script: open + script } });
    expect.soft(await seen(page), `${name}, before`).toEqual([name]);
    await page.evaluate(() => window.breakAll());
    // Longer than it takes to hide it.
    await page.waitForTimeout(50);
    expect.soft(await seen(page), `${name}, during the effect`).toEqual([]);
    const opacity = await page.evaluate(async () => {
      window.handles[0].reset();
      for (let frame = 0; frame < 2; frame++) await new Promise(requestAnimationFrame);
      return Number(getComputedStyle(Object.values(window.targets)[0].firstElementChild!).opacity);
    });
    // At least 0.6, which is a tiny bit less in Firefox.
    expect.soft(opacity, `${name}, after reset()`).toBeGreaterThan(0.59);
  }
});
