import type { Page } from '@playwright/test';
import { expect, freezeWithoutCracks, test } from './helpers';

// Text in the picture has the size that it has on the page, and its lines break in the same places. How wide text is
// depends on the fonts of the computer. So these tests only look where the letters are, before and during the effect.

const FONTS = ['Arial', 'Georgia', 'system-ui', 'monospace'];
const SIZES = ['13px', '14.4px', '15.99px', '16px', '17.6px', '1.1rem', '0.9em', 'clamp(12px, 1.3vw, 19px)', '1.15vw'];
const TEXT =
  'The quick brown fox jumps over the lazy dog, while waffles from the office are well-known to be terrific. In 2024 a lot of people (about 12,500) visited our store and/or website.';
const RICH = TEXT.replace('lazy dog', '<b>lazy dog</b>').replace('waffles from', '<a href="#">waffles from</a>').replace('12,500', '<code>12,500</code>').replace('a lot', '<em>a lot</em>');
const words = (from: number, count: number) => TEXT.split(' ').slice(from, from + count);
const inside = (style: string, html: string, tag = 'div') => `<${tag} style="margin: 0; ${style}">${html}</${tag}>`;
const box = (html: string, style = '') => inside(`display: inline-block; background: khaki; ${style}`, html, 'span');
const paragraph = (style: string, html = TEXT) => inside(`width: 237.3px; font: 14.4px/20px Georgia; ${style}`, html, 'p');

// As wide as what is in them, so with a little less room the text wraps.
const fitting: Array<(text: string, other: string) => string> = [
  (text) => box(text),
  (text) => box(text, 'padding: 3px 9px; border: 1px solid; border-radius: 9px'),
  (text) => `<button style="font: inherit; padding: 4px 10px; border: 1px solid; background: khaki">${text}</button>`,
  (text, other) => inside('display: flex; gap: 7px', `<div>${text}</div><a>${other}</a>`),
  (text, other) => inside('display: flex; justify-content: space-between; width: 290px', `<b>${text}</b><span>${other}</span>`),
  (text) => inside('display: inline-flex; align-items: center; padding: 4px 7px', text, 'a'),
  (text, other) => inside('display: grid; grid-template-columns: auto auto 1fr; gap: 5px', `<i>${text}</i><span>${other}</span><b></b>`),
  (text, other) => inside('float: left', text) + inside('float: right', other),
  (text) => inside('width: fit-content; padding: 2px', text),
  (text) => inside('position: absolute', text),
  (text, other) => `<table style="border-spacing: 0; font: inherit"><tr><td style="padding: 2px; border: 1px solid">${text}</td><th style="padding: 0">${other}</th></tr></table>`,
  (text, other) => inside('display: flex; list-style: none; padding: 0', `<li style="padding: 2px 5px"><a>${text}</a></li><li><a>${other}</a></li>`, 'ul'),
  (text) => box(`<svg width="13" height="13"><circle cx="6" cy="6" r="6"/></svg> ${text}`, 'padding: 3px 7px; border: 1px solid; box-sizing: border-box'),
  (text, other) => box(`${text} <b>${other}</b> <code style="font-size: 0.85em">x</code>`),
];
const SHORT = ['Add to cart', 'Sign in', 'Best seller 24', 'To Ty Wa AV', '1.299,00', 'office waffle', 'Terms &amp; conditions', 'in-stock item', 'a/b test'];
const oneLiners = Array.from({ length: 63 }, (_, i) =>
  inside(`font: ${SIZES[i % 9]}/20px ${FONTS[(i + Math.floor(i / 9)) % 4]}`, fitting[i % 14](SHORT[(i * 4) % 9], SHORT[(i * 5 + 1) % 9])));

const styles = [
  '', 'text-align: justify', 'text-align: center', 'text-align: right', 'letter-spacing: 0.03em', 'word-spacing: 1.5px', 'text-wrap: balance', 'text-wrap: pretty',
  'padding: 0 11.3px', 'border: 1px solid; box-sizing: border-box; padding: 0 8px', 'text-indent: 33.3px', 'width: 14.3em', 'width: 25ch',
];
const paragraphs = Array.from({ length: 26 }, (_, i) =>
  paragraph(`font: ${SIZES[i % 9]}/20px ${FONTS[(i + Math.floor(i / 9)) % 4]}; width: ${(150 + ((i * 47) % 85) + i / 26).toFixed(2)}px; ${styles[i % 13]}`, i % 3 ? TEXT : RICH));

const breaking = [
  paragraph('hyphens: auto; width: 120.4px', words(0, 16).join(' ')).replace('<p', '<p lang="en"'),
  paragraph('width: 120.4px', words(0, 18).join(' ').replaceAll('ff', 'f&shy;f')),
  // Not cut off: Chrome loses the dots of these.
  paragraph('display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 3; overflow: hidden; width: 200.6px', words(0, 9).join(' ')),
  inside('font: 14.4px/20px Georgia; width: max-content; display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 1; overflow: hidden', 'Just one line'),
  paragraph('white-space: nowrap; overflow: hidden; text-overflow: ellipsis'),
  inside('display: flex; font: 14.4px/20px Georgia', '<span style="overflow: hidden; text-overflow: ellipsis; white-space: nowrap">Just <b>fits</b> here</span>'),
  paragraph('white-space: pre; width: max-content', 'one\n  two  spaces\n\ttab\tb'),
  paragraph('white-space: pre-wrap', `a  b   c\n\tTab ${words(0, 14).join(' ')}`),
  paragraph('white-space: pre-line', `a  b \n ${words(0, 14).join(' ')}`),
  paragraph('white-space: break-spaces', words(0, 14).join('   ')),
  paragraph('overflow-wrap: anywhere', 'Donaudampfschifffahrtselektrizitaetenhauptbetriebswerkbauunterbeamtengesellschaft'),
  paragraph('word-break: break-all', words(0, 20).join(' ')),
  paragraph('width: 88px', 'Some text <b>boldly</b> on'),
  paragraph('width: 100px', 'super<wbr>cali<wbr>fragi<wbr>listic<wbr>expi<wbr>ali<wbr>docious'),
  paragraph('', 'One<br>two words<br><br>four'),
  paragraph('width: min-content', words(0, 5).join(' ')),
  // Text that wraps next to, around and in something that doesn't.
  inside('font: 14.4px/20px Georgia; white-space: nowrap', `Label ${box('a text that wraps by itself', 'white-space: normal; width: 90.4px; vertical-align: top')}`),
  inside('font: 14.4px/20px Georgia', `Label ${box('a text that wraps by itself', 'width: 90.4px; vertical-align: top')}`),
  inside('font: 14.4px/20px Georgia; display: flex; flex-direction: column; width: min-content', 'Text <b>bold</b> <i>two words</i>'),
];

// It isn't easy to see if these have one line or more: the letters of two lines overlap, or not everything is text.
const STYLED = '<style>.styled::before { content: "[ "; font-size: 1.2em } .styled::after { content: " new and more ]"; font-weight: bold }</style>';
const few = [
  ...['1', '1.1', '1.25', 'normal'].flatMap((height, i) => [
    inside(`font: bold 24px Arial; line-height: ${height}; width: ${190.4 + 17 * i}px`, words(3 + i, 6).join(' '), 'h2'),
    inside(`font: 17.6px Georgia; line-height: ${height}; width: ${150.2 + 21 * i}px; text-align: center`, `<span style="font-size: 1.6em">Sale</span> ${words(2 + i, 6).join(' ')}`),
  ]),
  ...[' ', ''].map((space) => inside('font: 14.4px/20px Georgia; width: 190.7px', words(3, 9).map((word) => box(word, 'margin: 0 4px 0 0; padding: 0 7px')).join(space))),
  inside('font: 14.4px/20px Georgia; width: 190px', ['One', 'Two more', 'Three', 'Four'].map((text) => `<button style="font: inherit; border: 1px solid">${text}</button>`).join(' ')),
  inside('font: 14.4px/20px Georgia; width: 100px', '<svg width="40" height="20"><rect width="9" height="9"/></svg> '.repeat(3)),
  inside('display: flex; gap: 8px; width: 180px; font: 20px/1 Arial', '<svg width="20" height="20" style="flex: none"><rect width="9" height="9"/></svg> Text that takes two lines'),
  inside('width: 220px; font: bold 20px/1.05 Arial', '<i style="float: left; width: 50px; height: 30px"></i>Next to a float and then under it'),
  ...['display: inline-block', 'width: 130.3px', 'width: 210px'].map((style) => inside(`font: 14.4px/20px Georgia; ${style}`, 'Some text here').replace('<div', '<div class="styled"')),
  inside('font: 14.4px/20px Georgia; width: max-content', 'Text <p style="margin: 0">One line here</p> more text'),
  inside('font: 14.4px/20px Georgia; width: max-content', ['Home', 'Our products', 'About us'].map((text) => box(text, 'padding: 0 5px; border-right: 1px solid')).join('')),
  inside('font: 14.4px/20px Georgia; display: flex; flex-wrap: wrap; width: max-content; gap: 3.3px', ['Red', 'Green apples', 'Blue'].map((text) => box(text, 'border: 1px solid')).join('')),
  paragraph('', 'Small <span style="font-size: 1.7em">Big one</span> and <small>tiny</small> <b>bold</b> H<sub>2</sub>O x<sup>2</sup> and so on, until the next line.'),
  `<ol style="margin: 0; padding-left: 30px; font: 14.4px/20px Georgia; width: 200.7px"><li>${words(0, 9).join(' ')}<li>Two<ul style="padding-left: 20.5px"><li>Three</ul></ol>`,
];

const special = [
  paragraph('', 'مرحبا بكم في متجرنا الجديد حيث يمكنكم العثور على كل ما تحتاجون إليه بأسعار جيدة جدا').replace('<p', '<p dir="rtl"'),
  inside('font: 14.4px/20px Georgia', box('הוסף לעגלת הקניות')).replace('<div', '<div dir="rtl"'),
  paragraph('', TEXT).replace('<p', '<p dir="rtl"'),
  paragraph('writing-mode: vertical-rl; height: 120.3px; width: auto', words(0, 14).join(' ')),
  inside('font: 14.4px/20px Georgia; writing-mode: vertical-rl; position: absolute', 'Add to cart now'),
  inside('font: 14.4px/20px Georgia; writing-mode: vertical-lr; position: absolute; border: 1px solid; padding: 3px 1px', 'Add <b>to cart</b> now'),
  inside('font: 20px/1 Georgia; writing-mode: vertical-rl; height: 110px', 'Small things break often'),
  paragraph('', '吾輩は猫である。名前はまだ無い。どこで生れたかとんと見当がつかぬ。何でも薄暗いじめじめした所で'),
  box('添加到购物车', 'font: 14.4px/20px Georgia'),
  paragraph('', 'Nice 👍🏽 work 👩‍👩‍👧 you 🇳🇱 did it 🎉🎉 with a lot of ❤️ and care'),
  `<input style="font: 14.4px Georgia; width: 160.4px; border: 1px solid" value="A value that is long">`,
  `<textarea style="font: 14.4px/20px Georgia; width: 220.6px; height: 90px; border: 1px solid; resize: none; overflow: hidden">${words(0, 18).join(' ')}</textarea>`,
  `<select style="appearance: none; font: 15.6px Arial; border: 1px solid; background: none"><option>First option here</select>`,
  `<svg width="230" height="60" style="font: 14.4px Georgia"><text x="5" y="20">Inherited size</text><text x="5" y="45" font-size="17.6">Own size</text></svg>`,
  `<svg width="230" height="40"><foreignObject width="200" height="40"><div style="font: 14.4px/20px Georgia; width: max-content">In a foreign object</div></foreignObject></svg>`,
  '<div class="host">In a shadow root</div>',
  inside('zoom: 1.3', paragraph('width: 180.3px', words(0, 12).join(' '))),
  inside('zoom: 0.8', box('Add to cart', 'font: 14.4px/20px Georgia')),
  inside('transform: scale(1.4); transform-origin: 0 0; font: 14.4px/20px Georgia', box('Add to cart')),
];

type Size = [width: number, height: number];
const groups: Record<string, [cells: string[], size: Size]> = {
  'boxes that are exactly as wide as their text': [oneLiners, [310, 40]],
  'paragraphs of any width': [paragraphs, [248, 118]],
  'text that breaks in a special way, or not at all': [breaking, [310, 130]],
  'headings, buttons and icons of a few lines': [few, [310, 110]],
  'text in other directions, languages and kinds of elements': [special, [248, 150]],
};

const WIDTH = 1240;
/** Puts them next to and under each other in the element. */
const grid = (cells: string[], [width, height]: Size) => {
  const columns = Math.floor(WIDTH / width);
  return `${STYLED}<div id="target" style="position: relative; width: ${WIDTH}px; height: ${Math.ceil(cells.length / columns) * height}px">${cells
    .map((html, i) => `<div style="position: absolute; left: ${(i % columns) * width}px; top: ${Math.floor(i / columns) * height}px; width: ${width - 10}px; height: ${height - 4}px; overflow: hidden">${html}</div>`)
    .join('')}</div>`;
};

/**
 * Plays the effect and returns which of these elements have letters in another place in the picture, with how many
 * pixels of those. The browser smooths letters in another way there, and rounds where they are, so a pixel to the side is fine.
 */
const findMoved = async (page: Page, cells: string) => {
  const boxes = await page.locator(cells).evaluateAll((elements) => elements.map((element) => {
    const { x, y, width, height } = element.getBoundingClientRect();
    return [x, y, width, height];
  }));
  const before = await page.screenshot();
  await page.locator('#target').evaluate((element) => void window.DOMolition.shatter(element as HTMLElement));
  await expect(page.locator('canvas[data-domolition]')).toHaveCount(1);
  await expect(page.locator('#target')).toHaveCSS('opacity', '0');
  const during = await page.screenshot();
  return page.evaluate(async ([shots, boxes]) => {
    const [a, b] = await Promise.all(shots.map(async (base64) => {
      const image = new Image();
      image.src = `data:image/png;base64,${base64}`;
      await image.decode();
      const canvas = document.createElement('canvas');
      canvas.width = image.width;
      canvas.height = image.height;
      const ctx = canvas.getContext('2d')!;
      ctx.drawImage(image, 0, 0);
      return ctx.getImageData(0, 0, image.width, image.height);
    }));
    const scale = a.width / window.innerWidth;
    const far = Math.ceil(1.5 * scale);
    const isInk = ({ data, width }: ImageData, x: number, y: number, limit: number) => {
      const i = (y * width + x) * 4;
      return data[i] + data[i + 1] + data[i + 2] < limit;
    };
    const hasInkNear = (shot: ImageData, x: number, y: number) => {
      for (let row = y - far; row <= y + far; row++) for (let column = x - far; column <= x + far; column++) {
        // Light grey is enough: letters can be smoothed away almost.
        if (isInk(shot, column, row, 520)) return true;
      }
      return false;
    };
    return boxes.map(([x, y, width, height]) => {
      let ink = 0;
      let moved = 0;
      for (let row = Math.floor(y * scale); row < (y + height) * scale; row++) for (let column = Math.floor(x * scale); column < (x + width) * scale; column++) {
        for (const [one, other] of [[a, b], [b, a]]) {
          if (!isInk(one, column, row, 200)) continue;
          ink++;
          if (!hasInkNear(other, column, row)) moved++;
        }
      }
      return { ink, moved: moved / scale ** 2 };
    });
  }, [[before.toString('base64'), during.toString('base64')], boxes] as const);
};

const expectSamePlaces = async (page: Page, site: string, cells: string[], size: Size) => {
  await page.goto(site);
  await page.evaluate((html) => {
    document.body.insertAdjacentHTML('beforeend', html);
    const host = document.querySelector('.host');
    if (host) host.attachShadow({ mode: 'open' }).innerHTML =
      '<style>b { font: 15.4px/20px Georgia; display: inline-block; background: khaki } p { font: 14.4px/20px Georgia; margin: 0; width: 200.3px }</style><b>Add to cart</b><p><slot></slot> the quick brown fox jumps over the lazy dog</p>';
  }, grid(cells, size));
  await freezeWithoutCracks(page);
  const found = await findMoved(page, '#target > div');
  expect(found.flatMap(({ ink, moved }, i) => (ink && moved <= 6 ? [] : [`${Math.round(moved)} of ${ink}: ${cells[i]}`]))).toEqual([]);
};

for (const [name, [cells, size]] of Object.entries(groups)) {
  test(`letters stay where they are: ${name}`, async ({ page, site }) => {
    await expectSamePlaces(page, site, cells, size);
  });
}

// The element itself is what the effect is for.
const FONT = 'font: 14.4px/20px Georgia';
const FEW_WORDS = 'Add to cart office <b>now</b> or never';
const cell = (style: string, html = 'Add to cart now') => `<td id="target" style="background: khaki; ${style}">${html}</td>`;
const row = (style: string, id = '') =>
  `<tr ${id}>${[FEW_WORDS, 'Or later', FEW_WORDS].map((text) => `<td style="padding: 3px 7.7px; max-width: 120.3px; ${style}">${text}</td>`).join('')}</tr>`;
const table = (style: string, html: string) => `<table style="font: 15.99px/20px Arial; ${style}">${html}</table>`;
const TARGET = 'id="target"';
const targets = [
  `<button ${TARGET} style="${FONT}; border: 1px solid; background: khaki">Add to cart</button>`,
  // With a line-height, all of the element is drawn a little too low.
  `<p style="font: 17.6px Georgia">Go <a ${TARGET} style="background: khaki">to <b>the big</b> <i>page here</i></a> now</p>`,
  `<p dir="rtl" style="font: 17.6px Georgia">Go <b ${TARGET} style="background: khaki">to the page</b> now</p>`,
  inside(FONT, box('Add to cart now').replace('<span', `<span ${TARGET}`)),
  inside(`${FONT}; display: flex`, `<div>Some</div><div ${TARGET}>Add to cart</div>`),
  paragraph('', RICH).replace('<p', `<p ${TARGET}`),
  `<h2 ${TARGET} style="font: bold 40.5px/1.1 Georgia; width: 260px">Big sale starts now</h2>`,
  `<div ${TARGET} style="${FONT}; rotate: 10deg; margin: 40px; width: max-content">Add to cart now</div>`,
  `<div ${TARGET} style="${FONT}; rotate: 45deg; margin: 50px; width: 80.3px">Turned <b>text on</b> two lines</div>`,
  inside('zoom: 1.3', `<span ${TARGET} style="${FONT}; display: inline-block">Add to cart now</span>`),
  inside('zoom: 1.3', `<div ${TARGET} style="${FONT}; rotate: 10deg; margin: 40px; width: max-content">Add to cart now</div>`),
  inside('scale: 1.3; transform-origin: 0 0', `<span ${TARGET} style="${FONT}; display: inline-block">Add to cart now</span>`),
  `<svg ${TARGET} width="200.5" height="40" style="${FONT}"><text x="4" y="20">Some text here</text></svg>`,
  `<input ${TARGET} style="${FONT}; border: 1px solid" value="Some value">`,
  table('border-spacing: 0', `<tr><td>Some</td>${cell('padding: 0')}</tr>`),
  // Shared borders are drawn a little to the side, so these are too light to count as letters.
  table('border-collapse: collapse', `<tr><td>Some</td>${cell('max-width: 120.3px; padding: 3px 7.7px; border: 1px solid lightgrey', FEW_WORDS)}</tr>`),
  inside('zoom: 1.1', table('border-spacing: 0', `<tr>${cell('padding: 0')}</tr>`)),
  ...['', 'border: 1px solid lightgrey'].map((border) => table('border-collapse: collapse', row(border, TARGET) + row(border))),
  table('border-collapse: collapse', `<tbody ${TARGET}>${row('border: 1px solid lightgrey').repeat(2)}</tbody>`),
  table('border-collapse: collapse', row('border: 1px solid lightgrey').repeat(2)).replace('<table', `<table ${TARGET}`),
  // Positioned parts, which get their place in another way.
  `<div ${TARGET} style="${FONT}; width: 290px; height: 100px; overflow: hidden; transform: translate(0)">Some text
    <span style="position: fixed; top: 30px; left: 9.3px">Fixed label</span><span style="position: sticky; top: 0">Sticky label</span>
    <span style="position: absolute; right: 0; bottom: 0">Absolute label</span></div>`,
];

test('letters stay where they are: every kind of element, also right after reset()', async ({ page, site }) => {
  await page.goto(site);
  await freezeWithoutCracks(page);
  for (const html of targets) {
    await page.evaluate((html) => {
      document.querySelector('.around')?.remove();
      document.body.insertAdjacentHTML('beforeend', `<div class="around" style="padding: 20px; width: 400px; height: 200px">${html}</div>`);
    }, html);
    for (const isAgain of [false, true]) {
      if (isAgain) await page.locator('#target').evaluate((element) => window.DOMolition.shatter(element as HTMLElement).reset());
      const [{ ink, moved }] = await findMoved(page, '.around');
      expect.soft(ink && moved, `${Math.round(moved)} of ${ink}${isAgain ? ' after reset()' : ''}: ${html}`).toBeLessThanOrEqual(6);
      expect.soft(ink, html).toBeGreaterThan(0);
    }
    await page.locator('#target').evaluate((element) => window.DOMolition.shatter(element as HTMLElement).reset());
  }
});

const TEXTS = [paragraph('', RICH), inside(FONT, box('Add to cart now', 'border: 1px solid')), inside('font: bold 24px/1.1 Arial; width: 190px', 'Small things break often', 'h2')];

test('letters stay where they are: in an open dialog, in one inside the element, and in <body>', async ({ page, site }) => {
  const dialog = (html: string, id = '') => `<dialog ${id} style="border: 1px solid; outline: 0; padding: 9.7px; width: 260px"><style>::backdrop { background: none }</style>${html}</dialog>`;
  for (const [name, html] of [
    ['dialog', dialog(TEXTS.join(''), TARGET)],
    ['inside', `<div ${TARGET} style="width: 400px">${TEXTS.join('')}${dialog(TEXTS.join(''))}</div>`],
    ['body', TEXTS.join('')],
  ]) {
    await page.goto(site);
    await page.evaluate((html) => {
      document.body.insertAdjacentHTML('beforeend', html);
      document.querySelector('dialog')?.showModal();
      if (!document.querySelector('#target')) document.body.id = 'target';
      // A dialog takes no room, and this looks at the whole page.
      document.documentElement.style.height = '600px';
    }, html);
    await freezeWithoutCracks(page);
    const [{ ink, moved }] = await findMoved(page, 'html');
    expect.soft(ink, name).toBeGreaterThan(0);
    expect.soft(moved, name).toBeLessThanOrEqual(6);
  }
});

test.describe('on a screen with scale 3', () => {
  test.use({ deviceScaleFactor: 3 });

  // WebKit rounds these borders to whole pixels of the screen, so in the picture they take a little more room. They can
  // end up a pixel to the side, so they are too light here to count as letters.
  test('letters stay where they are: tables with shared borders', async ({ page, site }) => {
    const cells = SIZES.flatMap((size, i) => FONTS.slice(0, 3).map((font, j) => {
      const texts = i % 2 ? SHORT : [words(i, 7).join(' '), words(i + 8, 5).join(' ')];
      const cell = (n: number) => `<td style="padding: 2px; border: 1px solid lightgrey">${texts[(i + j + n) % texts.length]}</td>`;
      // Only one row of long texts, so they are never cut off, not even in a wide font.
      const rows = i % 2 ? `<tr>${cell(0)}${cell(3)}</tr><tr>${cell(5)}${cell(1)}</tr>` : `<tr>${cell(0)}${cell(3)}</tr>`;
      return table(`font: ${size}/20px ${font}; border-collapse: collapse; ${i % 2 ? '' : 'width: 270.4px'}`, rows);
    }));
    await expectSamePlaces(page, site, cells, [310, 78]);
  });
});

// Chrome lays out a page in pixels of the screen, and a picture never. It only shows with a real scale: with the one that
// Playwright pretends to have, it lays out pages without it as well.
for (const scale of [1.1, 1.25, 1.5, 2, 3]) {
  test(`letters stay where they are: on a real screen with scale ${scale}`, async ({ playwright, browserName, launchOptions, channel, site }) => {
    test.skip(browserName !== 'chromium', 'The others lay out a page without it');
    const browser = await playwright.chromium.launch({
      ...launchOptions,
      channel,
      args: [`--force-device-scale-factor=${scale}`, '--window-size=1300,1000'],
    });
    try {
      const page = await browser.newPage({ viewport: null, deviceScaleFactor: undefined });
      for (const [name, [cells, size]] of Object.entries(groups)) {
        await test.step(name, () => expectSamePlaces(page, site, cells, size));
      }
      expect(await page.evaluate(() => window.devicePixelRatio)).toBeCloseTo(scale, 2);
      expect(await page.evaluate(() => window.innerHeight)).toBeGreaterThan(710);
    } finally {
      await browser.close();
    }
  });
}

test('nothing on the page changes to take the picture', async ({ render, page }) => {
  const target = await render(grid([...few, ...special], [248, 110]));
  const seen = await target.evaluate(async (target) => {
    const changes: string[] = [];
    const note = (records: MutationRecord[]) => records.forEach(({ target: node, type, attributeName }) => {
      changes.push(node === target ? `the element: ${attributeName}` : `${node.nodeName} ${type} ${attributeName}`);
    });
    const mutations = new MutationObserver(note);
    mutations.observe(target, { attributes: true, childList: true, characterData: true, subtree: true });
    let sizes = 0;
    const resizes = new ResizeObserver((entries) => void (sizes += entries.length));
    const all = [target, ...target.querySelectorAll('*')];
    all.forEach((node) => resizes.observe(node));
    // It calls once for each when it starts.
    while (!sizes) await new Promise(requestAnimationFrame);
    sizes = 0;
    await window.DOMolition.shatter(target as HTMLElement).gone;
    await new Promise(requestAnimationFrame);
    note(mutations.takeRecords());
    return { changes: [...new Set(changes)].sort(), sizes };
  });
  // That is how it gets hidden.
  expect(seen).toEqual({ changes: ['the element: inert', 'the element: style'], sizes: 0 });
});
