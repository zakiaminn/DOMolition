import type { Page } from '@playwright/test';
import { differentPixels, expect, expectOnlyHidden, expectSameLook, freezeWithoutCracks, shatter, test } from './helpers';

// Small, and one pixel per pixel. Nothing here depends on it, and it keeps WebKit fast.
test.use({ deviceScaleFactor: 1, viewport: { width: 640, height: 900 } });

// Solid blocks, so there is a lot of colour to compare. Letters are for what doesn't change a block.
const BLOCKS = '█████';
const LETTERS = 'MWHNKMWH';

interface Case {
  /** Styles for `::placeholder`, from a style sheet. */
  placeholder?: string;
  /** Styles for the field, from a style sheet too. */
  field?: string;
  /** And for the field while it shows its placeholder. */
  shown?: string;
  attributes?: string;
  value?: string;
  text?: string;
}

const cases: Record<string, Case> = {
  'the grey of the browser': {},
  color: { placeholder: 'color: rgb(200, 0, 0)' },
  '-webkit-text-fill-color': { placeholder: 'color: red; -webkit-text-fill-color: lime' },
  opacity: { placeholder: 'color: blue; opacity: 0.4' },
  'a mix with the colour of the field': { placeholder: 'opacity: 1; color: color-mix(in srgb, currentcolor 50%, transparent)', field: 'color: navy' },
  'color: transparent': { placeholder: 'color: transparent' },
  'font-size': { placeholder: 'font-size: 14px' },
  'letter-spacing': { placeholder: 'letter-spacing: 9px' },
  'font-style': { placeholder: 'color: black; font-style: italic', text: LETTERS },
  'font-weight': { placeholder: 'color: black; font-weight: bold', text: LETTERS },
  'a field with a colour': { field: 'color: purple' },
  'a field with a -webkit-text-fill-color': { field: '-webkit-text-fill-color: crimson' },
  'a field with a value': { placeholder: 'color: red', value: BLOCKS },
  'a field with a value and colours': { placeholder: 'color: red', field: 'color: red; -webkit-text-fill-color: green', value: BLOCKS },
  'a disabled field': { attributes: 'disabled' },
  'a disabled field with a value': { attributes: 'disabled', value: BLOCKS },
  'a field with :placeholder-shown': { shown: 'background: gold; color: blue; border-color: red' },
  'color-scheme: dark': { field: 'color-scheme: dark; background: Canvas; color: CanvasText' },
  'color-scheme: light dark': { field: 'color-scheme: light dark; background: Canvas; color: CanvasText' },
};

const FIELD = 'box-sizing: border-box; width: 200px; height: 42px; margin: 0; padding: 5px; border: 1px solid teal; border-radius: 0; font: 24px/30px Arial; resize: none; appearance: none; background: white; vertical-align: top';
/** An `<input>` and a `<textarea>`, next to each other. */
const fields = ({ attributes = '', value = '', text = BLOCKS }: Case, name = '') =>
  `<input class="${name}" placeholder="${text}" value="${value}" ${attributes}> <textarea class="${name}" placeholder="${text}" ${attributes}>${value}</textarea>`;
const element = (html: string) => `<div id="target" style="width: 500px; background: khaki">${html}</div>`;

/** Adds a style sheet to the page, outside the element. What is in the element gets copied with it. */
const addSheet = (page: Page, rules: string) => page.addStyleTag({ content: `input, textarea { ${FIELD} } ${rules}` });

for (const colorScheme of ['light', 'dark'] as const) {
  test(`placeholders look the same as on screen, with a ${colorScheme} theme`, async ({ render, page }) => {
    await page.emulateMedia({ colorScheme });
    const all = Object.values(cases);
    await addSheet(page, all.map(({ placeholder = '', field = '', shown = '' }, i) =>
      `.case${i} { ${field} } .case${i}:placeholder-shown { ${shown} } .case${i}::placeholder { ${placeholder} }`).join('\n'));
    const target = await render(element(all.map((one, i) => `<p style="margin: 0">${fields(one, `case${i}`)}</p>`).join('')));
    const rows = await target.locator('p').evaluateAll((rows) => rows.map((row) => row.getBoundingClientRect().toJSON()));
    const look = async () => {
      const shots: Buffer[] = [];
      for (const clip of rows) shots.push(await page.screenshot({ clip }));
      return shots;
    };
    await freezeWithoutCracks(page);
    const before = await look();
    await (await shatter(target)).canvas();
    await expect(target).toHaveCSS('opacity', '0');
    const during = await look();
    for (const [i, name] of Object.keys(cases).entries()) {
      // Letters are nothing but edges, so there only big differences count.
      const isText = !!all[i].text;
      const different = await differentPixels(page, before[i], during[i], isText ? 128 : 8, { skipEdges: !isText });
      expect.soft(different, name).toBeLessThanOrEqual(isText ? 300 : 0);
    }
  });
}

const RED = '::placeholder { color: red }';
const targets: Record<string, string> = {
  'an <input> as the element': `<input id="target" placeholder="${BLOCKS}">`,
  'a <textarea> as the element': `<textarea id="target" placeholder="${BLOCKS}"></textarea>`,
  'in an open dialog': element(`${fields({})}<dialog style="width: 500px; padding: 0; border: 0; outline: 0">${fields({})}</dialog>`),
  'in a shadow root': element(`<div class="host"></div>`),
};

for (const [name, html] of Object.entries(targets)) {
  test(`placeholders look the same as on screen: ${name}`, async ({ render, page }) => {
    await addSheet(page, RED);
    const target = await render(html);
    await page.evaluate((html) => {
      document.querySelector('dialog')?.showModal();
      const host = document.querySelector('.host');
      if (host) host.attachShadow({ mode: 'open' }).innerHTML = html;
    }, `<style>input, textarea { ${FIELD} } ${RED}</style>${fields({})}`);
    await expectSameLook(page, target, { isSmoothed: true });
  });
}

test('placeholders look the same as on screen: in <body>', async ({ render, page }) => {
  await addSheet(page, RED);
  await render(fields({}));
  await expectSameLook(page, page.locator('body'), { isSmoothed: true });
});

test('nothing on the page changes to take a picture of placeholders', async ({ render, page }) => {
  await addSheet(page, RED);
  await expectOnlyHidden(await render(element(fields({}) + fields({ value: BLOCKS }))));
});
