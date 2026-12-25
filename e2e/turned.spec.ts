import type { DestructionEffect } from '../src/vanilla';
import { differentPixels, expect, expectSameLook, freezeWithoutCracks, shatter, test } from './helpers';

// Two blocks in opposite corners, so any shift or cut-off corner shows.
const BLOCKS = `
  <div style="width: 60px; height: 40px; background: orange"></div>
  <div style="width: 60px; height: 40px; margin: 80px 0 0 240px; background: navy"></div>`;
const card = (style = '') => `<div id="target" style="width: 300px; height: 160px; background: teal; ${style}">${BLOCKS}</div>`;
const inside = (style: string, html: string) => `<div style="width: 300px; height: 160px; padding: 150px; ${style}">${html}</div>`;

const turned: Record<string, string> = {
  'with transform: rotate()': inside('', card('transform: rotate(12deg)')),
  'with the rotate property, scaled': inside('', card('rotate: -30deg; scale: 1.2 0.8')),
  'with a matrix()': inside('', card('transform: matrix(0.9, 0.3, -0.2, 0.8, 20, 30)')),
  'that is skewed': inside('', card('transform: skewX(20deg)')),
  'turned around its corner': inside('', card('transform: rotate(20deg); transform-origin: 0 0')),
  'tilted in perspective': inside('', card('transform: perspective(1200px) rotateX(8deg) rotateY(-12deg)')),
  'turned, with a border, padding and a margin': inside(
    '', `<div id="target" style="width: 300px; margin: 20px; padding: 10px; border: 6px solid black; background: teal; rotate: 12deg">${BLOCKS}</div>`
  ),
  'turned, in absolute position': '<div id="target" style="position: absolute; left: 100px; top: 90px; width: 300px; height: 160px; background: teal; rotate: 12deg"></div>',
  'turned, inside something scaled': inside('transform: scale(1.2, 0.7)', card('transform: rotate(30deg)')),
  'turned, inside something zoomed': inside('zoom: 0.8', card('transform: rotate(12deg)')),
  'turned, inside something mirrored': inside('transform: scaleX(-1)', card('transform: rotate(12deg)')),
  'inside something rotated': inside('transform: rotate(12deg)', card()),
  'with its own scale, inside something rotated': inside('rotate: 12deg', card('scale: 0.8')),
  'turned, inside something rotated': inside('rotate: -20deg', card('transform: rotate(50deg)')),
  'in a line of text, inside something rotated': inside(
    'rotate: 12deg; font-size: 0', '<span id="target" style="display: inline-block; width: 200px; height: 100px; background: teal"></span>'
  ),
  'that is an SVG, turned': inside(
    '', '<svg id="target" width="300" height="160" style="background: teal; rotate: 12deg"><rect width="60" height="40" fill="orange"/></svg>'
  ),
};

for (const [name, html] of Object.entries(turned)) {
  test(`looks the same as on screen: an element ${name}`, async ({ render, page }) => {
    await expectSameLook(page, await render(html), { isSmoothed: true });
  });
}

// These end up with straight edges, so nothing can differ.
const straight: Record<string, string> = {
  'turned back, inside something rotated': inside('rotate: -20deg', card('transform: rotate(20deg)')),
  'inside something mirrored': inside('transform: scaleX(-1)', card()),
  'mirrored around its side': inside('', card('transform: translateX(300px) scaleX(-1); transform-origin: 0 0')),
  'that is the back of a flipped card': `
    <div style="position: relative; width: 300px; height: 160px; transform-style: preserve-3d; transform: rotateY(180deg)">
      ${card('position: absolute; backface-visibility: hidden; transform: rotateY(180deg)')}
    </div>`,
};

for (const [name, html] of Object.entries(straight)) {
  test(`looks exactly the same as on screen: an element ${name}`, async ({ render, page }) => {
    await expectSameLook(page, await render(html));
  });
}

test('an element that turns on while the picture is taken is drawn as it was, in the same place', async ({ render, page }) => {
  const target = await render(inside('', card('rotate: 12deg')));
  await freezeWithoutCracks(page);
  const before = await page.screenshot();
  // In one go, so the picture can't be ready before it turns.
  await target.evaluate((element) => {
    window.DOMolition.shatter(element as HTMLElement);
    element.style.rotate = '40deg';
  });
  await expect(page.locator('canvas[data-domolition]')).toHaveCount(1);
  expect(await differentPixels(page, before, await page.screenshot(), 128)).toBeLessThanOrEqual(500);
});

test('a shadow around a turned element is not cut off in a box around it', async ({ render }) => {
  const target = await render(inside('', card('rotate: 45deg; box-shadow: 0 0 40px black')));
  const { x, y } = (await target.boundingBox())!;
  const run = await shatter(target);
  // The corners of the picture, which the element itself doesn't reach.
  expect(await run.filled({ x, y, width: 50, height: 50 })).toBe(0);
});

test('glass has no cracks next to a turned element', async ({ render }) => {
  const target = await render(inside('', card('rotate: 45deg')));
  const { x, y, width, height } = (await target.boundingBox())!;
  const run = await shatter(target);
  expect(await run.filled({ x, y, width: 50, height: 50 })).toBe(0);
  expect(await run.filled({ x: x + width - 50, y: y + height - 50, width: 50, height: 50 })).toBe(0);
  expect(await run.filled({ x: x + width / 2 - 25, y: y + height / 2 - 25, width: 50, height: 50 })).toBe(1);
});

const EFFECTS: DestructionEffect[] = ['grid', 'glass', 'implode', 'collapse', 'slice', 'melt', 'disintegrate'];
for (const effect of EFFECTS) {
  test(`${effect} plays to the end on a turned element`, async ({ render }) => {
    // Long and thin: most of the picture around it is empty.
    const target = await render(inside('', card('height: 30px; overflow: hidden; rotate: 45deg')));
    const run = await shatter(target, { effect });
    await run.finished();
    expect(await run.completions()).toBe(1);
  });
}
