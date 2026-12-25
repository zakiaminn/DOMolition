import type { DestructionEffect } from '../src/vanilla';
import { expect, shatter, test } from './helpers';

const EFFECTS: DestructionEffect[] = ['grid', 'glass', 'implode', 'collapse', 'slice', 'melt', 'disintegrate'];
const card = (style = '') => `<div id="target" style="width: 200px; height: 120px; margin: 40px; background: teal; ${style}"></div>`;

for (const effect of EFFECTS) {
  test(`${effect} plays on when the element is removed once it is gone`, async ({ render, page }) => {
    // Tall, as `melt` can be over two slow frames later with a low one.
    const target = await render(card('height: 300px'));
    const result = await target.evaluate(async (element, effect) => {
      const events: string[] = [];
      const { gone, finished } = window.DOMolition.shatter(element as HTMLElement, {
        effect,
        clearRubbleAfter: 50,
        onComplete: () => void events.push('onComplete'),
      });
      finished.then(() => events.push('finished'));
      await gone;
      events.push('gone');
      element.remove();

      const canvas = document.querySelector<HTMLCanvasElement>('canvas[data-domolition]')!;
      const before = canvas.toDataURL();
      let isPlaying = false;
      for (let i = 0; i < 60 && canvas.isConnected && !isPlaying; i++) {
        await new Promise(requestAnimationFrame);
        isPlaying = canvas.isConnected && canvas.toDataURL() !== before;
      }
      await finished;
      return { events, isPlaying };
    }, effect);

    expect(result).toEqual({ events: ['gone', 'onComplete', 'finished'], isPlaying: true });
    await expect(page.locator('canvas[data-domolition]')).toHaveCount(0);
  });
}

test('with reduced motion, gone comes when the fade ends', async ({ render, page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const target = await render(card());
  const events = await target.evaluate(async (element) => {
    const events: string[] = [];
    const { gone, finished } = window.DOMolition.shatter(element as HTMLElement);
    setTimeout(() => events.push('halfway'), 100);
    gone.then(() => events.push('gone'));
    await finished.then(() => events.push('finished'));
    return events;
  });
  expect(events).toEqual(['halfway', 'gone', 'finished']);
});

test('gone comes straight away for an element with no size', async ({ render }) => {
  const target = await render(card('display: none'));
  const events = await target.evaluate(async (element) => {
    const events: string[] = [];
    requestAnimationFrame(() => events.push('frame'));
    const { gone, finished } = window.DOMolition.shatter(element as HTMLElement);
    gone.then(() => events.push('gone'));
    await finished.then(() => events.push('finished'));
    return events;
  });
  expect(events).toEqual(['gone', 'finished']);
});

for (const moment of ['the picture is taken', 'the element is gone'] as const) {
  test(`reset() before ${moment} settles gone`, async ({ render, page }) => {
    const target = await render(card());
    const run = await shatter(target, { effect: 'collapse' });
    if (moment === 'the element is gone') await run.canvas();
    await run.reset();
    await run.gone();
    await expect(target).toHaveCSS('opacity', '1');
    await expect(page.locator('canvas[data-domolition]')).toHaveCount(0);
  });
}

test('a second call shares gone with the first', async ({ render }) => {
  const target = await render(card());
  const isShared = await target.evaluate((element) => {
    const [first, second] = [0, 1].map(() => window.DOMolition.shatter(element as HTMLElement));
    return first.gone === second.gone;
  });
  expect(isShared).toBe(true);
});

for (const handled of [['gone'], ['finished'], ['gone', 'finished'], []] as const) {
  test(`a failed capture with ${handled.join(' and ') || 'nothing'} handled`, async ({ render }) => {
    const target = await render(card());
    const result = await target.evaluate(async (element, handled) => {
      HTMLCanvasElement.prototype.getContext = () => null;
      let unhandled = 0;
      const reported = new Promise<void>((resolve) => {
        window.addEventListener('unhandledrejection', (event) => {
          event.preventDefault();
          unhandled++;
          resolve();
        });
      });
      const handle = window.DOMolition.shatter(element as HTMLElement);
      const outcomes = handled.map((name) => handle[name].then(() => 'resolved', () => 'rejected'));
      if (!handled.length) await reported;
      const settled = await Promise.all(outcomes);
      // Browsers report an unhandled rejection right after the task it happened in.
      await new Promise((done) => setTimeout(done, 100));
      return { settled, unhandled };
    }, handled);
    // Silent as long as one of the two is handled.
    expect(result).toEqual({ settled: handled.map(() => 'rejected'), unhandled: handled.length ? 0 : 1 });
  });
}
