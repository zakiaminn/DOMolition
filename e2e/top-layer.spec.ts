import type { Locator, Page } from '@playwright/test';
import { differentPixels, expect, expectSameLook, freezeWithoutCracks, shatter, test } from './helpers';

const card = (attributes = 'id="target"') => `
  <div ${attributes} style="width: 200px; height: 120px; background: teal">
    <div style="width: 40px; height: 40px; background: orange"></div>
  </div>`;
const BOX = 'margin: 60px; padding: 20px; border: 0; outline: 0; background: lightblue';
const DIALOG = `<dialog id="box" style="${BOX}">${card()}</dialog>`;

const canvases = (page: Page) => page.locator('canvas[data-domolition]');
const openDialog = (page: Page) => page.locator('dialog').evaluate((dialog) => (dialog as HTMLDialogElement).showModal());
const isDialogOpen = (page: Page) => page.locator('dialog').evaluate((dialog) => (dialog as HTMLDialogElement).open);
const openPopover = (page: Page) => page.locator('[popover]').evaluate((popover) => (popover as HTMLElement).showPopover());
// Browsers only allow fullscreen after a click.
const openFullscreen = async (page: Page) => {
  await page.locator('#box').evaluate((box) => addEventListener('click', () => void box.requestFullscreen(), { once: true }));
  await page.mouse.click(5, 5);
  await page.waitForFunction(() => document.fullscreenElement);
};

// The popovers are "auto" ones, so these also show that the effect doesn't close them.
const places: Record<string, [html: string, open: (page: Page) => Promise<void>]> = {
  'in a modal dialog': [DIALOG, openDialog],
  'that is a modal dialog': [`<dialog id="target" style="${BOX}">${card('')}</dialog>`, openDialog],
  'in a popover': [`<div popover style="${BOX}">${card()}</div>`, openPopover],
  'that is a popover': [`<div popover id="target" style="${BOX}">${card('')}</div>`, openPopover],
  'in a fullscreen element': [`<div id="box" style="background: lightblue">${card()}</div>`, openFullscreen],
};

for (const [name, [html, open]] of Object.entries(places)) {
  test(`plays in front of everything, exactly over an element ${name}`, async ({ render, page }) => {
    const target = await render(html);
    await open(page);
    await expectSameLook(page, target);
  });
}

test('plays in front of a dialog that is inside a web component', async ({ render, page }) => {
  const target = await render(`<div id="host">${card()}</div>`);
  await page.locator('#host').evaluate((host, style) => {
    const shadow = host.attachShadow({ mode: 'open' });
    shadow.innerHTML = `<dialog style="${style}"><slot></slot></dialog>`;
    shadow.querySelector('dialog')!.showModal();
  }, BOX);
  await expectSameLook(page, target);
});

test("the page's own popover and backdrop styles don't change the effect", async ({ render, page }) => {
  const target = await render(`
    <style>
      [popover] { max-width: 300px; box-shadow: 0 0 40px black; opacity: 0.5; transform: scale(0.9) }
      ::backdrop { background: rgba(0, 0, 0, 0.5) }
    </style>
    ${DIALOG}`);
  await openDialog(page);
  await expectSameLook(page, target);
});

for (const { zIndex, inFront } of [
  { zIndex: 5, inFront: false },
  { zIndex: 20, inFront: true },
]) {
  test(`on the page, zIndex ${zIndex} plays ${inFront ? 'in front of' : 'behind'} something with z-index 10`, async ({ render, page }) => {
    const target = await render(card());
    const clip = (await target.boundingBox())!;
    const alone = await page.screenshot({ clip });
    await render('<div style="position: fixed; inset: 0; z-index: 10; background: crimson"></div>');
    const cover = await page.screenshot({ clip });
    await freezeWithoutCracks(page);

    const run = await shatter(target, { zIndex });
    await run.canvas();
    expect(await differentPixels(page, inFront ? alone : cover, await page.screenshot({ clip }))).toBe(0);
  });
}

test('an effect on the page stays behind an open modal dialog', async ({ render, page }) => {
  // The dialog covers the card, so any part of the effect in front of it would show.
  const target = await render(`${card()}<dialog style="${BOX}; margin: 0; width: 400px; height: 300px"></dialog>`);
  await openDialog(page);
  await expectSameLook(page, target);
});

test('Escape still closes the dialog, and reset() still removes the canvas', async ({ render, page }) => {
  const target = await render(DIALOG);
  await openDialog(page);
  const run = await shatter(target, { effect: 'slice' });
  await run.canvas();

  await page.keyboard.press('Escape');
  await expect.poll(() => isDialogOpen(page)).toBe(false);
  // The rubble stays until reset(), as it does on the page.
  await run.finished();
  await expect(canvases(page)).toHaveCount(1);

  await run.reset();
  await expect(canvases(page)).toHaveCount(0);
  await expect(target).toHaveCSS('opacity', '1');
});

test('clearRubbleAfter removes the canvas in front of a dialog', async ({ render, page }) => {
  const target = await render(DIALOG);
  await openDialog(page);
  const run = await shatter(target, { effect: 'slice', clearRubbleAfter: 100 });
  await run.finished();
  await expect(canvases(page)).toHaveCount(0);
  expect(await isDialogOpen(page)).toBe(true);
});

/** Like an older browser, where the unknown selector is an error. */
const withoutPopovers = (page: Page) =>
  page.evaluate(() => {
    const { supports } = CSS;
    const { matches } = Element.prototype;
    CSS.supports = (...query: [string]) => !query[0].includes(':popover-open') && supports(...query);
    Object.assign(Element.prototype, {
      matches(this: Element, selector: string) {
        if (selector.includes(':popover-open')) throw new SyntaxError(`'${selector}' is not a valid selector`);
        return matches.call(this, selector);
      },
    });
    Reflect.deleteProperty(HTMLElement.prototype, 'showPopover');
    Reflect.deleteProperty(HTMLElement.prototype, 'popover');
  });

test('without popovers, the effect in a dialog still runs', async ({ render, page }) => {
  const target = await render(DIALOG);
  await openDialog(page);
  await withoutPopovers(page);

  const run = await shatter(target, { effect: 'slice', zIndex: 5 });
  await run.finished();
  await expect(canvases(page)).toHaveCSS('z-index', '5');
  await run.reset();
  await expect(canvases(page)).toHaveCount(0);
});

test('without popovers, a dialog in the element stays as it is', async ({ render, page }) => {
  const target = await render(`<div id="target" style="width: 200px; height: 120px; background: teal"><dialog style="${BOX}"></dialog></div>`);
  await openDialog(page);
  await withoutPopovers(page);
  const run = await shatter(target, { effect: 'slice', zIndex: 5 });
  await run.canvas();
  await expect(canvases(page)).toHaveCSS('z-index', '5');
  await expect(page.locator('dialog')).toHaveCSS('opacity', '1');
});
