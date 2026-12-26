import type { Locator } from '@playwright/test';
import type { DestructionEffect } from '../src/vanilla';
import { expect, shatter, test } from './helpers';

const card = (style = '') => `<div id="target" style="width: 200px; height: 120px; background: teal; ${style}"></div>`;
const EFFECTS: DestructionEffect[] = ['grid', 'glass', 'implode', 'collapse', 'slice', 'melt', 'disintegrate'];

const state = (target: Locator) =>
  target.evaluate((element) => {
    const { style, inert } = element as HTMLElement;
    return { opacity: style.opacity, inert, canvases: document.querySelectorAll('canvas').length };
  });
const GONE = { opacity: '0', inert: true, canvases: 0 };
const BACK = { opacity: '', inert: false, canvases: 0 };

for (const effect of EFFECTS) {
  test(`${effect} finishes straight away on an element with display: none`, async ({ render }) => {
    const target = await render(card('display: none'));
    // Nothing waits for a frame or a timer here, so "straight away" can't depend on how fast the machine is.
    const events = await target.evaluate(async (element, effect) => {
      const events: string[] = [];
      requestAnimationFrame(() => events.push('frame'));
      const { finished } = window.DOMolition.shatter(element as HTMLElement, { effect, onComplete: () => void events.push('onComplete') });
      events.push('returned');
      await finished;
      return events;
    }, effect);
    expect(events).toEqual(['returned', 'onComplete']);
    expect(await state(target)).toEqual(GONE);

    // A late call gets the finished run back, and can still reset it.
    const late = await shatter(target, { effect });
    await late.finished();
    await late.reset();
    expect(await state(target)).toEqual(BACK);
  });
}

const unseen = {
  'inside something with display: none': `<div style="display: none">${card()}</div>`,
  'with no height': card('height: 0'),
  'scaled down to nothing': `<div style="transform: scale(0)">${card()}</div>`,
};

for (const [name, html] of Object.entries(unseen)) {
  test(`finishes straight away on an element ${name}`, async ({ render }) => {
    const target = await render(html);
    const run = await shatter(target, { effect: 'slice' });
    await run.finished();
    expect(await run.completions()).toBe(1);
    expect(await state(target)).toEqual(GONE);
  });
}

for (const effect of ['glass', 'slice'] as const) {
  test(`${effect} finishes when the dialog around the element closes while the picture is taken`, async ({ render }) => {
    const target = await render(`<dialog>${card()}</dialog>`);
    // In one go, so the picture can't be ready before the dialog closes.
    const completions = await target.evaluate(async (element, effect) => {
      const dialog = element.closest('dialog')!;
      dialog.showModal();
      let completions = 0;
      const { finished } = window.DOMolition.shatter(element as HTMLElement, { effect, onComplete: () => void completions++ });
      dialog.close();
      await finished;
      return completions;
    }, effect);
    expect(completions).toBe(1);
    expect(await state(target)).toEqual(GONE);
  });
}
