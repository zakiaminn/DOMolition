import { expect, expectSameLook, shatter, test } from './helpers';

// Large letters, so that thousands of pixels differ when the text is in the wrong place.
const FONT = 'margin: 10px; font: bold 40px/50px monospace; color: navy; background: lightblue; border: 5px solid teal';
const LINES = Array.from({ length: 20 }, (_, i) => `${i} ${'MWHN'.repeat(4)}`).join('\n');
const LINE = Array.from({ length: 20 }, (_, i) => `${i} MWHN`).join(' ');
// Without letters, as WebKit draws these a little smaller in a picture.
const OPTIONS = Array.from({ length: 20 }, (_, i) =>
  `<option style="background: ${['red', 'lime', 'blue', 'white', 'black'][i % 5]}; color: transparent">Option</option>`
).join('');
const textarea = (attributes: string, style = '') =>
  `<textarea ${attributes} style="${FONT}; width: 400px; height: 200px; padding: 10px; resize: none; ${style}">${LINES}</textarea>`;
const field = (attributes: string, style = '') => `<input ${attributes} value="${LINE}" style="${FONT}; width: 300px; ${style}">`;

const boxes: Record<string, [html: string, left: number, top: number]> = {
  'a textarea scrolled down': [textarea('id="target" class="box"'), 0, 330],
  'a textarea scrolled both ways': [textarea('id="target" class="box" wrap="off"', 'width: 200px'), 90, 330],
  // The text has its own line, as letters are a little smaller in a picture: what comes after them can move a pixel.
  'an element with a scrolled textarea inside': [
    `<div id="target" style="width: 600px; background: orange"><p style="margin: 0; font: 16px/20px sans-serif">Text</p>${textarea('class="box"')}</div>`, 0, 330,
  ],
  'a text field scrolled sideways': [field('id="target" class="box"'), 700, 0],
  'a text field scrolled from right to left': [field('id="target" class="box" dir="rtl"'), -700, 0],
  'an element with a scrolled text field inside': [
    `<div id="target" style="width: 600px; background: orange">${field('class="box"', 'padding: 20px; text-indent: 30px')}</div>`, 700, 0,
  ],
  'a list of options scrolled down': [`<select id="target" class="box" size="4" style="${FONT}; width: 400px">${OPTIONS}</select>`, 0, 9999],
  'an element with a scrolled list of options inside': [
    `<div id="target" style="width: 600px; background: orange"><select class="box" size="4" style="${FONT}">${OPTIONS}</select></div>`, 0, 9999,
  ],
};

for (const [name, [html, left, top]] of Object.entries(boxes)) {
  test(`looks the same as on screen: ${name}`, async ({ render, page }) => {
    const target = await render(html);
    const isScrolled = await page.locator('.box').evaluate((box, [left, top]) => {
      // Not with `scrollTo()`, which does nothing to a list of options in WebKit.
      box.scrollLeft = left;
      box.scrollTop = top;
      return Math.abs(box.scrollLeft) + box.scrollTop > 50;
    }, [left, top]);
    expect(isScrolled).toBe(true);
    await expectSameLook(page, target, { isSmoothed: true });
  });
}

test('text in a scrolled textarea stays text', async ({ render, page }) => {
  const target = await render(textarea('id="target"'));
  await target.evaluate((box) => {
    (box as HTMLTextAreaElement).value = `${'\n'.repeat(20)}<b>MWHN</b> &amp; <img src="x" onerror="document.title = 'Taken for HTML'">`;
    box.scrollTop = box.scrollHeight;
  });
  await expectSameLook(page, target, { isSmoothed: true });
  await expect(page).toHaveTitle('DOMolition tests');
});

for (const outcome of ['worked', 'failed', 'was reset'] as const) {
  for (const [name, html, left, top] of [['textarea', textarea('class="box"'), 0, 330], ['text field', field('class="box"'), 700, 0]] as const) {
    test(`a ${name} keeps its focus, selection and scroll position after a capture that ${outcome}`, async ({ render }) => {
      const target = await render(`<div id="target" style="width: 600px">${html}</div>`);
      const [before, after] = await target.evaluate(async (element, [outcome, left, top]) => {
        const box = element.querySelector<HTMLTextAreaElement | HTMLInputElement>('.box')!;
        // Events come a frame later. And so does Firefox scrolling to the selection.
        const frames = () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
        box.focus();
        box.setSelectionRange(3, 12);
        await frames();
        box.scrollLeft = Number(left);
        box.scrollTop = Number(top);
        await frames();
        const events: string[] = [];
        for (const type of ['scroll', 'select', 'blur', 'input']) box.addEventListener(type, () => events.push(type));
        const look = () => ({
          left: box.scrollLeft,
          top: box.scrollTop,
          selection: [box.selectionStart, box.selectionEnd],
          hasFocus: document.activeElement === box,
          html: box.outerHTML,
          hasOurs: Object.hasOwn(box, 'cloneNode'),
          events: [...events],
        });
        const before = look();

        if (outcome === 'failed') HTMLCanvasElement.prototype.getContext = () => null;
        // At the end of the capture. After that the element is hidden, which does take the focus away.
        const captured = new Promise<ReturnType<typeof look>>((resolve) => {
          new MutationObserver(() => document.querySelector('canvas[data-domolition]') && resolve(look())).observe(document.body, { childList: true });
        });
        const { finished, reset } = window.DOMolition.shatter(element as HTMLElement);
        if (outcome === 'worked') return [before, await captured];
        if (outcome === 'failed') await finished.catch(() => {});
        // Halfway: the copy is being made by then.
        if (outcome === 'was reset') await new Promise((done) => setTimeout(done));
        reset();
        await frames();
        return [before, look()];
      }, [outcome, left, top] as const);
      expect(before).toMatchObject({ selection: [3, 12], hasFocus: true, hasOurs: false });
      expect(before.left + before.top).toBeGreaterThan(300);
      expect(after).toEqual(before);
    });
  }
}
