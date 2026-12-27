import { expectPaintedAt, expectSameLook, shatter, test } from './helpers';

/** A box of 60 by 40 with room for a shadow around it. */
const box = (style: string, html = '') => `<div style="width: 60px; height: 40px; background: teal; ${style}">${html}</div>`;
const shape = (attributes: string) => `<rect width="60" height="40" fill="teal" ${attributes}/>`;
const svg = (html: string, style = '') => `<svg width="60" height="40" style="display: block; overflow: visible; ${style}">${html}</svg>`;
const text = (style: string) => `<div style="font: bold 50px/40px Arial, sans-serif; color: teal; ${style}">HI</div>`;
/** Everything next to each other in the element. */
const inside = (...things: string[]) => `
  <div id="target" style="display: grid; grid-template-columns: repeat(4, 60px); gap: 60px; justify-items: start; width: 420px; padding: 40px; background: khaki">
    ${things.join('')}
  </div>`;
const host = (html: string) => `<div class="host" data-html='${html}'></div>`;
// As high as what is in it, because html-to-image draws that twice, one below the other.
const frame = (html: string) => `
  <iframe srcdoc='<body style="margin: 0"><div style="height: 80px; background: white">${html}</div></body>'
    style="display: block; width: 100px; height: 80px; border: 0; overflow: hidden"></iframe>`;

const below = 'box-shadow: 0 20px red';
const dropped = 'filter: drop-shadow(0 20px red)';

// Straight edges, so every pixel has to be the same.
const sharp: Record<string, string> = {
  'box-shadow to every side': inside(
    ...['0 20px', '0 -20px', '20px 0', '-20px 0', '15px 20px', '-15px 20px', '15px -20px', '-15px -20px'].map((side) => box(`box-shadow: ${side} red`))
  ),
  'box-shadow that is bigger, smaller, half clear, or more than one': inside(
    box('box-shadow: 0 15px 0 8px red'),
    box('box-shadow: 0 25px 0 -8px red'),
    box('box-shadow: 0 20px rgb(255 0 0 / 0.5); background: none'),
    box('box-shadow: 0 10px red, 15px -10px navy')
  ),
  'inset box-shadow': inside(box('box-shadow: inset 0 15px red'), box('box-shadow: inset -20px -10px red, inset 5px 5px navy')),
  'inset box-shadow of the element itself': '<div id="target" style="width: 200px; height: 120px; background: teal; box-shadow: inset 10px 30px red"></div>',
  'box-shadow on ::before and ::after': inside(`
    <style>
      .badge::before, .badge::after { content: ""; position: absolute; width: 20px; height: 40px; background: teal; box-shadow: 0 20px red }
      .badge::after { left: 40px; box-shadow: 10px -20px navy }
    </style>
    <div class="badge" style="position: relative; width: 60px; height: 40px"></div>`),
  'box-shadow in a shadow root and in an iframe': inside(host(box(below)), frame(box(below))),
  'box-shadow in mirrored and scaled boxes': inside(
    box(`transform: scaleX(-1); box-shadow: 20px 0 red`),
    box(`transform: scaleY(-1); ${below}`),
    box(`transform: scale(1.5); box-shadow: 0 12px red`),
    `<div style="transform: rotate(90deg)">${box(below)}</div>`
  ),
  'box-shadow in a box that is cut off': inside(`<div style="overflow: hidden; width: 80px; height: 55px; background: white">${box(below)}</div>`),
  'box-shadow with a blend mode, and behind a filter': inside(
    box(`mix-blend-mode: multiply; ${below}`),
    `<div style="filter: grayscale(1)">${box(below)}</div>`
  ),
};

// Browsers smooth these a little differently in a picture.
const smoothed: Record<string, string> = {
  'blurred box-shadow': inside(
    box('box-shadow: 10px 25px 8px red'),
    box('border-radius: 20px; box-shadow: 0 25px 6px red'),
    box('border-radius: 50%; box-shadow: 0 25px 6px -4px red, 0 -15px 4px navy'),
    box('box-shadow: inset 0 15px 6px red')
  ),
  'text-shadow': inside(text('text-shadow: 0 40px red'), text('text-shadow: 0 40px 2px red, 0 -35px navy')),
  'drop-shadow() on a box, an image, an SVG and text': inside(
    box(dropped),
    `<img src="/image.svg" style="display: block; ${dropped}">`,
    svg(shape(''), dropped),
    text('filter: drop-shadow(0 40px 2px red)')
  ),
  'drop-shadow() on ::before, in a shadow root and in an iframe': inside(
    `<style>.drop::before { content: ""; display: block; height: 40px; background: teal; ${dropped} }</style><div class="drop" style="width: 60px"></div>`,
    host(box(dropped)),
    frame(box(dropped))
  ),
  'filters in an SVG': inside(
    svg(`<filter id="drop" height="3"><feDropShadow dy="20" stdDeviation="1" flood-color="red"/></filter>${shape('filter="url(#drop)"')}`),
    svg(`<filter id="move" height="3"><feOffset dy="20"/></filter>${shape('filter="url(#move)"')}`),
    svg(shape(`style="${dropped}"`))
  ),
  'filters around a box-shadow': inside(
    `<div style="filter: drop-shadow(0 15px navy)">${box('box-shadow: 20px 15px red')}</div>`,
    `<div style="filter: blur(1px)">${box(below)}</div>`,
    `<div style="filter: brightness(0.8) drop-shadow(0 20px navy)">${box('box-shadow: 20px 0 red')}</div>`
  ),
  'shadows in turned boxes': inside(
    box(`transform: rotate(30deg); ${below}`),
    box(`transform: rotate(200deg); ${dropped}`),
    box(`transform: skewX(20deg); ${below}`),
    text('transform: rotate(60deg); text-shadow: 0 40px red')
  ),
  'drop-shadow() in mirrored and scaled boxes': inside(
    box('transform: scaleX(-1); filter: drop-shadow(20px 0 red)'),
    box(`transform: scaleY(-1); ${dropped}`),
    box('transform: scale(1.5); filter: drop-shadow(0 12px red)')
  ),
  'shadows in a group that is a little see-through': inside(`<div style="opacity: 0.9">${box(below)}</div>`, box(`opacity: 0.9; ${dropped}`)),
  'shadows in an element that is turned': `<div style="padding: 120px 60px">${inside(box(below), box(dropped)).replace('style="', 'style="transform: rotate(25deg); ')}</div>`,
  'shadows in an <svg> as the element': `
    <svg id="target" width="80" height="80" style="display: block">${shape(`style="${dropped}"`)}</svg>`,
};

for (const [cases, isSmoothed] of [[sharp, false], [smoothed, true]] as const) {
  for (const [name, html] of Object.entries(cases)) {
    test(`looks the same as on screen: ${name}`, async ({ render, page }) => {
      const target = await render(html);
      await page.evaluate(() => {
        for (const host of document.querySelectorAll<HTMLElement>('.host')) host.attachShadow({ mode: 'open' }).innerHTML = host.dataset.html!;
      });
      await page.waitForFunction(() => [...document.querySelectorAll('iframe')].every((frame) => frame.contentDocument?.body?.children.length));
      await expectSameLook(page, target, { isSmoothed });
    });
  }
}

for (const deviceScaleFactor of [1, 3]) {
  test.describe(`with ${deviceScaleFactor} device pixels per CSS pixel`, () => {
    test.use({ deviceScaleFactor, viewport: { width: 600, height: 300 } });
    test('looks the same as on screen: shadows', async ({ render, page }) => {
      await expectSameLook(page, await render(inside(box(below), box(dropped), text('text-shadow: 0 40px red'))), { isSmoothed: true });
    });
  });
}

test('looks the same as on screen: shadows, the second time', async ({ render, page }) => {
  const target = await render(inside(box(below), `<div style="filter: blur(1px)">${box(below)}</div>`, box(dropped)));
  const run = await shatter(target);
  await run.canvas();
  await run.reset();
  await expectSameLook(page, target, { isSmoothed: true });
});

test('an element is still destroyed when the browser cannot make a bitmap of it', async ({ render, page }) => {
  const target = await render('<div id="target" style="width: 200px; height: 120px; background: rgb(0, 0, 200)"></div>');
  await page.evaluate(() => void (window.createImageBitmap = () => Promise.reject(new Error('Too big'))));
  await expectPaintedAt(await shatter(target, { shardCount: 4 }), [0, 0, 200], { x: 0, y: 0, width: 200, height: 120 });
});
