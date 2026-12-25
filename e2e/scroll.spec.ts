import type { Page } from '@playwright/test';
import { css, expect, expectSameLook, shatter, test, type Color } from './helpers';

// Twenty rows of two blocks, every one in its own colour, so any shift shows.
const ROWS = Array.from({ length: 20 }, (_, row) => {
  const block = (color: Color) => `<div style="flex: none; width: 200px; background: ${css(color)}"></div>`;
  return `<div style="display: flex; width: 400px; height: 30px">${block([row * 12, 80, 160])}${block([80, 160, row * 12])}</div>`;
}).join('');
const LIST = 'width: 200px; height: 120px; overflow: auto';

const scroll = (page: Page, selector: string, left: number, top: number) =>
  page.locator(selector).evaluate((element, [left, top]) => {
    // Right-to-left lists scroll to the left, so there `left` is negative.
    element.scrollTo({ left, top, behavior: 'instant' });
    if (element.scrollLeft !== left || element.scrollTop !== top) throw new Error('The test could not scroll that far');
  }, [left, top]);

const lists: Record<string, [html: string, left: number, top: number]> = {
  'scrolled down': [`<div id="target" class="list" style="${LIST}">${ROWS}</div>`, 0, 75],
  'scrolled sideways': [`<div id="target" class="list" style="${LIST}">${ROWS}</div>`, 130, 0],
  'scrolled both ways, with a border and padding': [
    `<div id="target" class="list" style="${LIST}; border: 5px solid black; padding: 20px">${ROWS}</div>`, 130, 75,
  ],
  'with something scrolled inside': [
    `<div id="target" style="width: 240px; padding: 20px; background: teal"><div class="list" style="${LIST}">${ROWS}</div></div>`, 130, 75,
  ],
  'scrolled with overflow: hidden': [`<div id="target" class="list" style="${LIST}; overflow: hidden">${ROWS}</div>`, 130, 75],
  'scrolled from right to left': [`<div id="target" class="list" dir="rtl" style="${LIST}">${ROWS}</div>`, -130, 75],
  'scrolled, with a sticky header': [
    `<div id="target" class="list" style="${LIST}"><div style="position: sticky; top: 0; height: 20px; background: black"></div>${ROWS}</div>`, 0, 75,
  ],
  'scrolled, with its own snap points and smooth scrolling': [
    `<style>.list > div { scroll-snap-align: start }</style>
     <div id="target" class="list" style="${LIST}; scroll-snap-type: y proximity; scroll-padding: 7px; scroll-behavior: smooth">${ROWS}</div>`, 0, 83,
  ],
  'scrolled, inside something scaled': [
    `<div style="transform: scale(2); transform-origin: 0 0"><div id="target" class="list" style="${LIST}">${ROWS}</div></div>`, 130, 75,
  ],
};

for (const [name, [html, left, top]] of Object.entries(lists)) {
  test(`looks the same as on screen: an element ${name}`, async ({ render, page }) => {
    const target = await render(html);
    await scroll(page, '.list', left, top);
    await expectSameLook(page, target);
  });
}

for (const [name, left, top] of [['scrolled', 130, 75], ['unscrolled', 0, 0]] as const) {
  test(`looks the same as on screen: a scrolled list with ${name} lists inside`, async ({ render, page }) => {
    // Two inside, the same size apart from their borders.
    const target = await render(`
      <div id="target" style="${LIST}; width: 260px; height: 200px">
        <div style="height: 90px; background: teal"></div>
        <div class="inner" style="${LIST}">${ROWS}</div>
        <div class="inner" style="${LIST}; border: 5px solid black">${ROWS}</div>
        <div style="height: 300px; background: orange"></div>
      </div>`);
    await scroll(page, '.inner >> nth=0', left, top);
    await scroll(page, '.inner >> nth=1', left, top);
    await scroll(page, '#target', 0, 110);
    await expectSameLook(page, target);
  });
}

test('keeps an SVG that has overflow: auto', async ({ render, page }) => {
  const target = await render(`
    <div id="target" style="width: 200px; height: 120px; background: teal">
      <svg width="80" height="80" style="display: block; overflow: auto"><rect width="80" height="40" fill="orange"/></svg>
    </div>`);
  await expectSameLook(page, target);
});

test('the page is not touched while the picture of a scrolled list is taken', async ({ render, page }) => {
  const target = await render(`
    <div id="target" style="width: 240px"><div class="list" style="${LIST}">${ROWS}</div></div>`);
  await scroll(page, '.list', 130, 75);
  // The scroll event of the line above comes a frame later.
  await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
  await page.evaluate(() => {
    const list = document.querySelector('.list')!;
    const seen: string[] = [];
    list.addEventListener('scroll', () => seen.push('scroll event'));
    new MutationObserver((records) => {
      for (const { type, attributeName } of records) seen.push(`${type} ${attributeName ?? ''}`);
    }).observe(document.querySelector('#target')!, { attributes: true, childList: true, subtree: true });
    Object.assign(window, { seen, list });
  });

  const run = await shatter(target);
  await run.canvas();
  await run.reset();
  const after = await page.evaluate(() => {
    const { seen, list } = window as unknown as { seen: string[]; list: Element };
    return { seen, left: list.scrollLeft, top: list.scrollTop, copy: (list.cloneNode(true) as Element).outerHTML === list.outerHTML };
  });
  // Only what hiding the element itself writes: its style, and `inert`.
  expect(after.seen.filter((change) => !/^attributes (style|inert)$/.test(change))).toEqual([]);
  expect(after).toMatchObject({ left: 130, top: 75, copy: true });
});

for (const outcome of ['worked', 'failed'] as const) {
  test(`no element keeps our cloneNode() after a capture that ${outcome}`, async ({ render, page, otherSite }) => {
    // html-to-image copies these two without calling their cloneNode().
    const target = await render(`
      <div id="target" class="list" style="${LIST}">
        <iframe style="overflow: auto; width: 50px; height: 50px"></iframe>
        <canvas style="overflow: auto" width="50" height="50"></canvas>
        <img src="${otherSite}/image.svg" width="40" height="40">
        ${ROWS}
      </div>`);
    await scroll(page, '.list', 0, 75);
    if (outcome === 'failed') {
      // With an image from another site drawn on it, a canvas can't be read.
      await page.locator('canvas').evaluate((canvas) =>
        (canvas as HTMLCanvasElement).getContext('2d')!.drawImage(document.querySelector('img')!, 0, 0)
      );
    }

    const run = await shatter(target);
    if (outcome === 'failed') await expect(run.finished()).rejects.toThrow();
    else await run.canvas();
    const kept = await target.evaluate((element) =>
      [element, ...element.querySelectorAll('*')].filter((node) => Object.hasOwn(node, 'cloneNode')).map((node) => node.tagName)
    );
    expect(kept).toEqual([]);
  });
}
