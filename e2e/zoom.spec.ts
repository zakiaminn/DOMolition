import { expectSameLook, test } from './helpers';

// Places don't depend on it, and WebKit would use 2, which is a lot slower.
test.use({ deviceScaleFactor: 1 });

// Browsers give a dialog a maximum size of its own.
const STYLE = 'margin: 60px; padding: 0; border: 0; outline: 0; width: 200px; height: 120px; max-width: none; max-height: none; background: teal';
const inside = '<div style="width: 40px; height: 40px; background: orange"></div>';

const elements: Record<string, [html: string, open?: (element: HTMLElement) => void]> = {
  'an element': [`<div id="target" style="${STYLE}">${inside}</div>`],
  'a dialog': [`<dialog id="target" style="${STYLE}">${inside}</dialog>`, (dialog) => (dialog as HTMLDialogElement).showModal()],
  'a popover': [`<div popover id="target" style="${STYLE}">${inside}</div>`, (popover) => popover.showPopover()],
};

for (const [name, [html, open]] of Object.entries(elements)) {
  test(`on a zoomed page, the effect plays exactly over ${name}`, async ({ render, page }) => {
    const target = await render(html);
    if (open) await target.evaluate(open);
    for (const [root, body] of [[1.5, 1], [1, 0.5], [2, 1.5]]) {
      await test.step(`zoom ${root} on <html> and ${body} on <body>`, async () => {
        await page.evaluate(([root, body]) => {
          document.documentElement.style.zoom = String(root);
          document.body.style.zoom = String(body);
        }, [root, body]);
        await expectSameLook(page, target);
        // The same run, so this puts the element back.
        await target.evaluate((element) => window.DOMolition.shatter(element as HTMLElement).reset());
      });
    }
  });
}
