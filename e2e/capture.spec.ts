import { css, expect, expectPaintedAt, IMAGE_COLOR, shatter, test, type Color } from './helpers';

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
