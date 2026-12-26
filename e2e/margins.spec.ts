import { expectSameLook, test } from './helpers';

const block = (color: string, style = '') => `<p style="width: 60px; height: 30px; margin: 0; background: ${color}; ${style}"></p>`;
const TWO = block('teal', 'margin: 16px 0') + block('navy', 'margin: 16px 0');
const box = (style = '', html = TWO, tag = 'div') => `<${tag} id="target" style="width: 200px; background: khaki; ${style}">${html}</${tag}>`;
const inside = (style: string, html: string) => `<div style="padding: 60px; width: 300px; ${style}">${html}</div>`;

// The margin of something inside is room around the box here, not in it.
const sticksOut: Record<string, string> = {
  'at the top': box('', block('teal', 'margin-top: 24px') + block('navy')),
  'at the bottom': box('', block('teal') + block('navy', 'margin-bottom: 24px')),
  'at the top and the bottom': box(),
  'from deeper inside': box('', `<section style="margin-top: 10px; background: orange">${TWO}</section>`),
  'above an empty element': box('', `<div style="margin: 12px 0 34px"></div>${TWO}`),
  'next to a float': box('', `<div style="float: right; width: 30px; height: 60px; margin-top: 8px; background: red"></div>${TWO}`),
  'and is negative': box('', block('teal', 'margin-top: -20px') + block('navy')),
  'and is partly negative': box('', `<section style="margin-top: 30px">${block('teal', 'margin-top: -10px')}</section>${block('navy')}`),
  'and is very big': box('margin-top: -3000px', block('teal', 'margin-top: 3010px') + block('navy')),
  'of a box with its own margin': box('margin: 20px 0 0 30px', block('teal', 'margin-top: 24px') + block('navy')),
  'of a box with a height': box('height: 150px'),
  'of a box with a minimum height, and percentages inside': box(
    'height: 100px; min-height: 160px', `<div style="height: 50%; margin: 10% 0; background: orange"></div>${block('navy', 'height: 20%')}`
  ),
  'of a box in a relative position': box('position: relative; left: 30px; top: 20px'),
  'of a list item': `<ul style="margin: 0; padding: 0; list-style: none">${box('', TWO, 'li')}</ul>`,
  'of a scaled box': inside('transform: scale(2); transform-origin: 0 0', box()),
  'of a box turned a quarter': inside('padding: 120px 60px', box('rotate: 90deg')),
  'above something scrolled': box('', `<div class="scrolled" style="height: 60px; margin: 20px 0; overflow: hidden">${TWO}${TWO}</div>`),
};

// And here it is in the box, because of what the box is or where it is.
const staysIn: Record<string, string> = {
  'with padding': box('padding: 12px'),
  'with a border': box('border: 3px solid black'),
  'with display: flex': box('display: flex'),
  'with display: grid': box('display: grid'),
  'with display: flow-root': box('display: flow-root'),
  'with overflow: hidden': box('overflow: hidden'),
  'that is scrolled': box('height: 60px; overflow: hidden').replace('id=', 'class="scrolled" id='),
  'with display: inline-block': inside('font-size: 0; line-height: 0', box('display: inline-block')),
  'with display: inline-block, turned a quarter': inside('font-size: 0; line-height: 0; padding: 120px 60px', box('display: inline-block; rotate: 90deg')),
  'that floats': box('float: right'),
  'in absolute position': box('position: absolute; left: 90px; top: 80px'),
  'in absolute position, turned a quarter': box('position: absolute; left: 90px; top: 80px; rotate: 90deg'),
  'in fixed position': box('position: fixed; left: 90px; top: 80px'),
  'in a flex container': inside('display: flex', box()),
  'in a flex container, with display: contents in between': inside('display: flex', `<div style="display: contents">${box()}</div>`),
  'in an old flex container': inside('display: -webkit-box; -webkit-box-orient: vertical', box()),
  'in a grid': inside('display: grid', box()),
  'in vertical text': inside('writing-mode: vertical-rl', box('writing-mode: horizontal-tb')),
  'that is a table': `<table id="target" style="background: khaki; border-spacing: 0"><tr><td style="padding: 0">${TWO}</td></tr></table>`,
  'that is a table row': `<table style="border-spacing: 0"><tr id="target" style="background: khaki"><td style="padding: 0">${TWO}</td></tr></table>`,
  'that is a button': box('height: 100px; border: 0; padding: 0', '<span style="display: block; height: 30px; margin: 16px 0; background: teal"></span>', 'button'),
  'that is an image, in a flex container': inside('display: flex; align-items: start', '<img id="target" src="/image.svg" width="40" height="40">'),
  'that is an SVG, in a flex container': inside(
    'display: flex', '<svg id="target" width="200" height="100" style="background: khaki"><rect x="20" y="20" width="60" height="30" fill="teal"/></svg>'
  ),
};

for (const [group, cases] of [['a margin that sticks out', sticksOut], ['margins inside a box', staysIn]] as const) {
  for (const [name, html] of Object.entries(cases)) {
    test(`looks the same as on screen: ${group} ${name}`, async ({ render, page }) => {
      const target = await render(inside('', html));
      await page.evaluate(() => document.querySelectorAll('.scrolled').forEach((element) => (element.scrollTop = 30)));
      await expectSameLook(page, target);
    });
  }
}

test('a style sheet in the element does not move its picture', async ({ render, page }) => {
  // The picture is a page of its own, so this counts for everything in it.
  const target = await render(inside('', box('', `<style>div { min-height: 20px }</style>${TWO}`)));
  await expectSameLook(page, target);
});
