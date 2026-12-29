import path from 'node:path';
import type { Page } from '@playwright/test';
import { build } from 'esbuild'; // comes with tsup
import { differentPixels, expect, freezeWithoutCracks, test } from './helpers';
import type { AppOptions } from './react-page';

// Bundled from the source, as the script build in dist/ doesn't have the React wrapper.
let script: string;
test.beforeAll(async () => {
  const { outputFiles } = await build({ entryPoints: [path.join(__dirname, 'react-page.tsx')], bundle: true, write: false });
  script = outputFiles[0].text;
});

test.beforeEach(async ({ page, site }) => {
  await page.goto(site);
  await page.addScriptTag({ content: script });
});

const renderApp = async (page: Page, options: AppOptions) => {
  await page.evaluate((options) => window.renderApp(options), options);
  await expect(page.locator('#target')).toHaveCount(1);
};
const trigger = (page: Page) => page.evaluate(() => window.app.triggerShatter());
const calls = (page: Page) => page.evaluate(() => window.calls);
const canvasesEver = (page: Page) => page.evaluate(() => window.canvases);
const canvas = (page: Page) => page.locator('canvas[data-domolition]');

/** Whether the pieces are still moving. Some effects start so gently that the first frames look the same. */
const isPlaying = (page: Page) =>
  canvas(page).evaluate(async (canvas) => {
    const before = (canvas as HTMLCanvasElement).toDataURL();
    for (let i = 0; i < 60 && canvas.isConnected; i++) {
      await new Promise(requestAnimationFrame);
      if (canvas.isConnected && (canvas as HTMLCanvasElement).toDataURL() !== before) return true;
    }
    return false;
  });

for (const strict of [false, true]) {
  test.describe(strict ? 'in Strict Mode' : 'without Strict Mode', () => {
    test('an item that is removed in onGone still gets its whole effect', async ({ page }) => {
      await renderApp(page, { strict, removeOn: 'onGone', clearRubbleAfter: 50 });
      await trigger(page);
      await expect(page.locator('#target')).toHaveCount(0);
      expect(await isPlaying(page)).toBe(true);

      await expect(canvas(page)).toHaveCount(0, { timeout: 20_000 });
      // It was unmounted by the time the effect finished, so no onShatterComplete.
      expect(await calls(page)).toEqual(['onGone']);
      expect(await canvasesEver(page)).toBe(1);
    });

    test('a trigger as soon as the wrapper is on the page plays one effect', async ({ page }) => {
      await renderApp(page, { strict, triggerAtOnce: true, clearRubbleAfter: 50 });
      await expect.poll(() => calls(page)).toEqual(['onGone']);
      expect(await canvasesEver(page)).toBe(1);
    });

    test('isShattered from the start plays one effect and calls each callback once', async ({ page }) => {
      await renderApp(page, { strict, isShattered: true, effect: 'slice', clearRubbleAfter: 50 });
      await expect(canvas(page)).toHaveCount(1);
      await expect(canvas(page)).toHaveCount(0, { timeout: 20_000 });
      expect(await calls(page)).toEqual(['onGone', 'onShatterComplete']);
      expect(await canvasesEver(page)).toBe(1);
    });

    for (const [name, options] of Object.entries({
      'with reduced motion': {},
      'with no size': { style: { display: 'none' } },
    } satisfies Record<string, AppOptions>)) {
      for (const clearRubbleAfter of [undefined, 50]) {
        test(`isShattered from the start ${name} calls each callback once (clearRubbleAfter: ${clearRubbleAfter})`, async ({ page }) => {
          if (name === 'with reduced motion') await page.emulateMedia({ reducedMotion: 'reduce' });
          await renderApp(page, { strict, isShattered: true, clearRubbleAfter, ...options });
          await expect.poll(() => calls(page)).toContain('onShatterComplete');
          // Longer than the fade, so a second round would be over too.
          await page.waitForTimeout(400);
          expect(await calls(page)).toEqual(['onGone', 'onShatterComplete']);
          expect(await canvasesEver(page)).toBe(0);
          await expect(page.locator('#target')).toBeAttached();
          expect(await page.locator('#target').evaluate((node) => node.parentElement!.style.opacity)).toBe('0');
        });
      }
    }
  });
}

test('without clearRubbleAfter, unmounting removes the canvas at once', async ({ page }) => {
  await renderApp(page, {});
  await trigger(page);
  await expect(canvas(page)).toHaveCount(1);
  await page.evaluate(() => window.app.remove());
  // The rubble would stay for good if it wasn't removed.
  await expect(canvas(page)).toHaveCount(0);
  expect(await calls(page)).toEqual([]);
});

test('unmounting before onGone lets the effect finish without calling anything', async ({ page }) => {
  await renderApp(page, { effect: 'collapse', clearRubbleAfter: 50 });
  // In one go, so the item can't be gone before it is unmounted.
  await page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        new MutationObserver((_, observer) => {
          if (!window.canvases) return;
          observer.disconnect();
          window.app.remove();
          resolve();
        }).observe(document.body, { childList: true });
        window.app.triggerShatter();
      })
  );
  await expect(page.locator('#target')).toHaveCount(0);
  expect(await isPlaying(page)).toBe(true);
  await expect(canvas(page)).toHaveCount(0, { timeout: 20_000 });
  expect(await calls(page)).toEqual([]);
});

test('unmounting before the picture is taken calls the effect off', async ({ page }) => {
  await renderApp(page, { clearRubbleAfter: 50 });
  await page.evaluate(async () => {
    // The picture is an image that has to be decoded, so this holds it up.
    const { decode } = HTMLImageElement.prototype;
    let goOn!: () => void;
    const held = new Promise<void>((resolve) => (goOn = resolve));
    const started = new Promise<void>((resolve) => {
      HTMLImageElement.prototype.decode = async function () {
        resolve();
        await held;
        return decode.call(this);
      };
    });
    window.app.triggerShatter();
    await started;
    window.app.remove();
    while (document.querySelector('#target')) await new Promise(requestAnimationFrame);
    // React cleans up a little after it removes the element.
    await new Promise((done) => setTimeout(done, 100));
    goOn();
  });
  await page.waitForTimeout(500);
  expect(await canvasesEver(page)).toBe(0);
  expect(await calls(page)).toEqual([]);
});

test("an image that is still loading doesn't hold up the effect", async ({ page }) => {
  // Never answered.
  await page.route('**/never.svg', () => {});
  await renderApp(page, { effect: 'collapse', clearRubbleAfter: 50 });
  await page.locator('#target').evaluate((element) => {
    // Without the time limit for reading, which is counted in steps of 100 ms.
    const next = window.setTimeout;
    window.setTimeout = ((run: () => void, time: number) => (time === 100 ? 0 : next(run, time))) as typeof next;
    element.innerHTML = '<img src="/never.svg" width="40" height="40">';
  });
  await trigger(page);
  await expect(canvas(page)).toHaveCount(1);
});

test("a canvas that can't be read doesn't stop the effect", async ({ page, otherSite }) => {
  await renderApp(page, { effect: 'collapse', clearRubbleAfter: 50 });
  await page.locator('#target').evaluate(async (element, src) => {
    element.innerHTML = '<canvas></canvas><video></video>';
    const image = new Image();
    image.src = src;
    await new Promise((resolve) => (image.onload = resolve));
    element.querySelector('canvas')!.getContext('2d')!.drawImage(image, 0, 0);
  }, `${otherSite}/image.svg`);
  await trigger(page);
  await expect(canvas(page)).toHaveCount(1);
  expect(await calls(page)).not.toContain('onError');
});

test('fixed, sticky and absolute parts are where they are on screen, also the second time', async ({ page }) => {
  await renderApp(page, { effect: 'glass' });
  await page.locator('#target').evaluate((element) => {
    const part = (style: string) => `<div style="width: 50px; height: 20px; background: orange; ${style}"></div>`;
    element.style.height = '2000px';
    element.innerHTML = part('position: sticky; top: 10px') + part('position: fixed; top: 80px; left: 40px') + part('position: absolute; top: 500px; left: 90px');
    window.scrollTo(0, 400);
  });
  await freezeWithoutCracks(page);
  const before = await page.screenshot();
  for (let time = 1; time <= 2; time++) {
    await trigger(page);
    await expect(canvas(page)).toHaveCount(1);
    expect(await differentPixels(page, before, await page.screenshot())).toBe(0);
    await page.evaluate(() => window.app.reset());
    // The wrapper fades back in.
    await expect(page.locator('div', { has: page.locator('> #target') })).toHaveCSS('opacity', '1');
  }
});

test('an open dialog breaks with the wrapper, also when there is nothing else in it', async ({ page }) => {
  await renderApp(page, { effect: 'glass' });
  await page.locator('#target').evaluate((element) => {
    element.style.height = '0';
    element.innerHTML = '<dialog style="border: 0; outline: 0; width: 200px; height: 100px; background: orange"></dialog>';
    element.querySelector('dialog')!.showModal();
  });
  await freezeWithoutCracks(page);
  const before = await page.screenshot();
  await trigger(page);
  await expect(canvas(page)).toHaveCount(1);
  await expect(page.locator('dialog')).toHaveCSS('opacity', '0');
  expect(await differentPixels(page, before, await page.screenshot())).toBe(0);
  await page.evaluate(() => window.app.reset());
  await expect(page.locator('dialog')).toHaveCSS('opacity', '1');
  expect(await page.locator('dialog').evaluate((dialog) => dialog.matches(':modal'))).toBe(true);
});

for (const strict of [false, true]) {
  test(`a trigger right after a reset gives pieces that are as visible as the first ones (Strict Mode: ${strict})`, async ({ page }) => {
    // Its first frame stays, so it doesn't matter when we look.
    await freezeWithoutCracks(page);
    // The first is the wrapper's own transition, which is short. With the others it can't be seen yet by then.
    for (const style of [undefined, { transition: 'opacity 1000s' }, { opacity: 0.5, transition: 'all 1s 1000s' }]) {
      const render = (options: AppOptions = {}) => page.evaluate((options) => window.renderApp(options), { strict, effect: 'glass', style, ...options } satisfies AppOptions);
      const wait = (frames: number) => page.evaluate(async (frames) => {
        while (frames--) await new Promise(requestAnimationFrame);
      }, frames);
      const expectVisible = async (name: string, look: number) => {
        await expect(canvas(page)).toHaveCount(1);
        const alpha = await canvas(page).evaluate((canvas: HTMLCanvasElement) => {
          const scale = canvas.width / window.innerWidth;
          return canvas.getContext('2d')!.getImageData(100 * scale, 60 * scale, 1, 1).data[3] / 255;
        });
        expect.soft(alpha, `${name}, ${JSON.stringify(style)}`).toBeCloseTo(look);
      };
      const look = style?.opacity ?? 1;

      await render();
      await expect(page.locator('#target')).toHaveCount(1);
      await wait(2);
      await page.evaluate(() => document.getAnimations().forEach((animation) => animation.finish()));
      await trigger(page);
      await expectVisible('the first', look);

      await page.evaluate(() => {
        window.app.reset();
        window.app.triggerShatter();
      });
      await expectVisible('in the same tick', look);

      for (const frames of [1, 3]) {
        await page.evaluate(() => window.app.reset());
        await wait(frames);
        await trigger(page);
        await expectVisible(`${frames} frames later`, look);
      }

      await page.evaluate(() => window.app.reset());
      for (const time of ['first', 'second']) {
        await render({ isShattered: true });
        await expectVisible(`with isShattered, the ${time} time`, look);
        await render({ isShattered: false });
        await expect(canvas(page)).toHaveCount(0);
      }

      // Another opacity while it is broken, which it gets when it is back.
      await trigger(page);
      await expect(canvas(page)).toHaveCount(1);
      await render({ style: { ...style, opacity: 0.7 } });
      await page.evaluate(() => window.app.reset());
      await trigger(page);
      await expectVisible('with another opacity', 0.7);

      await page.evaluate(() => window.app.reset());
    }
  });
}

test('onGone is not called after a reset, and is again after the next trigger', async ({ page }) => {
  await renderApp(page, { effect: 'collapse', clearRubbleAfter: 50 });
  await trigger(page);
  await expect(canvas(page)).toHaveCount(1);
  await page.evaluate(() => window.app.reset());
  await expect(canvas(page)).toHaveCount(0);
  await expect(page.locator('#target')).toBeVisible();
  expect(await calls(page)).toEqual([]);

  await trigger(page);
  await expect.poll(() => calls(page), { timeout: 20_000 }).toEqual(['onGone', 'onShatterComplete']);
});

test('onGone is read from the latest props', async ({ page }) => {
  await renderApp(page, { effect: 'collapse', tag: ' old' });
  await trigger(page);
  await renderApp(page, { effect: 'collapse', tag: ' new' });
  await expect.poll(() => calls(page), { timeout: 20_000 }).toEqual(['onGone new', 'onShatterComplete new']);
});

test('a failed capture calls onError and not onGone', async ({ page }) => {
  await renderApp(page, { clearRubbleAfter: 50 });
  const errors: Error[] = [];
  page.on('pageerror', (error) => errors.push(error));
  await page.evaluate(() => (HTMLCanvasElement.prototype.getContext = () => null));
  await trigger(page);
  await expect.poll(() => calls(page)).toEqual(['onError']);
  await expect(page.locator('#target')).toBeVisible();
  expect(errors).toEqual([]);
});

test('a wrapper with a maximum size of its own is whole in the picture', async ({ page }) => {
  await renderApp(page, { style: { width: 300, maxWidth: '90%', background: 'orange' } });
  await freezeWithoutCracks(page);
  const before = await page.screenshot();
  await trigger(page);
  await expect(canvas(page)).toHaveCount(1);
  expect(await differentPixels(page, before, await page.screenshot())).toBe(0);
});

test("a wrapper that is animated or important goes too, also when it gets another opacity while it is broken", async ({ page }) => {
  await page.addStyleTag({ content: '@keyframes in { from { opacity: 0.6 } } canvas[data-domolition] { opacity: 0 !important } .important { opacity: 1 !important }' });
  const wrapper = page.locator('div', { has: page.locator('> #target') });
  for (const options of [{ style: { animation: 'in 1ms both' } }, { style: { animation: 'in 1s infinite' } }, { className: 'important' }] satisfies AppOptions[]) {
    const name = JSON.stringify(options);
    await renderApp(page, options);
    const before = await wrapper.getAttribute('style');
    await trigger(page);
    await expect(canvas(page)).toHaveCount(1);
    const nothing = await page.screenshot({ clip: { x: 400, y: 0, width: 200, height: 120 } });
    const seen = async () => differentPixels(page, nothing, await page.screenshot({ clip: { x: 0, y: 0, width: 200, height: 120 } }));
    expect.soft(await seen(), `${name}, during the effect`).toBe(0);
    await renderApp(page, { ...options, style: { ...options.style, opacity: 0.7, color: 'red' } });
    await expect(wrapper).toHaveCSS('color', 'rgb(255, 0, 0)');
    expect.soft(await seen(), `${name}, with other styles`).toBe(0);
    await page.evaluate(() => window.app.reset());
    await expect.soft(wrapper, `${name}, after reset()`).toHaveAttribute('style', /opacity: 0\.7;/);
    await renderApp(page, options);
    await expect.soft(wrapper, `${name}, with its first styles again`).toHaveAttribute('style', before!);
  }
});
