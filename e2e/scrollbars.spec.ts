import { differentPixels, expect, expectSameLook, freezeWithoutCracks, shatter, test } from './helpers';

// Playwright hides Chromium's scrollbars. On most computers with a mouse they do show, and take up room.
test.use({ launchOptions: { ignoreDefaultArgs: ['--hide-scrollbars'] } });

const ROWS = '<div style="width: 400px; height: 30px; background: teal"></div><div style="width: 400px; height: 30px; background: orange"></div>'.repeat(10);
const list = (attributes: string, style = '') =>
  `<div ${attributes} style="width: 200px; height: 120px; overflow: auto; ${style}">${ROWS}</div>`;

for (const [name, html] of [
  ['a list', list('id="target" class="list"')],
  [
    'an element with two lists inside',
    `<div id="target" style="width: 240px; padding: 20px; background: lightblue">
      ${list('class="list"')} ${list('class="list"', 'border: 5px solid black')}
    </div>`,
  ],
]) {
  for (const top of [0, 75]) {
    test(`${name} with scrollbars looks the same as on screen, scrolled ${top}px down`, async ({ render, page }) => {
      const target = await render(html);
      await page.locator('.list').evaluateAll((lists, top) => lists.forEach((list) => list.scrollTo(0, top)), top);
      await freezeWithoutCracks(page);
      const before = await page.screenshot();
      const run = await shatter(target);
      await run.canvas();
      // The round ends of the scrollbars are smoothed a little differently.
      expect(await differentPixels(page, before, await page.screenshot())).toBeLessThan(100);
    });
  }
}

// Many sites have this rule for everything that looks like an image.
test('the effect isn\'t squeezed next to a scrollbar by canvas { max-width: 100% }', async ({ render, page }) => {
  // Blocks, and not a gradient: WebKit on Linux draws thin stripes a bit differently in a picture.
  const blocks = ['teal', 'orange'].map((color) => `<div style="width: 20px; height: 120px; background: ${color}"></div>`).join('');
  const target = await render(`<style>canvas { max-width: 100% }</style>
    <div id="target" style="display: flex; width: 600px">${blocks.repeat(15)}</div>
    <div style="height: 3000px"></div>`);
  await expectSameLook(page, target);
});
