import { css, expect, expectPaintedAt, expectSameLook, IMAGE_COLOR, imageIn, shatter, test, type Color } from './helpers';

const TEAL: Color = [0, 128, 128];
const RED: Color = [200, 0, 0];
const BLUE: Color = [0, 0, 200];

test("keeps the element's own background colour", async ({ render }) => {
  const target = await render(`<div id="target" style="width: 200px; height: 120px; background: ${css(TEAL)}"></div>`);
  const box = await target.boundingBox();
  const run = await shatter(target, { shardCount: 4 });
  await expectPaintedAt(run, TEAL, box);
});

// A block in two opposite corners shows whether the picture moved, in any direction.
const corners = (style: string) => `
  <div id="target" style="width: 200px; height: 120px; display: flex; justify-content: space-between; ${style}">
    <div id="first" style="width: 40px; height: 40px; background: ${css(RED)}"></div>
    <div id="last" style="width: 40px; height: 40px; background: ${css(BLUE)}; align-self: flex-end"></div>
  </div>`;

const placements = {
  'no offset': '',
  margins: 'margin: 70px 0 0 90px',
  'position: absolute': 'position: absolute; top: 80px; left: 150px',
  'position: fixed': 'position: fixed; right: 30px; bottom: 40px',
  'the translate property': 'translate: 110px 60px',
  'transform: translate()': 'transform: translate(110px, 60px)',
};

for (const [name, style] of Object.entries(placements)) {
  test(`draws the element in the right place with ${name}`, async ({ render, page }) => {
    const target = await render(corners(style));
    const first = await page.locator('#first').boundingBox();
    const last = await page.locator('#last').boundingBox();
    const run = await shatter(target, { shardCount: 4 });
    await expectPaintedAt(run, RED, first);
    await expectPaintedAt(run, BLUE, last);
  });
}

const badImages = {
  'from another site without CORS': (otherSite: string) => `<img src="${otherSite}/image.svg" width="40" height="40">`,
  'that is a 404': () => '<img src="/missing.png" width="40" height="40">',
  'with no src': () => '<img width="40" height="40">',
};

for (const [name, image] of Object.entries(badImages)) {
  test(`an image ${name} doesn't cancel the effect`, async ({ render, otherSite, page }) => {
    const target = await render(`
      <div id="target" style="width: 200px; height: 120px; display: flex; justify-content: space-between">
        ${image(otherSite)}
        <img id="good" src="/image.svg" width="40" height="40">
      </div>`);
    const good = await page.locator('#good').boundingBox();
    const run = await shatter(target, { shardCount: 4 });
    await run.canvas();
    await expect(target).toHaveCSS('opacity', '0');
    // The images that do work are still in the picture.
    await expectPaintedAt(run, IMAGE_COLOR, good);
  });
}

// The two images below have the same address, apart from the part after `?`.
const imageKinds = {
  '<img>': (color: Color) => `<img src="${imageIn(color)}" width="40" height="40">`,
  'background-image': (color: Color) =>
    `<div style="width: 40px; height: 40px; background-image: url('${imageIn(color)}')"></div>`,
};

for (const [name, image] of Object.entries(imageKinds)) {
  test(`draws each element's own ${name} when only the part after ? differs`, async ({ render, page }) => {
    await render(`
      <div id="first" style="width: 40px; height: 40px">${image(RED)}</div>
      <div id="second" style="width: 40px; height: 40px">${image(BLUE)}</div>`);
    for (const [id, color] of [['#first', RED], ['#second', BLUE]] as const) {
      const element = page.locator(id);
      const box = await element.boundingBox();
      const run = await shatter(element, { shardCount: 4 });
      await expectPaintedAt(run, color, box);
    }
  });
}

test('draws both images in one element when only the part after ? differs', async ({ render, page }) => {
  // One behind the other, so they are read in turn. Side by side they would be read at the same time.
  const target = await render(`
    <div id="target" style="width: 120px; height: 40px; background: url('${imageIn(RED)}') no-repeat">
      <img src="${imageIn(BLUE)}" width="40" height="40" style="display: block; margin-left: auto">
    </div>`);
  const box = await target.boundingBox();
  const image = await page.locator('#target img').boundingBox();
  const run = await shatter(target, { shardCount: 4 });
  await expectPaintedAt(run, RED, { ...box!, width: 40 });
  await expectPaintedAt(run, BLUE, image);
});

test("the element's own transition doesn't fade it out under the effect", async ({ render }) => {
  // In a style sheet, so nothing about it is inline.
  const target = await render(`
    <style>#target { width: 200px; height: 120px; background: ${css(TEAL)}; transition: all 5s }</style>
    <div id="target"></div>`);
  const run = await shatter(target);
  await run.canvas();
  expect(await target.evaluate((element) => getComputedStyle(element).opacity)).toBe('0');

  await run.reset();
  expect(await target.getAttribute('style')).toBeFalsy();
  await expect(target).toHaveCSS('transition-duration', '5s');
});

// Straight edges on whole pixels, so the picture can be compared to the pixel. A blurred edge would show too.
const card = (style = '') => `
  <div id="target" style="width: 160px; height: 160px; background: ${css(TEAL)}; ${style}">
    <div style="width: 40px; height: 40px; background: ${css(RED)}"></div>
    <div style="width: 40px; height: 40px; margin: 80px 0 0 120px; background: ${css(BLUE)}"></div>
  </div>`;

const scales: Record<string, [parent: string, own?: string]> = {
  'inside something with transform: scale(0.5)': ['transform: scale(0.5)'],
  'inside something with transform: scale(2)': ['transform: scale(2)'],
  'inside something scaled differently each way': ['transform: scale(2, 0.5)'],
  'inside something with the scale property': ['scale: 0.5'],
  'inside something with zoom: 0.5': ['zoom: 0.5'],
  'inside something with zoom: 2': ['zoom: 2'],
  'with its own scale': ['', 'transform: scale(1.5) translate(20px, 20px)'],
  'with its own scale property': ['', 'scale: 0.5'],
  'with its own zoom': ['', 'zoom: 2'],
  'that is mirrored': ['', 'transform: scaleX(-1)'],
  'with its own scale, inside something scaled': ['transform: scale(2)', 'transform: scale(0.5)'],
  // A quarter turn, so the edges stay straight.
  'with its own rotation': ['', 'transform: rotate(90deg)'],
  'with its own rotation, inside something scaled': ['transform: scale(0.5)', 'transform: rotate(90deg)'],
};

for (const [name, [parent, own]] of Object.entries(scales)) {
  test(`looks the same as on screen: an element ${name}`, async ({ render, page }) => {
    const target = await render(`<div style="padding: 40px; width: 160px; transform-origin: 0 0; ${parent}">${card(own)}</div>`);
    await expectSameLook(page, target);
  });
}

test('draws an inline element', async ({ render }) => {
  const target = await render(`
    <div style="font: 40px monospace">
      <span id="target" style="background: ${css(TEAL)}; color: transparent">Goodbye</span>
    </div>`);
  const box = await target.boundingBox();
  const run = await shatter(target, { shardCount: 4 });
  await expectPaintedAt(run, TEAL, box);
});

test("what is in a <noscript> isn't in the picture", async ({ render, page }) => {
  const target = await render(`
    <div id="target" style="width: 200px; background: teal">
      <noscript>Please turn on JavaScript</noscript>
      <div style="height: 40px; background: orange"></div>
      <noscript><img src="/image.svg"></noscript>
      <div style="height: 40px; background: khaki"></div>
    </div>`);
  await expectSameLook(page, target);
});
