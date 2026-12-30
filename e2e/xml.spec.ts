import type { Page } from '@playwright/test';
import { css, expect, expectOnlyHidden, expectSameLook, shatter, test, type Color } from './helpers';

// HTML that isn't fine as XML. The picture is made of XML, so this has to be taken out of the copy.
// Small, and one pixel per pixel. Nothing here depends on it, and it keeps WebKit fast.
test.use({ deviceScaleFactor: 1, viewport: { width: 640, height: 480 } });
test.beforeEach(({ page, site }) => page.goto(site));

const NAMES = [
  // Alpine.js, Vue, Livewire, htmx, Svelte and Angular.
  '@click="a"', ':class="{ b: c }"', 'x-on:click.outside="d"', 'v-bind:x.y="e"', 'wire:click="f"', 'hx-on::load="g"',
  'on:click|once="h"', '(click)="i"', '[x]="j"', '#ref', '*ngIf="k"',
  // Typing errors, and letters that only some browsers allow in XML.
  'a"b"', "c'd", '$e', '{f}', '1g', '-h', 'i:="j"', ':', 'xml:1k', 'größe', 'ª', '🎉',
  // A prefix that means nothing here. Word leaves these behind, with the wrong `xmlns`.
  'xlink:href="#l"', 'xmlns:o=""', 'o:m="n"', 'xmlns="http://www.w3.org/TR/REC-html40"',
];

let count = 0;
/** Every box has its own colour, so any change shows. */
const box = (attributes = '', html = '', tag = 'div') =>
  `<${tag} ${attributes} style="display: block; width: 30px; height: 20px; background: rgb(${(count++ * 67) % 256}, ${(count * 37) % 256}, 120)">${html}</${tag}>`;

const TAGS = [
  ...['o:p', 'fb:like', 'p"x', 'größe:x'].map((tag) => box('title="a"', box('', '', 'i'), tag)),
  // Not every browser smooths letters the same in a picture, so this one can't be seen.
  '<style>.before::before { content: "%1%"; color: transparent; display: block; width: 10px; height: 10px; background: gold }</style><o:p class="before"></o:p>',
];
const COMMENTS = ['<!----- a ----->', '<!-- a -- b -->', '<!-- a --->', '<?xml version="1.0"?>', '<?php echo 1 ?>', '<?xml:namespace prefix="o" ns="a" />']
  .map((comment) => comment + box());
/** What programs like Inkscape and Illustrator put in an SVG. */
const DRAWING = `
  <!-- Generator: a -- b --><sodipodi:namedview inkscape:zoom="1"><inkscape:grid/></sodipodi:namedview>
  <metadata><rdf:RDF><cc:Work rdf:about=""/></rdf:RDF></metadata><title>%1%</title>
  <style>.a { fill: orange } /* > & < %1% */</style><g inkscape:label="a" @click="b"><rect class="a" id="a" width="20" height="20" :x="1"/></g>
  <use xlink:href="#a" x="30" inkscape:label="b"/><path stroke="blue" stroke-width="10" d="M60 10%c%L90 10"/>
  <foreignObject x="100" width="60" height="20"><div @click="a"><template><p @click="b">%1%</p></template>${box('', '', 'o:p')}</div></foreignObject>`;
const svg = (attributes = '') => `<svg width="200" height="20" xmlns:inkscape="b" xmlns:c="" ${attributes}>${DRAWING}</svg>`;

const EVERYTHING = [...NAMES.map((name) => box(name)), ...TAGS, ...COMMENTS, svg('@click="a" style="background: teal"')].join('');
const element = (html: string, attributes = '', tag = 'div') =>
  `<${tag} id="target" ${attributes} style="display: flex; flex-wrap: wrap; gap: 5px; width: 400px; padding: 10px; background: khaki">${html}</${tag}>`;

/** With this in its shadow root, and `slotted` in the element itself. */
const component = (html: string, slotted = '') => `<div class="host" data-html='${html.replaceAll("'", '')}'>${slotted}</div>`;

/** Puts HTML on the page. In it, `%c%` is the character U+000C, as not every character arrives there by itself. */
const show = async (page: Page, html: string) => {
  await page.evaluate((html) => {
    const decoded = html.replace(/%([\da-f]+)%/g, (_, code) => String.fromCharCode(parseInt(code, 16)));
    document.body.replaceChildren(document.createRange().createContextualFragment(decoded));
    for (const host of document.querySelectorAll<HTMLElement>('.host')) host.attachShadow({ mode: 'open' }).innerHTML = host.dataset.html!;
    for (const dialog of document.querySelectorAll('dialog')) dialog.showModal();
  }, html);
  return page.locator('#target');
};

const cases: Record<string, string> = {
  'on and in the element': element(EVERYTHING, NAMES.join(' ')),
  'when the element is <o:p>': element(box(':a="1"') + TAGS.join(''), 'class="b" @click="a"', 'o:p'),
  'on and in an SVG that is the element': svg('id="target" @click="a" style="background: teal"'),
  'in a shadow root and what is slotted in it': element(
    component(`<style>div { margin: 2px }</style>${box('@click="a"')}<!-- a -- b --><slot @b="c"></slot>${TAGS[0]}`, box(':a="b"') + TAGS[1])
  ),
  'in an open dialog': element(
    `${box()}<dialog @click="a" style="padding: 0; border: 0; outline: 0; width: 300px; height: 400px; background: teal">${EVERYTHING}</dialog>`
  ),
};

for (const [name, html] of Object.entries(cases)) {
  test(`looks the same as on screen with HTML that isn't XML: ${name}`, async ({ page }) => {
    await expectSameLook(page, await show(page, html));
  });
}

test("looks the same as on screen with HTML that isn't XML: on and in <body>", async ({ page }) => {
  await page.setContent(`<!doctype html><script src="/domolition.global.js"></script><body ${NAMES.join(' ')} style="margin: 0">${element(EVERYTHING)}</body>`);
  await expectSameLook(page, page.locator('body'));
});

test("looks the same as on screen with HTML that isn't XML: in an iframe", async ({ page }) => {
  const target = await show(page, element('<iframe @load="a" style="width: 200px; height: 60px; border: 0; overflow: hidden"></iframe>'));
  // As high as the iframe: html-to-image draws what is in it twice, one below the other.
  await page.evaluate((html) => {
    const { body } = document.querySelector('iframe')!.contentDocument!;
    body.style.margin = '0';
    body.innerHTML = html;
  }, `<div :a="b" style="height: 60px; background: teal"><!-- a -- b -->${box('@click="a"')}${TAGS[0]}</div>`);
  await expectSameLook(page, target);
});

/** Puts an SVG from a file in the element. There, names can have a prefix that means something. */
const showFile = async (page: Page, content: string) => {
  const target = await show(page, element(''));
  await target.evaluate((target, content) => {
    const file = `<svg xmlns="http://www.w3.org/2000/svg" xmlns:link="http://www.w3.org/1999/xlink" xmlns:a="b" width="300" height="60" a:b="c">${content}</svg>`;
    target.append(document.importNode(new DOMParser().parseFromString(file, 'image/svg+xml').documentElement, true));
  }, content);
  return target;
};

test('looks the same as on screen: names with a prefix that means something', async ({ page }) => {
  await expectSameLook(page, await showFile(page, `<?a b?><!-- a --><a:b a:c="d"/><style><![CDATA[rect { fill: orange } /* > & < */]]></style>
    <defs><rect id="a" width="20" height="20"/></defs><use link:href="#a"/><use link:href="#a" x="30" xml:lang="en"/>`));
});

test('looks the same as on screen: spaces that an SVG keeps with xml:space', async ({ page }) => {
  await expectSameLook(page, await showFile(page, '<text xml:space="preserve" y="50" font-size="50">█    █</text>'), { isSmoothed: true });
});

// Characters that XML doesn't have. Browsers do show something for most of them, or keep room for it.
const CHARACTERS = {
  'control characters': ['%1%', '%b%', '%c%', '%1f%'],
  'half an emoji': ['%d83d%', '%de00%'],
  'U+FFFE and U+FFFF': ['%fffe%', '%ffff%'],
};

for (const [name, characters] of Object.entries(CHARACTERS)) {
  test(`text stays where it is with characters that XML doesn't have: ${name}`, async ({ page }) => {
    // What comes after the text shows how wide it is, and where its lines break.
    const colors: Color[] = [];
    const end = () => {
      colors.push([200, (colors.length * 40) % 256, 0]);
      return `<b style="display: inline-block; width: 12px; height: 12px; background: ${css(colors.at(-1)!)}"></b>`;
    };
    const texts = characters.flatMap((character) => [
      `<p>${`a${character}b `.repeat(3)}${end()}</p>`,
      `<p style="width: 220px">${`Some words${character} here and${character}there, `.repeat(3)}${end()}</p>`,
      `<p style="display: flex; gap: 20px"><i>a</i>b${character}c${end()}</p>`,
    ]);
    const target = await show(page, `<style>p { margin: 0; font: 16px/20px Arial }</style><div id="target" title="${characters}" style="width: 400px">${texts.join('')}</div>`);
    const places = await target.locator('b').evaluateAll((ends) => ends.map((end) => [end.getBoundingClientRect().x, end.getBoundingClientRect().y]));
    const run = await shatter(target, { shardCount: 4 });
    for (const [index, color] of colors.entries()) {
      const { x, y } = (await run.painted(color))!.box;
      const off = Math.max(Math.abs(x - places[index][0]), Math.abs(y - places[index][1]));
      expect.soft(off, `text ${index}: ${texts[index]}, at ${x}, ${y} and not at ${places[index]}`).toBeLessThanOrEqual(3);
    }
  });
}

test('a form feed between two blocks takes up no room', async ({ page }) => {
  await expectSameLook(page, await show(page, `<div id="target" style="width: 100px">${box()}%a%%c%%a%${box()}%c%</div>`));
});

test("starts with fields that have characters in them that XML doesn't have", async ({ page }) => {
  const text = 'a%1%b%c%c%d83d%d%ffff%';
  const target = await show(page, element(
    `<input value="${text}"><input placeholder="${text}"><textarea>${text}</textarea><textarea rows="1">${'a%1%\n'.repeat(9)}</textarea><select><option>${text}</option></select>`
  ));
  await target.locator('textarea').last().evaluate((field) => (field.scrollTop = 40));
  await (await shatter(target)).canvas();
});

test("nothing on the page changes to take a picture of HTML that isn't XML", async ({ page }) => {
  await expectOnlyHidden(await show(page, element(EVERYTHING + 'a%1%b%c%c%d83d%', NAMES.join(' '))));
});
