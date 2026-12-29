import type { ElementHandle, Page } from '@playwright/test';
import type { ShatterConfig, ShatterHandle } from '../src/vanilla';
import { expect, test } from './helpers';

// An element with a transition fades back in after reset(). Here that takes so long that it still can't be seen
// when the next effect starts, however slow the machine is.
const SLOW = 'transition: opacity 1000s';
// With a delay of -1s, it is over from the start.
const HALF = '@keyframes half { to { opacity: 0.5 } }';

// Small, and one pixel per pixel. Nothing here depends on it, and it keeps WebKit fast.
test.use({ deviceScaleFactor: 1, viewport: { width: 640, height: 480 } });

declare global {
  interface Window {
    /** Waits this many frames. */
    wait: (frames: number) => Promise<void>;
    /** Breaks an element. Also returns how visible these parts of it are in the first frame, from 0 to 1. */
    play: (element: Element, parts?: Iterable<Element>, config?: ShatterConfig) => Promise<{ handle: ShatterHandle; seen: number[] }>;
    /** Holds a fade of the page itself at 40%. */
    hold: (element: Element) => Promise<void>;
  }
}

test.beforeEach(async ({ page, site }) => {
  await page.goto(site);
  await page.evaluate(() => {
    // No cracks: they can be anywhere.
    CanvasRenderingContext2D.prototype.stroke = () => {};
    window.wait = async (frames) => {
      while (frames--) await new Promise(requestAnimationFrame);
    };
    window.play = async (element, parts = [element], config = {}) => {
      const boxes = [...parts].map((part) => part.getBoundingClientRect());
      const firstFrame = new Promise<number[]>((resolve) => {
        new MutationObserver((records, observer) => {
          for (const added of records.flatMap((record) => [...record.addedNodes])) {
            if (!(added instanceof HTMLCanvasElement) || !added.dataset.domolition) continue;
            observer.disconnect();
            const ctx = added.getContext('2d')!;
            resolve(boxes.map(({ x, y, width, height }) => {
              const [, , , alpha] = ctx.getImageData(Math.floor(x + width / 2), Math.floor(y + height / 2), 1, 1).data;
              return Math.round((alpha / 255) * 100) / 100;
            }));
          }
        }).observe(document.documentElement, { childList: true, subtree: true });
      });
      const handle = window.DOMolition.shatter(element as HTMLElement, { effect: 'glass', shardCount: 4, reducedMotion: 'ignore', ...config });
      const seen = await Promise.race([firstFrame, handle.finished.then(() => [])]);
      // Until the browser has seen it hidden. Or after a reset() now, nothing would have to fade back in.
      await window.wait(2);
      return { handle, seen };
    };
    window.hold = async (element) => {
      await window.wait(1);
      for (const fade of element.getAnimations()) {
        fade.pause();
        fade.currentTime = Number(fade.effect!.getComputedTiming().duration) * 0.4;
      }
    };
  });
});

interface Case {
  css?: string;
  html: string;
  /** What to look at in the picture. */
  parts?: string;
  /** How visible that is. */
  looks?: number;
}

const show = (page: Page, { css = '', html }: Pick<Case, 'css' | 'html'>) =>
  page.evaluate(async ([css, html]) => {
    document.body.innerHTML = `<style>${css}</style>${html}`;
    await Promise.all([...document.querySelectorAll('iframe')].map((frame) => new Promise((resolve) => (frame.onload = resolve))));
  }, [css, html]);

const card = (style = '', id = 'target') => `<div id="${id}" style="width: 200px; height: 100px; background: teal; ${style}"></div>`;
const svg = (style = '', id = 'target') =>
  `<svg id="${id}" width="200" height="100" style="display: block; ${style}"><rect width="100" height="100" fill="teal"/><g><rect x="100" width="100" height="100" fill="navy"/></g></svg>`;

const elements: Record<string, Record<string, Case>> = {
  'HTML elements': {
    'an inline transition': { html: card(SLOW) },
    'one from a style sheet': { css: `#target { ${SLOW} }`, html: card() },
    'on everything': { css: '* { transition: all 1000s }', html: card() },
    'with a delay': { html: card('transition: opacity 1s 1000s') },
    'an important one': { html: card(`${SLOW} !important`) },
    'its own opacity': { html: card(`opacity: 0.5; ${SLOW}`), looks: 0.5 },
    'its own opacity from a style sheet': { css: '#target { opacity: 0.5; transition: all 1000s }', html: card(), looks: 0.5 },
    'turned': { html: card(`margin: 80px; transform: rotate(30deg); ${SLOW}`) },
    'a canvas': { html: `<canvas id="target" style="background: teal; ${SLOW}"></canvas>` },
    'a video': { html: `<video id="target" style="background: teal; ${SLOW}"></video>` },
    'an iframe': { html: `<iframe id="target" srcdoc="<div style='height: 200px; background: teal'></div>" style="${SLOW}"></iframe>` },
  },
  // Animations and `!important` win from the usual inline styles.
  'animated and important elements': {
    'an important opacity': { css: '#target { opacity: 0.5 !important; transition: opacity 1000s !important }', html: card(), looks: 0.5 },
    'an important inline opacity': { html: card(`opacity: 0.5 !important; ${SLOW}`), looks: 0.5 },
    'a finished animation': { css: `${HALF} #target { animation: half 1s -1s both }`, html: card(), looks: 0.5 },
    'one with a transition': { css: `${HALF} #target { animation: half 1s -1s both; ${SLOW} }`, html: card(), looks: 0.5 },
    'one on an <svg>': { css: `${HALF} #target { animation: half 1s -1s both }`, html: svg(), parts: 'rect', looks: 0.5 },
  },
  // These are hidden with `visibility` too, which the shapes in them take over.
  SVGs: {
    'opacity': { html: svg(SLOW), parts: 'rect' },
    'everything': { html: svg('transition: all 1000s'), parts: 'rect' },
    'everything, with a delay': { html: svg('transition: all 1s 1000s'), parts: 'rect' },
    'visibility': { html: svg('transition: visibility 1s 1000s'), parts: 'rect' },
    'only the shapes': { css: 'svg * { transition: all 1000s }', html: svg(), parts: 'rect' },
    'only the shapes, with a delay': { css: 'svg * { transition: all 1s 1000s }', html: svg(), parts: 'rect' },
    'the shapes too': { css: 'svg, svg * { transition: all 1s 1000s }', html: svg('opacity: 0.5'), parts: 'rect', looks: 0.5 },
    'a shape that is used again': {
      css: 'svg, svg * { transition: all 1s 1000s }',
      html: '<svg id="target" width="200" height="100"><rect id="shape" width="100" height="100" fill="teal"/><use href="#shape" x="100"/></svg>',
      parts: 'rect, use',
    },
  },
};

for (const [name, cases] of Object.entries(elements)) {
  test(`an effect right after reset() is as visible as the first one: ${name}`, async ({ page }) => {
    for (const [name, { parts = '#target', looks = 1, ...one }] of Object.entries(cases)) {
      await show(page, one);
      const seen = await page.evaluate(async (selector) => {
        const target = document.querySelector('#target')!;
        const parts = document.querySelectorAll(selector);
        let { handle, seen } = await window.play(target, parts);
        const all = { first: seen } as Record<string, number[]>;
        for (const frames of [0, 1, 3]) {
          // Shapes with a transition are only hidden when that is over.
          target.getAnimations({ subtree: true }).forEach((animation) => animation.finish());
          handle.reset();
          await window.wait(frames);
          ({ handle, seen } = await window.play(target, parts));
          all[`${frames} frames after reset()`] = seen;
        }
        return all;
      }, parts);
      const same = Array(await page.locator(parts).count()).fill(looks);
      expect.soft(seen, name).toEqual({ first: same, '0 frames after reset()': same, '1 frames after reset()': same, '3 frames after reset()': same });
    }
  });
}

test('an effect on the whole page right after reset() is as visible as the first one', async ({ page }) => {
  for (const css of [`body { margin: 20px; ${SLOW} }`, 'html { background: khaki } body { opacity: 0.5; transition: all 1s 1000s }']) {
    for (const root of ['body', 'html']) {
      await show(page, { css, html: card() });
      const [first, ...others] = await page.evaluate(async (root) => {
        const all = [];
        for (const frames of [0, 0, 3]) {
          await window.wait(frames);
          const { handle, seen } = await window.play(document.querySelector(root)!, document.querySelectorAll('#target'));
          handle.reset();
          all.push(...seen);
        }
        return all;
      }, root);
      expect.soft(first, css).toBe(css.includes('0.5') ? 0.5 : 1);
      expect.soft(others, `<${root}>, ${css}`).toEqual([first, first]);
    }
  }
});

test('it does not matter when or how often reset() was called', async ({ page }) => {
  await show(page, { html: card(SLOW) });
  const seen = await page.evaluate(async () => {
    const target = document.querySelector<HTMLElement>('#target')!;
    const all: Record<string, number[]> = {};
    let { handle } = await window.play(target);
    const playAfter = async (name: string) => {
      ({ handle, seen: all[name] } = await window.play(target));
    };
    /** Longer than the microtasks in which the element is copied. */
    const start = async () => {
      handle = window.DOMolition.shatter(target, { reducedMotion: 'ignore' });
      await new Promise((done) => setTimeout(done));
    };

    for (const name of ['a second one', 'a third one', 'a fourth one']) {
      handle.reset();
      await playAfter(name);
    }

    handle.reset();
    for (let i = 0; i < 5; i++) window.DOMolition.shatter(target, { reducedMotion: 'ignore' }).reset();
    await playAfter('after five that were called off at once');

    handle.reset();
    await start();
    handle.reset();
    await playAfter('after one that was called off while it took the picture');

    handle.reset();
    const { serializeToString } = XMLSerializer.prototype;
    XMLSerializer.prototype.serializeToString = () => {
      throw new Error('No picture');
    };
    await start();
    await handle.finished.catch(() => {});
    XMLSerializer.prototype.serializeToString = serializeToString;
    await playAfter('after one that failed');

    handle.reset();
    ({ handle } = await window.play(target, [target], { effect: 'melt', clearRubbleAfter: 0 }));
    await handle.finished;
    handle.reset();
    await playAfter('after a whole effect');
    return all;
  });
  expect(Object.keys(seen)).toHaveLength(7);
  for (const [name, one] of Object.entries(seen)) expect.soft(one, name).toEqual([1]);
});

test('an effect after a fade with reduced motion is as visible as the first one', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  for (const html of [card(SLOW), svg('transition: all 1s 1000s')]) {
    await show(page, { html });
    const seen = await page.evaluate(async () => {
      const target = document.querySelector<HTMLElement>('#target')!;
      const halfway = window.DOMolition.shatter(target);
      await window.hold(target);
      halfway.reset();
      const second = await window.play(target);
      second.handle.reset();
      const whole = window.DOMolition.shatter(target);
      await whole.finished;
      whole.reset();
      return [...second.seen, ...(await window.play(target)).seen];
    });
    expect.soft(seen, html).toEqual([1, 1]);
  }
});

test('an opacity that the page sets after reset() is in the picture', async ({ page }) => {
  for (const how of ['inline', 'with a class']) {
    for (const before of [0, 3]) {
      for (const after of [0, 3]) {
        await show(page, { css: '.half { opacity: 0.5 }', html: card(SLOW) });
        const seen = await page.evaluate(async ({ how, before, after }) => {
          const target = document.querySelector<HTMLElement>('#target')!;
          (await window.play(target)).handle.reset();
          await window.wait(before);
          if (how === 'inline') target.style.opacity = '0.5';
          else target.classList.add('half');
          await window.wait(after);
          return (await window.play(target)).seen;
        }, { how, before, after });
        expect.soft(seen, `${how}, ${before} frames after reset(), ${after} frames before the effect`).toEqual([0.5]);
      }
    }
  }
});

test('what is still coming back in a bigger element is all there when that breaks', async ({ page }) => {
  await show(page, {
    css: 'dialog { border: 0; outline: 0; padding: 0 }',
    html: `<div id="list">${card(SLOW, 'one')}${svg('transition: all 1s 1000s', 'two')}<canvas id="three" style="background: teal; ${SLOW}"></canvas>
      <dialog id="four" style="width: 100px; height: 60px; background: orange; ${SLOW}"></dialog></div>`,
  });
  const seen = await page.evaluate(async () => {
    const dialog = document.querySelector('dialog')!;
    dialog.showModal();
    const parts = ['one', 'two', 'three', 'four'].map((id) => document.getElementById(id)!);
    const handles = [];
    for (const part of parts) handles.push((await window.play(part)).handle);
    handles.forEach((handle) => handle.reset());
    // Not in the middle, where one shape ends and the next one starts.
    parts[1] = parts[1].querySelector('rect') as Element as HTMLElement;
    const list = document.querySelector('#list')!;
    const { handle, seen } = await window.play(list, parts);
    handle.reset();
    await window.wait(3);
    return [seen, (await window.play(list, parts)).seen];
  });
  expect(seen).toEqual([[1, 1, 1, 1], [1, 1, 1, 1]]);
});

test('two copies of the library know what the other one has put back', async ({ page }) => {
  await show(page, { html: card(SLOW) });
  await page.evaluate(() => Object.assign(window, { other: window.DOMolition }));
  await page.addScriptTag({ url: '/domolition.global.js' });
  const [isOther, seen] = await page.evaluate(async () => {
    const { other } = window as unknown as { other: typeof window.DOMolition };
    const target = document.querySelector<HTMLElement>('#target')!;
    const first = other.shatter(target, { reducedMotion: 'ignore' });
    while (target.style.opacity !== '0') await window.wait(1);
    await window.wait(2);
    first.reset();
    return [other !== window.DOMolition, (await window.play(target)).seen];
  });
  expect([isOther, seen]).toEqual([true, [1]]);
});

test('after reset() the element still fades back in, and its styles are its own again', async ({ page }) => {
  for (const style of [SLOW, `opacity: 0.5; ${SLOW}`, 'transition: all 1000s']) {
    await show(page, { html: card(style) });
    const { before, after, shown, fades } = await page.evaluate(async () => {
      const target = document.querySelector<HTMLElement>('#target')!;
      const styles = () => [target.style.opacity, target.style.transition, target.style.pointerEvents, getComputedStyle(target).transition];
      const before = styles();
      for (const frames of [0, 2]) {
        (await window.play(target)).handle.reset();
        await window.wait(frames);
      }
      await window.wait(1);
      return { before, after: styles(), shown: Number(getComputedStyle(target).opacity), fades: target.getAnimations().length };
    });
    expect.soft(after, style).toEqual(before);
    expect.soft(shown, style).toBeLessThan(0.1);
    expect.soft(fades, style).toBe(1);
  }
});

// Whatever ended the way back, from then on a fade is the page's own.
const ends: Record<string, (target: HTMLElement) => unknown> = {
  'it was over': (target) => target.getAnimations()[0].finish(),
  'the page stopped it': (target) => target.getAnimations()[0].cancel(),
  'the page paused it, and removed the element': (target) => {
    target.getAnimations()[0].pause();
    target.remove();
  },
  'the element was removed': (target) => target.remove(),
  'the element was moved': (target) => document.body.append(target),
  'the element got display: none': (target) => (target.style.display = 'none'),
  'something around it got display: none': (target) => (target.parentElement!.style.display = 'none'),
  'a second effect was reset before it was over, and then that was over': async (target) => {
    (await window.play(target)).handle.reset();
    await window.wait(2);
    target.getAnimations()[0].finish();
  },
};

test('a fade of the page itself is in the picture the way it is on screen', async ({ page }) => {
  /** How visible the element is in a picture, when the page fades it in and is at 40%. */
  const fadeIn = (target: ElementHandle<HTMLElement>) => target.evaluate(async (target) => {
    // Back on the page, if it isn't anymore.
    document.body.replaceChildren(target);
    target.style.cssText = 'width: 200px; height: 100px; background: teal; opacity: 0';
    await window.wait(2);
    target.style.transition = 'opacity 1000s linear';
    target.style.opacity = '1';
    await window.hold(target);
    // One that is called off before it hides anything changes nothing.
    const early = window.DOMolition.shatter(target, { reducedMotion: 'ignore' });
    await new Promise((done) => setTimeout(done));
    early.reset();
    return (await window.play(target)).seen;
  });

  for (const [name, end] of Object.entries({ 'nothing was broken before': null, ...ends })) {
    await show(page, { html: `<div>${card(SLOW)}</div>` });
    const target = (await page.locator('#target').elementHandle()) as ElementHandle<HTMLElement>;
    if (end) {
      await target.evaluate(async (target) => {
        (await window.play(target)).handle.reset();
        await window.wait(2);
      });
      await target.evaluate(end);
      await target.evaluate(() => window.wait(3));
    }
    expect.soft(await fadeIn(target), name).toEqual([0.4]);
  }

  // An animation isn't what brings it back, also right after reset().
  await show(page, { css: '@keyframes fade { from { opacity: 0 } to { opacity: 1 } } #target { animation: fade 1000s linear }', html: card(SLOW) });
  const seen = await page.evaluate(async () => {
    const target = document.querySelector('#target')!;
    await window.hold(target);
    const { handle, seen } = await window.play(target);
    handle.reset();
    return [...seen, ...(await window.play(target)).seen];
  });
  expect(seen).toEqual([0.4, 0.4]);
});
