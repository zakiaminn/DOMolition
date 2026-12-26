import { expect, expectSameLook, test } from './helpers';

const card = (style: string, html = '', tag = 'div') =>
  `<${tag} id="target" style="box-sizing: border-box; width: 240px; height: 160px; background: teal; ${style}">${html}</${tag}>`;
const inside = (html: string, style = '') => card(`padding: 20px; background: khaki; ${style}`, html);
const box = (style: string, html = '', tag = 'div') =>
  `<${tag} style="box-sizing: border-box; width: 200px; height: 120px; background: teal; ${style}">${html}</${tag}>`;
const photo = '<img src="/image.svg" style="display: block; width: 120px; height: 120px; border-radius: 50%">';
const host = (html: string) => `<div class="host" data-html='${html}'></div>`;
// Cut off, because html-to-image draws what is in an iframe twice, one below the other.
const frame = (html: string, attributes = '') =>
  `<iframe ${attributes} srcdoc='<body style="margin: 0">${html}</body>' style="display: block; box-sizing: border-box; width: 200px; height: 120px; border: 0; border-radius: 40px; overflow: hidden"></iframe>`;

const round: Record<string, string> = {
  'the element': card('border-radius: 40px'),
  'the element, with a border': card('border-radius: 40px; border: 10px solid navy'),
  'the element, with something in it that is cut off': card('border-radius: 40px; overflow: hidden', box('width: 100%; height: 100%; background: orange')),
  'the element, turned': `<div style="padding: 80px">${card('border-radius: 40px; rotate: 30deg')}</div>`,
  'the element, when it is a button': card('border-radius: 80px; border: 0', '', 'button'),
  'the element, when it is an image': '<img id="target" src="/image.svg" style="display: block; width: 160px; height: 160px; border-radius: 50%">',
  'the element, when it is a canvas': card('border-radius: 40px', '', 'canvas'),
  'the element, when it is an iframe': frame(box('background: orange'), 'id="target"'),
  'a box': inside(box('border-radius: 40px')),
  'a box deeper inside': inside(`<section><div>${box('border-radius: 40px')}</div></section>`),
  'a box with four different corners': inside(box('border-radius: 0 20px 40px 60px')),
  'a box with oval corners': inside(box('border-radius: 80px / 30px')),
  'a box with corners in percentages': inside(box('border-radius: 50% 20%')),
  'a box with a corner at the start of its text': inside(box('direction: rtl; border-start-start-radius: 60px; border-end-end-radius: 60px')),
  'a box with an outline': inside(box('border-radius: 40px; outline: 8px solid navy')),
  'a box that cuts off what is in it': inside(box('border-radius: 40px; overflow: hidden', box('background: orange'))),
  'a photo': inside(photo),
  'a photo in a <picture>': inside(`<picture><source srcset="/image.svg">${photo}</picture>`),
  'a text field': inside(box('display: block; border: 6px solid navy; border-radius: 60px', '', 'input')),
  'a button': inside(box('display: block; border: 0; border-radius: 60px', '', 'button')),
  'a canvas': inside(box('display: block; border-radius: 40px', '', 'canvas')),
  '::before and ::after': inside(`
    <style>
      .badge::before, .badge::after { content: ""; position: absolute; width: 90px; height: 90px; background: teal; border-radius: 45px }
      .badge::after { left: 130px; background: navy; border-radius: 10px 40px }
    </style>
    <div class="badge"></div>`, 'position: relative'),
  'a box in a shadow root': inside(host(box('border-radius: 40px'))),
  'an iframe, and a box in it': inside(frame(box('border-radius: 60px; background: orange'))),
};

const shaped: Record<string, string> = {
  'the element': card('border-radius: 60px; corner-shape: bevel'),
  'the element, turned': `<div style="padding: 80px">${card('border-radius: 60px; corner-shape: bevel; rotate: 30deg')}</div>`,
  'a box': inside(box('border-radius: 60px; corner-shape: scoop')),
  'a box with four different corners': inside(box('border-radius: 20px 40px 50px 60px; corner-shape: bevel squircle notch round')),
  '::before': inside(
    '<style>.badge::before { content: ""; display: block; height: 120px; background: teal; border-radius: 60px; corner-shape: bevel }</style><div class="badge"></div>'
  ),
};

for (const [group, cases] of [['round corners', round], ['corners in another shape', shaped]] as const) {
  for (const [name, html] of Object.entries(cases)) {
    test(`looks the same as on screen: ${group} of ${name}`, async ({ render, page }) => {
      const target = await render(html);
      test.skip(cases === shaped && !(await page.evaluate(() => CSS.supports('corner-shape: bevel'))), 'This browser only has round corners');
      await page.evaluate(() => {
        for (const host of document.querySelectorAll<HTMLElement>('.host')) host.attachShadow({ mode: 'open' }).innerHTML = host.dataset.html!;
      });
      await page.waitForFunction(() => [...document.querySelectorAll('iframe')].every((frame) => frame.contentDocument?.body?.children.length));
      await expectSameLook(page, target, { isSmoothed: true });
    });
  }
}
