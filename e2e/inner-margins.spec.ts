import { expectSameLook, test } from './helpers';

/** A block of 40 by 16, with nothing else to it. */
const block = (color: string, style = '', tag = 'p', html = '') =>
  `<${tag} style="display: block; width: 40px; height: 16px; margin: 0; padding: 0; border: 0; background: ${color}; ${style}">${html}</${tag}>`;
const MARGIN = 'margin-bottom: 20px';
const last = block('teal', MARGIN);
const next = block('navy');
const box = (html: string, style = '', tag = 'div') => `<${tag} style="background: orange; ${style}">${html}</${tag}>`;
/** The margin of the block in it sticks out at the end. */
const header = (style = '') => box(last, style, 'header');
const icon = (tag = 'i', style = '') =>
  `<${tag} style="display: inline-block; width: 16px; height: 16px; margin: 0; padding: 0; border: 0; background: red; ${style}"></${tag}>`;
const text = '<span>text</span>';
const svg = (style = '') => `<svg width="16" height="16" style="display: block; background: red; ${style}"></svg>`;
const host = (shadow: string, html = '') => `<div class="host" data-html='${shadow}'>${html}</div>`;
/** Each in a cell of its own, where margins can't touch those of the others. */
const inside = (...things: string[]) => `
  <div id="target" style="display: grid; grid-template-columns: repeat(8, 80px); gap: 8px; align-items: start; width: 700px; padding: 8px; background: khaki; font: 14px/20px Arial, sans-serif; color: transparent">
    ${things.map((thing) => `<div style="padding-bottom: 1px; background: white">${thing}</div>`).join('')}
  </div>`;

const cases: Record<string, string> = {
  'what comes after the box': inside(
    ...[next, icon('button'), icon('input', 'appearance: none; border-radius: 0; vertical-align: top'), icon(), icon('i', 'margin: 5px'), svg(), text + next, `loose text${next}`].map((after) => header() + after),
    header() + block('red', 'float: left') + block('navy', 'margin-left: 50px; margin-top: 30px'),
    header() + `<a>${next}</a>`,
    header() + `<div style="display: contents">${next}</div>`,
    header() + `<div style="display: none"></div><!-- --><script></script>${next}`,
    header() + block('red', 'position: relative; top: -15px'),
    header() + block('red', 'zoom: 1.5'),
    header() + '<div style="margin: 12px 0 4px"></div>' + next,
    header() + '<div style="margin: 12px 0 34px"></div>' + next
  ),
  'margins that touch': inside(
    box(box(header())) + next,
    box(box(header(), 'margin-bottom: 30px'), 'margin-bottom: 10px') + next,
    box(box(header('margin-bottom: 5px'), 'margin-bottom: 8px'), 'margin-bottom: 10px') + next,
    box(box(header() + next) + next) + next,
    header() + block('navy', 'margin-top: 8px'),
    header() + block('navy', 'margin-top: -8px'),
    header() + box(box(block('navy', 'margin-top: -8px'))),
    box(block('teal', 'margin-bottom: 25%')) + next,
    box(block('teal', 'margin-bottom: -6px')) + next,
    box(block('teal', 'margin-bottom: -6px')) + block('navy', 'margin-top: 15px'),
    box(block('teal', 'margin-bottom: -6px'), MARGIN) + next,
    box(last, 'margin-bottom: -6px') + block('navy', 'margin-top: 24px'),
    box(last, 'margin-bottom: -6px') + box(block('navy', 'margin-top: 40px')),
    box(last, 'margin-bottom: -6px') + block('navy', 'margin-top: -12px')
  ),
  'what is last in the box': inside(
    `<style>
      .line::after { content: ""; display: block; width: 30px; height: 6px; margin: 5px 0 20px; background: red }
      .line::before { content: ""; display: block; height: 6px; margin-top: -9px; background: red }
      .clear::after { content: ""; display: block; clear: both }
    </style>`,
    box(last + block('red', 'float: left; height: 8px')) + block('navy', 'margin-left: 50px'),
    box(last + block('red', 'position: absolute; left: 50px; top: 0'), 'position: relative') + next,
    box(block('teal', 'margin-bottom: 10px') + '<div style="margin: 12px 0 34px"></div>') + next,
    box(last + '<div></div><div style="display: none"></div><!-- --><script></script>') + next,
    box(svg(MARGIN)) + next,
    box(block('teal', `${MARGIN}; position: relative; top: 4px`)) + next,
    box(block('teal', `${MARGIN}; zoom: 1.5`)) + next,
    box(`<a>${last}</a>`) + next,
    box(`<div style="display: contents">${last}</div>`) + next,
    `<div class="line" style="background: orange">${block('teal')}</div>${next}`,
    `<h2 class="line" style="margin: 0; background: orange"></h2>${next}`,
    `<div class="clear" style="background: orange">${last}</div>${next}`
  ),
  'what the box is, and where': inside(
    ...['min-height: 10px', 'min-height: 16px', 'max-height: 100px', 'height: 100%', 'opacity: 0.5', 'rotate: 90deg; width: 40px', 'position: relative; top: 14px',
      'position: relative; border-top: 5px solid red', 'zoom: 1.5'].map((style) => header(style) + next),
    `<table style="border-spacing: 0"><tr><td style="padding: 0">${header() + next}</td></tr></table>`,
    // The same in both columns, or Firefox can break them in another place in a picture.
    box(header() + next + header() + next, 'columns: 2; column-gap: 0; width: 80px'),
    `<a>${header()}</a>${next}`,
    `<div style="display: contents">${header()}</div>${next}`,
    box(header() + next, 'transform: scale(0.5)'),
    ...['vertical-rl', 'vertical-lr'].map((mode) => box(box(block('teal', 'margin-block-end: 20px; width: 16px')) + block('navy', 'width: 16px'), `writing-mode: ${mode}; height: 40px`)),
    host(header() + next),
    host(last) + next,
    host(`<div style="background: orange; position: relative"><slot></slot></div>${next}`, last)
  ),
  'lists, quotes, figures and the like': inside(
    `<ul style="margin: 0; padding: 0 0 0 10px; list-style: none"><li>${block('teal')}<ul style="margin: 0 0 20px; padding: 0"><li>${block('red')}</li></ul></li><li>${last}</li></ul>${next}`,
    `<blockquote style="margin: 0 10px">${last}</blockquote>${next}`,
    `<figure style="margin: 0 10px">${block('teal')}${block('red', MARGIN, 'figcaption')}</figure>${next}`,
    `<dl style="margin: 0">${block('teal', '', 'dt')}<dd style="margin: 0">${last}</dd></dl>${next}`,
    `<details open>${block('teal', 'list-style: none', 'summary')}${last}</details>${next}`,
    `<fieldset style="min-width: 0; margin: 0; padding: 0; border: 0">${header() + next}</fieldset>${next}`,
    header() + block('pink', 'resize: none; margin-bottom: 9px', 'textarea') + next
  ),
  // These have to stay as they are.
  'margins that stay in the box': inside(
    `<style>.table::after { content: ""; display: table; clear: both }</style><div class="table" style="background: orange">${last}</div>${next}`,
    ...['margin-bottom: 30px', 'padding-bottom: 5px', 'border-bottom: 3px solid red', 'overflow: hidden', 'display: flow-root', 'display: flex', 'display: inline-block',
      'height: 10px', 'height: 50px', 'min-height: 50px', 'max-height: 10px'].map((style) => header(style) + next),
    box(block('teal', 'margin-bottom: -6px'), 'display: flow-root') + next,
    box(header() + next, 'display: flex; flex-direction: column'),
    box(header() + next, 'display: grid'),
    header() + block('navy', 'margin-top: 30px'),
    block('red', 'float: left; height: 70px') + header() + block('navy', 'clear: both'),
    block('teal') + '<div style="margin: 12px 0 24px"></div>' + next,
    block('teal', 'margin-bottom: 5px') + '<div style="margin: 3px 0"><div style="margin: 12px 0 24px"></div></div>' + block('navy', 'margin-top: 7px'),
    box(last + icon()) + next
  ),
  // Nothing sticks out of these either, though what is in them ends where they end.
  'a box with a height that is just as high as what is in it': inside(
    ...[next, icon('button'), svg(), text + next, block('navy', 'margin-top: 12px'), block('red', 'float: left')].map((after) => header('height: 16px') + after),
    box(block('teal', 'margin-bottom: -6px'), 'height: 16px') + next,
    box(header('height: 16px')) + next,
    box(header('height: 16px; margin-bottom: 9px')) + next,
    header('height: 16px; rotate: 90deg; width: 40px') + next,
    header('height: 16px; zoom: 1.5') + next,
    box(header('height: 100%') + next, 'height: 16px; margin-bottom: 20px'),
    box(header('height: 16px') + block('navy', 'height: 50px'), 'display: flex; align-items: center'),
    box(header('height: 16px') + next + header('height: 16px') + next, 'columns: 2; column-gap: 0; width: 80px')
  ),
  'scrolled boxes': inside(
    ...['scrolled', 'scrolled to-the-end'].map((name) =>
      box(header() + next + block('red') + block('teal') + header(), 'height: 60px; overflow: hidden').replace('style', `class="${name}" style`)
    ),
    box(header() + box(header() + next + header() + next, 'height: 40px; overflow: hidden').replace('style', 'class="scrolled" style') + next)
  ),
  'the element is such a box itself': `<div style="padding: 20px; width: 200px"><div id="target" style="background: khaki">${header()}${header()}</div>${next}</div>`,
  'the element is a link with blocks in it': `<div style="padding: 20px; width: 200px"><a id="target">${header()}${next}</a></div>`,
};

// Browsers smooth these edges a little differently in a picture, and draw list numbers a little smaller.
const words = (count: number) => `<span style="color: transparent">${'some words '.repeat(count)}</span>`;
const smoothed: Record<string, string> = {
  'a turned box': inside(header('rotate: 10deg') + next, header('rotate: 10deg') + text + next, box(block('teal', `${MARGIN}; rotate: 20deg`)) + next, header() + block('navy', 'rotate: 20deg')),
  'in an element that is turned': `<div style="padding: 80px">${inside(header() + next, header() + text + next, header() + icon(), header('height: 16px') + next)}</div>`.replace(
    'id="target" style="', 'id="target" style="rotate: 6deg; '
  ),
  'an article': `
    <article id="target" style="width: 420px; padding: 10px; background: khaki; font: 14px/20px Arial, sans-serif">
      <style>article :is(h1, h2) { margin: 18px 0 } article :is(h1, h2, p, figcaption, dt, pre) { background: teal } article :is(blockquote, li, dd, aside) { background: orange }</style>
      <header><h1>${words(1)}</h1><p>${words(8)}</p></header>
      <section><h2>${words(1)}</h2><p>${words(9)}</p><ul><li>${words(1)}</li><li><p>${words(8)}</p></li><li>${words(1)}<ol><li>${words(2)}</li><li><p>${words(1)}</p></li></ol></li></ul></section>
      <section>
        <h2>${words(1)}</h2>
        <blockquote><p>${words(7)}</p></blockquote>
        <figure><img src="/image.svg" style="display: block; margin-bottom: 10px"><figcaption>${words(1)}</figcaption></figure>
        <aside><p>${words(2)}</p></aside>${words(1)}
        <div><p>${words(2)}</p></div>${icon('button')}
        <dl><dt>${words(1)}</dt><dd><p>${words(1)}</p></dd></dl><pre>${words(1)}</pre>
      </section>
      <footer><div><p>${words(1)}</p></div><div style="height: 10px; background: navy"></div></footer>
    </article>`,
};

test.use({ viewport: { width: 760, height: 1100 } });

for (const [group, isSmoothed] of [[cases, false], [smoothed, true]] as const) {
  for (const [name, html] of Object.entries(group)) {
    test(`everything after a margin that sticks out of a box is in its place: ${name}`, async ({ render, page }) => {
      const target = await render(html);
      await page.evaluate(() => {
        for (const host of document.querySelectorAll<HTMLElement>('.host')) host.attachShadow({ mode: 'open' }).innerHTML = host.dataset.html!;
        for (const box of document.querySelectorAll('.scrolled')) box.scrollTop = box.matches('.to-the-end') ? 1000 : 30;
      });
      await expectSameLook(page, target, { isSmoothed });
    });
  }
}
