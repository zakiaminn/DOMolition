import type { Page } from '@playwright/test';
import { differentPixels, expect, expectPaintedAt, expectSameLook, freezeWithoutCracks, shatter, test, type Color } from './helpers';

// Places don't depend on it, and WebKit would use 2, which makes everything here a lot slower.
test.use({ deviceScaleFactor: 1 });

/** Every row has its own colour, so any shift shows. */
const rows = (count: number, height = 40) =>
  Array.from({ length: count }, (_, row) => `<div style="height: ${height}px; background: rgb(${(row * 16) % 256}, 120, 180)"></div>`).join('');
const room = (height: number) => `<div style="height: ${height}px"></div>`;
const box = (style: string, html = '', color = 'orange') => `<div style="background: ${color}; ${style}">${html}</div>`;
const part = (style: string, html = '') => box(`width: 40px; height: 24px; ${style}`, html, 'red');
const small = (style: string) => box(`width: 12px; height: 12px; ${style}`, '', 'navy');
const canvas = (style: string, attributes = '') => `<canvas width="40" height="24" ${attributes} style="${style}"></canvas>`;
const video = (style: string, attributes = '') => `<video ${attributes} style="width: 40px; height: 24px; background: red; ${style}"></video>`;
/** Next to each other, each as high as the element. */
const columns = (...cells: string[]) => cells.map((cell) => `<div>${cell}</div>`).join('');
const COLUMNS = 'display: grid; grid-auto-flow: column; grid-auto-columns: 60px; justify-content: start; background: khaki';

/** Fills in what HTML can't do by itself, and scrolls. */
const prepare = (page: Page, left: number, top: number) =>
  page.evaluate(([left, top]) => {
    for (const host of document.querySelectorAll<HTMLElement>('.host')) host.attachShadow({ mode: 'open' }).innerHTML = host.dataset.html!;
    for (const canvas of document.querySelectorAll('canvas')) {
      const context = canvas.getContext('2d')!;
      context.fillStyle = 'teal';
      context.fillRect(0, 0, 40, 24);
    }
    for (const box of document.querySelectorAll('.scrolled')) box.scrollTop = 30;
    window.scrollTo(left, top);
    if (window.scrollX !== left || window.scrollY !== top) throw new Error('The test could not scroll that far');
  }, [left, top]);

const LIST = 'overflow: auto; scrollbar-width: none; width: 50px; height: 60px';

/** `at` gives every part a place of its own on the screen. */
const fixed = () => {
  let count = 0;
  const at = () => `position: fixed; left: ${20 + 80 * (count % 15)}px; top: ${130 + 60 * Math.floor(count++ / 15)}px`;
  const inAnchor = (style: string) => box(`${style}; width: 50px; height: 40px`, small('position: fixed; right: 5px; bottom: 5px'));
  return `
    ${room(100)}
    <div id="target" style="${COLUMNS}">
      ${columns(
        part(`${at()}; min-height: 5%`) + rows(30),
        part('position: fixed; right: 10px; bottom: 10px') + rows(30),
        part('position: fixed; inset: 0; margin: auto') + rows(30),
        part('position: fixed; inset: 75% 10%; width: 5%; height: 5%; margin: 1.25%; padding: 1.25%; max-width: 3.75%') + rows(30),
        rows(8) + part('position: fixed; margin-left: 10px') + small('anchor-name: --inside') + part('position: fixed; position-anchor: --inside; position-area: bottom right; margin: 5px') + rows(21),
        part(`${at()}; transform: translate(-50%, 50%)`) + part(`${at()}; translate: -50% 10px; margin: 5px 0 0 7px`) + rows(30),
        part(`${at()}; rotate: 90deg; scale: 1.5; transform-origin: 20px 10px`) + part(`${at()}; zoom: 1.5; transform: translate(10px, 4px)`) + rows(30),
        part(`${at()}; z-index: 1`) + part(`position: fixed; left: ${20 + 80 * (count - 1) + 10}px; top: 140px; background: green`) + rows(30),
        box(at(), small('position: absolute; right: 5px; bottom: 5px') + small(at()) + small(`${at()}; transform: translate(5px, 5px)`) + room(30) + small('position: sticky; bottom: 0; margin: 9px')) + rows(30),
        box(`${at()}; transform: translate(0, 5px); width: 40px; height: 40px`, small('position: fixed; right: 5px; bottom: 5px')) + rows(30),
        // Other kinds of elements.
        `<svg width="40" height="24" style="${at()}; background: red"></svg><img src="/image.svg" style="${at()}"><span style="${at()}; padding: 10px; background: red"></span>` + rows(30),
        `<button style="${at()}; width: 40px; height: 24px; border: 0; border-radius: 0; background: red"></button>${canvas(at())}
          ${video(at())}<iframe style="${at()}; width: 40px; height: 24px; border: 0; background: red"></iframe>` + rows(30),
        `<textarea class="scrolled" style="${at()}; ${LIST}; border: 0; border-radius: 0; background: red; color: transparent; resize: none">${'a\n'.repeat(20)}</textarea>
          <div class="scrolled" style="${at()}; ${LIST}">${rows(9, 15)}</div>` + rows(30),
        // In boxes that don't change a thing.
        rows(10) + `<div class="scrolled" style="${LIST}">${rows(3) + part(at()) + rows(3)}</div>
          <div style="display: contents; transform: scale(2)">${part(at())}</div>
          <div class="host" data-html='${part(at()) + canvas(at())}<slot></slot>'>${part(at())}</div>` + rows(18),
        // And in boxes that give it a place, so nothing has to change in the picture.
        rows(9) + ['transform: scale(1)', 'translate: 5px 5px', 'filter: opacity(1)', 'will-change: transform', 'contain: layout', 'perspective: 90px'].map(inAnchor).join('') + rows(15)
      )}
      ${box('position: fixed; inset: 100px 0 0; opacity: 0.2')}
    </div>
    ${room(800)}`;
};

for (const [name, top] of [['a page that is', 300], ["a page that isn't", 0]] as const) {
  test(`fixed parts are where they are on screen, in ${name} scrolled`, async ({ render, page }) => {
    const target = await render(fixed());
    await prepare(page, 0, top);
    await expectSameLook(page, target);
  });
}

test('absolute parts are where they are on screen, whatever they get their place from', async ({ render, page }) => {
  const at = (column: number, top = 350) => `position: absolute; left: ${50 + 60 * column}px; top: ${top}px`;
  const target = await render(`
    ${room(100)}
    <div id="target" style="${COLUMNS}; margin: 0 40px">
      ${columns(
        part(at(0)) + rows(25),
        part('position: absolute; right: 60px; bottom: 60px') + part('position: absolute; inset: 50% 10%; margin: 1.25%; max-width: 2.5%') + rows(25),
        part('position: absolute; inset: 0; margin: auto') + rows(25),
        rows(8) + part('position: absolute; margin-left: 10px') + `<dialog open style="left: 235px; padding: 0; border: 0; margin: 40px 0; width: 30px; height: 30px; background: red"></dialog>` + rows(17),
        part(`${at(4)}; transform: rotate(180deg) translate(5px, 5px)`, small('position: absolute; right: 5px; bottom: 5px')) + rows(25),
        canvas(at(5)) + video(at(5, 450)) + `<svg width="40" height="24" style="${at(5, 400)}; background: red"></svg>` + rows(25),
        rows(8) + box('position: relative; height: 60px', small('position: absolute; right: 10%; bottom: 10%')) + rows(8),
        box('position: sticky; top: 20px; height: 60px', small('position: absolute; right: 5px; bottom: 5px')) + rows(20),
        // The copy of a scrolled box gets a position, also if it has none on the page.
        rows(6) + `<div class="scrolled" style="${LIST}">${rows(3) + part(at(8, 460)) + rows(3)}</div>` + rows(10),
        rows(6) + `<div class="scrolled" style="${LIST}; position: relative">${rows(3) + small('position: absolute; top: 40px; left: 9px') + rows(3)}</div>` + rows(10)
      )}
    </div>
    ${room(800)}`);
  await prepare(page, 0, 200);
  await expectSameLook(page, target);
});

test('sticky parts are where they are on screen', async ({ render, page }) => {
  const cells = (tag: string, style = '') => `<${tag} style="padding: 0; height: 30px; background: red; ${style}"></${tag}><${tag} style="padding: 0; background: navy; ${style}"></${tag}>`;
  const table = (head: string) => `<table style="width: 60px; border-spacing: 0">${head}<tbody>${`<tr>${cells('td', 'background: teal')}</tr><tr>${cells('td')}</tr>`.repeat(14)}</tbody></table>`;
  const top = 'position: sticky; top: 10px';
  const target = await render(`
    ${room(100)}
    <div id="target" style="${COLUMNS}; border: 10px solid; padding: 5px">
      ${columns(
        part(top) + rows(30),
        rows(3) + part(`${top}; margin: 10px 5px`) + rows(27),
        // Stuck to the end of its box, and not stuck yet.
        box('padding: 5px', part(top) + rows(7)) + rows(8) + part(top) + rows(5),
        rows(25) + part('position: sticky; bottom: 10%'),
        part(top, part('position: sticky; top: 40px; width: 12px')) + part('position: sticky; top: 60px') + rows(28),
        `<section>${part(top) + rows(9)}</section>`.repeat(3),
        table(`<thead style="position: sticky; top: 0"><tr>${cells('th')}</tr></thead>`),
        table(`<thead><tr>${cells('th', 'position: sticky; top: 0')}</tr></thead>`),
        // It sticks to these boxes instead of the page, also in the picture.
        rows(8) + `<div class="scrolled" style="${LIST}">${part('position: sticky; top: 5px') + rows(5)}</div><div style="overflow: hidden">${part(top) + rows(4)}</div>` + rows(12),
        `<div style="overflow: clip">${part(top) + rows(20)}</div>`,
        rows(2) + box('transform: translate(5px, 9px) scale(1, 2); transform-origin: 0 0', part(top) + rows(9)) + rows(10),
        rows(2) + part(`${top}; transform: translate(5px, 10px) rotate(90deg)`) + rows(25),
        part(`${top}; zoom: 1.5`) + rows(25),
        // Margins that depend on the room, or that stick out.
        `<div style="display: flex; flex-direction: column; height: 1100px">${rows(1) + part('position: sticky; bottom: 20px; margin: auto auto 0')}</div>`,
        rows(2) + part(`${top}; margin: 5% 10%`) + rows(25),
        box(top, part('margin-bottom: 20px')) + rows(25),
        canvas(`${top}; display: block; margin: 0 auto`) + rows(20) + video('position: sticky; bottom: 90px; vertical-align: top') + rows(5),
        `<div class="host" data-html='${part(top)}<slot></slot>${rows(15)}'>${part('position: sticky; top: 50px')}</div>`
      )}
    </div>
    ${room(800)}`);
  await prepare(page, 0, 400);
  await expectSameLook(page, target);
});

test('parts are where they are on screen, in a page that is scrolled sideways', async ({ render, page }) => {
  const line = (html: string, attributes = '') => `<div ${attributes} style="height: 40px">${html}</div>`;
  const target = await render(`
    ${room(100)}
    <div id="target" style="width: 2000px; background: khaki">
      ${line(part('position: sticky; left: 20px'))}
      ${line(part('position: sticky; right: 700px; margin: 0 auto'))}
      ${line(part('position: sticky; right: 20px'), 'dir="rtl"')}
      ${line(part('position: sticky; left: 20px; top: 300px') + room(9), 'dir="rtl"')}
      ${line(`<div style="display: flex; justify-content: flex-end">${part('position: sticky; right: 90px')}</div>`)}
      ${line(part('position: fixed; left: 150px; top: 200px') + part('position: absolute; left: 550px; top: 250px'))}
      ${line(part('position: fixed; left: 250px; right: 90px; top: 200px') + part('position: fixed; inset: 200px auto auto 400px; margin: 5px'), 'dir="rtl"')}
      ${rows(20)}
    </div>
    ${room(1500)}`);
  await prepare(page, 330, 60);
  await expectSameLook(page, target);
});

/** Each of these gets a place on the screen, and has an element of its own to destroy. */
const element = (html: string, style = '', attributes = '') => `<div class="target ${attributes}" style="width: 80px; height: 80px; background: khaki; ${style}">${html}</div>`;
const FRAME = 'border: 5px solid; padding: 10px; width: 80px';
const setups: Array<(x: number, y: number) => string> = [
  // What gives the parts their place is around the element.
  () => box(`${FRAME}; position: relative`, element(part('position: absolute; right: 20px; bottom: 20px'))),
  () => box(`${FRAME}; transform: translate(0, 0)`, element(part('position: fixed; right: 20px; bottom: 20px') + part('position: absolute; top: 20px'))),
  () => box(`${FRAME}; will-change: transform; rotate: 90deg`, element(part('position: fixed; right: 20px; bottom: 20px'), 'border: 4px solid')),
  () => box(`${FRAME}; transform: scaleX(-1)`, element(part('position: fixed; right: 20px; bottom: 20px'))),
  () => box('scale: 2; transform-origin: 0 0; width: 60px; border: 2px solid', element(small('position: fixed; right: 5px; bottom: 5px') + small('position: sticky; top: 9px'), 'width: 60px; height: 60px')),
  () => `<div class="scrolled" style="${LIST}; width: 80px; height: 80px; position: relative; border: 5px solid">${room(30) + element(part('position: absolute; top: 60px; left: 9px') + part('position: sticky; top: 50px')) + room(90)}</div>`,
  // Or it is the element, but not in the picture, where that isn't moved.
  () => element(part('position: fixed; right: 20px; bottom: 10px'), 'translate: 5px 5px; border: 6px solid'),
  () => element(part('position: fixed; right: 20px; bottom: 10px') + part('position: absolute; left: 2px; top: 1px'), 'rotate: 90deg; border: 6px solid'),
  () => element(part('position: fixed; right: 20px; bottom: 10px'), 'scale: 1.5; transform-origin: 0 0; border: 6px solid'),
  // The element is what is fixed, sticky or absolute, and stays right.
  (x, y) => element(part(`position: fixed; left: ${x + 20}px; top: ${y + 30}px`) + small('position: absolute; right: 9px; bottom: 9px'), `position: fixed; left: ${x}px; top: ${y}px`),
  () => element(part('position: absolute; right: 20px; bottom: 10px'), 'position: absolute; left: 10px; top: 10px; border: 6px solid'),
  () => element(part('position: absolute; right: 20px; bottom: 10px') + part('position: sticky; bottom: 0'), 'position: sticky; top: 0; border: 6px solid'),
  (x, y) => canvas(`position: fixed; left: ${x}px; top: ${y}px`, 'class="target"') + canvas('position: absolute; right: 9px; bottom: 9px', 'class="target"'),
  (x, y) => video(`position: fixed; left: ${x}px; top: ${y}px`, 'class="target"') + video('position: sticky; top: 90px', 'class="target"'),
  // Zoomed, turned, scrolled, and without a background.
  (x, y) => element(small(`position: fixed; left: ${x / 2 + 20}px; top: ${y / 2 + 20}px`) + small('position: absolute; left: 5px; top: 9px'), 'zoom: 2; width: 50px; height: 50px'),
  (x, y) => box('zoom: 2', element(small(`position: fixed; left: ${x / 2 + 20}px; top: ${y / 2 + 20}px`) + small('position: absolute; left: 5px; top: 9px'), 'width: 50px; height: 50px')),
  (x, y) => element(rows(3) + part(`position: fixed; left: ${x + 5}px; top: ${y + 30}px`) + small('position: absolute; left: 20px; top: 9px') + rows(3), LIST, 'scrolled'),
  () => element(rows(3) + small('position: absolute; left: 20px; top: 50px') + part('position: sticky; bottom: 9px'), `${LIST}; position: relative`, 'scrolled'),
  (x, y) => element(part(`position: fixed; z-index: -1; left: ${x + 20}px; top: ${y + 10}px`) + small('margin-left: 30px'), 'background: none; padding-top: 20px'),
  (x, y) => `<div style="display: contents; transform: scale(2)">${element(part(`position: fixed; left: ${x + 20}px; top: ${y + 50}px`))}</div>`,
];

test('parts are where they are on screen, whatever is done to the element and what is around it', async ({ render, page }) => {
  await render(room(1500) + setups.map((setup, index) => {
    const [x, y] = [20 + 150 * (index % 8), 20 + 180 * Math.floor(index / 8)];
    // A place of its own on the page, which only counts for absolute parts.
    return `<div style="position: absolute; left: ${x}px; top: ${y + 300}px; width: 130px; height: 160px">${setup(x, y)}</div>`;
  }).join(''));
  await prepare(page, 0, 300);
  await freezeWithoutCracks(page);
  const before = await page.screenshot();
  await page.locator('.target').evaluateAll((elements) => elements.forEach((element) => void window.DOMolition.shatter(element as HTMLElement)));
  // A canvas is added and painted in one go.
  await expect(page.locator('canvas[data-domolition]')).toHaveCount(await page.locator('.target').count());
  expect(await differentPixels(page, before, await page.screenshot())).toBe(0);
});

test('a whole page looks the same as on screen, and nothing on it is touched', async ({ render, page }) => {
  const target = await render(`
    <div id="target" style="background: khaki">
      <header style="position: fixed; inset: 0 0 auto; height: 50px; background: teal"></header>
      <nav style="position: sticky; top: 50px; height: 30px; background: navy"></nav>
      ${rows(50)}
      ${part('position: fixed; right: 20px; bottom: 20px')}
      ${box('position: fixed; inset: 0; opacity: 0.2')}
    </div>`);
  await prepare(page, 0, 700);
  await page.evaluate(() => {
    const seen: string[] = [];
    // The scroll event of the line above comes a frame later.
    requestAnimationFrame(() => requestAnimationFrame(() => document.addEventListener('scroll', () => seen.push('scroll event'), true)));
    new MutationObserver((records) => {
      for (const { type, attributeName, target } of records) seen.push(`${type} ${attributeName} ${(target as Element).id}`);
    }).observe(document.querySelector('#target')!, { attributes: true, childList: true, subtree: true });
    Object.assign(window, { seen });
  });
  // Put back while the picture is taken, then during the effect, and then destroyed once more.
  await (await shatter(target)).reset();
  const run = await shatter(target);
  await run.canvas();
  await run.reset();
  await expectSameLook(page, target);
  // Only what hiding the element itself writes.
  const seen = await page.evaluate(() => (window as unknown as { seen: string[] }).seen);
  expect(seen.filter((change) => !/^attributes (style|inert) target$/.test(change))).toEqual([]);
});

test('an open popover and dialog in the element are where they are on screen', async ({ render, page }) => {
  const RED: Color = [200, 0, 0];
  const BLUE: Color = [0, 0, 200];
  const target = await render(`
    ${room(100)}
    <style>::backdrop { display: none } :is(dialog, [popover]) { padding: 0; border: 0; outline: 0; width: 80px; height: 40px }</style>
    <div id="target" style="background: khaki">
      ${rows(40)}
      <dialog style="background: rgb(${RED})"></dialog>
      <div popover="manual" style="margin: 200px; background: rgb(${BLUE})"></div>
    </div>
    ${room(800)}`);
  await prepare(page, 0, 300);
  await page.evaluate(() => {
    document.querySelector('dialog')!.showModal();
    document.querySelector<HTMLElement>('[popover]')!.showPopover();
  });
  const places = [await page.locator('dialog').boundingBox(), await page.locator('[popover]').boundingBox()];
  // These stay on the page, in front of the effect. So this looks at the picture itself.
  const run = await shatter(target, { effect: 'glass', shardCount: 4 });
  await expectPaintedAt(run, RED, places[0]);
  await expectPaintedAt(run, BLUE, places[1]);
});
