import type { Page } from '@playwright/test';
import { differentPixels, expect, expectSameLook, freezeWithoutCracks, test } from './helpers';

// Minimum and maximum sizes of the element itself. Nothing here depends on this, and WebKit would use 2, which is a lot slower.
test.use({ deviceScaleFactor: 1 });

/** These have a size in percent of the element. */
const PARTS = `
  <div style="width: 40%; max-width: 90%; height: 30%; background: teal"></div>
  <div style="width: 90%; max-width: 50%; height: 90%; max-height: 40%; background: navy"></div>`;
const SIZE = 'width: 100px; height: 60px; background: orange';
const FRAME = 'padding: 5px; border: 3px solid crimson';
const element = (style: string, html = PARTS) => `<div class="target" style="${SIZE}; ${style}">${html}</div>`;
const inside = (style: string, html: string) => `<div style="${style}">${html}</div>`;

const styles = [
  'max-width: 90%',
  'max-width: calc(100% - 2rem)',
  'max-width: min(90%, 300px)',
  'max-height: 90%',
  'max-height: calc(100% - 2rem)',
  `min-width: 100%; ${FRAME}`,
  `min-height: 100%; ${FRAME}`,
  // Here the limits do change the size on the page.
  'max-width: 50%; max-height: 40%',
  'width: 10px; min-width: 60%; min-height: 80%',
  'width: 10px; min-width: calc(50% + 20px)',
  // The other names for these, and with vertical text, where they are the other way round.
  'max-inline-size: 90%',
  'max-block-size: 90%',
  'writing-mode: vertical-rl; max-inline-size: 90%',
  'writing-mode: vertical-rl; max-block-size: 90%',
  `writing-mode: vertical-lr; min-block-size: 100%; ${FRAME}`,
  `max-width: 90%; max-height: 90%; ${FRAME}`,
  `max-width: 90%; max-height: 90%; ${FRAME}; box-sizing: border-box`,
  // As big as what is in it.
  'width: 10px; min-width: max-content; max-width: 90%',
  'width: 10px; min-width: fit-content; max-width: 90%',
  'height: auto; aspect-ratio: 2 / 1; max-width: 90%; max-height: 90%',
  ...['flex', 'grid', 'inline-block', 'table', 'list-item'].map((display) => `display: ${display}; max-width: 90%; max-height: 90%; vertical-align: top; list-style: none`),
  'position: absolute; inset: 0; width: auto; height: auto; max-width: 60%; max-height: 60%',
  'position: relative; left: 5px; margin: 0 auto; max-width: 90%',
  'float: right; max-width: 90%',
  `overflow: scroll; max-width: 90%; max-height: 90%; ${FRAME}`,
  // Turned, scaled and zoomed.
  'rotate: 90deg; max-width: 90%; max-height: 90%',
  `rotate: 90deg; min-width: 60%; max-width: 64%; ${FRAME}`,
  'scale: -1 1; max-width: 90%',
  'zoom: 1.5; width: 80px; max-width: 90%',
];

const around = [
  inside('display: flex', element('flex: 1; max-width: 60%')),
  inside('display: flex; height: 100px', element('flex: 0 0 66.6667%; max-width: 66.6667%; box-sizing: border-box; padding: 0 15px')),
  inside('display: flex; flex-direction: column; height: 100px', element('flex: 1; max-height: 70%; min-height: 20%')),
  inside('display: grid; grid-template: 100px / 140px', element('width: auto; height: auto; max-width: 80%; max-height: 80%')),
  inside('zoom: 1.5; width: 120px', element('max-width: 90%')),
  // At 1.2 some edges are between two pixels. Firefox and WebKit draw those differently in a picture, also without limits.
  inside('scale: 1.5; transform-origin: 0 0; width: 120px; height: 80px', element('max-width: 90%; max-height: 90%')),
  inside('rotate: 90deg; height: 100px', element('max-width: 90%; max-height: 90%')),
];

const WIDE = '<div style="width: 400px; height: 20px; background: linear-gradient(90deg, teal, navy)"></div>';
const table = (cell: string) => `<table style="border-spacing: 0"><tr>${cell}<td style="width: 10px; background: khaki"></td></tr></table>`;
const BOTH = 'max-width: 90%; max-height: 90%';
const kinds = [
  ...[BOTH, `width: auto; min-width: 60%`, `height: auto; aspect-ratio: 2 / 1; ${BOTH}`, `object-fit: cover; ${BOTH}`, `object-fit: contain; ${BOTH}; ${FRAME}`, `${BOTH}; rotate: 90deg`]
    .map((style) => `<img class="target" src="/image.svg" style="${SIZE}; ${style}">`),
  `<video class="target" style="${SIZE}; ${BOTH}"></video>`,
  `<canvas class="target" width="100" height="60" style="${SIZE}; ${BOTH}; ${FRAME}"></canvas>`,
  `<iframe class="target" style="${SIZE}; ${BOTH}; border: 3px solid crimson"></iframe>`,
  `<button class="target" style="${SIZE}; ${BOTH}; border: 0; border-radius: 0"></button>`,
  `<input class="target" style="${SIZE}; ${BOTH}; border: 3px solid crimson; border-radius: 0">`,
  `<textarea class="target" style="${SIZE}; ${BOTH}; border: 3px solid crimson; border-radius: 0; resize: none"></textarea>`,
  `<fieldset class="target" style="${SIZE}; ${BOTH}; ${FRAME}; margin: 0">${PARTS}</fieldset>`,
  ...['', '; rotate: 90deg'].map((style) => `<svg class="target" style="${SIZE}; ${BOTH}${style}"><rect width="50%" height="50%" fill="teal"/></svg>`),
  ...[BOTH, 'width: 10px; min-width: 80%', `${BOTH}; rotate: 90deg`].map((style) =>
    `<table class="target" style="${SIZE}; border-spacing: 0; ${style}"><tr><td style="background: teal"></td><td></td></tr></table>`),
  // A cell is never smaller than what is in it, unless it has a maximum size.
  ...['max-width: 60px', 'max-width: 0; width: 100%', 'max-width: 90%'].map((style) =>
    table(`<td class="target" style="background: orange; ${FRAME}; overflow: hidden; ${style}">${style.includes('90%') ? PARTS : WIDE}</td>`)),
];

/** Destroys them all, each in a box of its own, and checks that nothing on the page changes. */
const expectAllWhole = async (page: Page, render: (html: string) => Promise<unknown>, elements: string[]) => {
  const boxes = elements.map((_, index) => ({ x: 180 * (index % 7), y: 130 * Math.floor(index / 7), width: 180, height: 130 }));
  // Turned elements stick out at the top.
  await render(elements.map((html, index) =>
    `<div style="position: absolute; left: ${boxes[index].x + 5}px; top: ${boxes[index].y + 25}px; width: 150px; height: 100px">${html}</div>`).join(''));
  await freezeWithoutCracks(page);
  const look = () => Promise.all(boxes.map((clip) => page.screenshot({ clip })));
  const before = await look();
  await page.locator('.target').evaluateAll((elements) => elements.forEach((element) => void window.DOMolition.shatter(element as HTMLElement)));
  // A canvas is added and painted in one go.
  await expect(page.locator('canvas[data-domolition]')).toHaveCount(elements.length);
  const after = await look();
  for (const [index, html] of elements.entries()) expect.soft(await differentPixels(page, before[index], after[index]), html).toBe(0);
};

test('an element with a minimum or maximum size is whole in the picture', async ({ render, page }) => {
  await expectAllWhole(page, render, styles.map((style) => element(style)));
});

test('an element with a minimum or maximum size is whole, whatever is around it and of any kind', async ({ render, page }) => {
  await expectAllWhole(page, render, [...around, ...kinds]);
});

// Browsers give a modal dialog a maximum size that is a part of the window.
const DIALOG = 'border: 0; outline: 0; background: orange';
for (const [name, open, html] of [
  ['modal dialog', 'showModal', (style: string) => `<dialog id="target" style="${DIALOG}; ${style}">${PARTS}</dialog>`],
  ['dialog that is not modal', 'show', (style: string) => `<dialog id="target" style="${DIALOG}; max-width: calc(100% - 38px); ${style}">${PARTS}</dialog>`],
  ['popover', 'showPopover', (style: string) => `<div popover id="target" style="${DIALOG}; max-width: 90%; max-height: 90%; ${style}">${PARTS}</div>`],
] as const) {
  test(`a ${name} is whole in the picture`, async ({ render, page, site }) => {
    for (const style of ['padding: 0', 'padding: 16px', 'padding: 16px; box-sizing: border-box', 'padding: 0; width: 5000px; height: 5000px', 'padding: 0; rotate: 90deg']) {
      await test.step(style, async () => {
        await page.goto(site);
        const target = await render(html(`width: 300px; height: 160px; ${style}`));
        await target.evaluate((element, open) => (element as HTMLDialogElement)[open](), open);
        await expectSameLook(page, target);
      });
    }
  });
}
