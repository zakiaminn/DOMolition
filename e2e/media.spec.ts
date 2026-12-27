import type { Page } from '@playwright/test';
import { css, expect, freezeWithoutCracks, IMAGE_COLOR, shatter, test, type Color, type Run } from './helpers';

// What is in the test video, in both seconds.
const DARK: Color = [64, 64, 64];
const LIGHT: Color = [224, 224, 224];
const LATER_LEFT: Color = [160, 160, 160];
const LATER_RIGHT: Color = [32, 32, 32];
const RED: Color = [200, 0, 0];

const BACKGROUND: Color = [255, 215, 0];
const BORDER: Color = [0, 0, 200];
const AROUND: Color = [180, 240, 240];
const look = `box-sizing: content-box; width: 80px; height: 40px; border: 6px solid ${css(BORDER)}; border-radius: 16px; background: ${css(BACKGROUND)}`;

interface Case {
  html: string;
  /** Runs in the page before the effect, with the video or canvas. */
  prepare?: (media: any, otherSite: string) => unknown;
  /** The colours on the left and right of the middle. */
  shows: [left: Color, right: Color];
  /** Where to look for those, as parts of the width and height. */
  at?: Array<[x: number, y: number]>;
}
type Cases = Record<string, Case>;

const video = (attributes = '', style = '') => `<video muted playsinline preload="auto" ${attributes} style="${look}; ${style}"></video>`;
const canvas = (attributes = '', style = '') => `<canvas width="80" height="40" ${attributes} style="${look}; ${style}"></canvas>`;

const BLANK: Case['shows'] = [BACKGROUND, BACKGROUND];
const START: Case['shows'] = [DARK, LIGHT];
const LATER: Case['shows'] = [LATER_LEFT, LATER_RIGHT];
const POSTER: Case['shows'] = [IMAGE_COLOR, IMAGE_COLOR];
const PAINTED: Case['shows'] = [RED, BACKGROUND];

/** For `prepare`. Functions go to the page as text, so these can't use anything from here. */
const loaded = (video: HTMLVideoElement) =>
  new Promise<void>((resolve) => {
    const check = () => (video.readyState >= 2 ? resolve() : setTimeout(check, 20));
    check();
  });
const failed = (video: HTMLVideoElement) =>
  new Promise<void>((resolve) => {
    const check = () => (video.error || video.networkState === 3 ? resolve() : setTimeout(check, 20));
    check();
  });
const moved = async (video: HTMLVideoElement) => {
  while (video.readyState < 2) await new Promise((resolve) => setTimeout(resolve, 20));
  const done = new Promise((resolve) => video.addEventListener('seeked', resolve, { once: true }));
  video.currentTime = 1.5;
  await done;
  while (video.readyState < 2) await new Promise((resolve) => setTimeout(resolve, 20));
};
const paint = (canvas: HTMLCanvasElement) => {
  const context = canvas.getContext('2d')!;
  context.fillStyle = 'rgb(200, 0, 0)';
  context.fillRect(0, 0, 40, 40);
};
const paintFromOtherSite = async (canvas: HTMLCanvasElement, otherSite: string) => {
  const image = new Image();
  image.src = `${otherSite}/image.svg`;
  await new Promise((resolve) => (image.onload = resolve));
  canvas.getContext('2d')!.drawImage(image, 0, 0, 80, 40);
};

/** Puts all of these in one element, each in its own box, and gets them ready. */
const add = async (page: Page, render: (html: string) => Promise<unknown>, cases: Cases, otherSite: string) => {
  const box = (html: string) => `<div class="case" style="padding: 8px; line-height: 0">${html}</div>`;
  const items = Object.values(cases);
  await render(`<div id="target" style="display: flex; flex-wrap: wrap; width: 1100px; background: ${css(AROUND)}">
    ${items.map(({ html }) => box(html)).join('')}</div>`);
  const elements = await page.locator('.case > *').elementHandles();
  await Promise.all(items.map(({ prepare }, index) => prepare && elements[index].evaluate(prepare, otherSite)));
};

const near = (a: Color, b: Color) => a.every((value, channel) => Math.abs(value - b[channel]) <= 16);

/**
 * What is wrong with each case in the first frame: not the right thing in it, or not exactly in its place. That is
 * checked on both sides of the middle of every edge, and in a corner. Colours can differ a little between browsers.
 */
const mistakes = async (page: Page, run: Run, cases: Cases) => {
  const found: string[] = [];
  const boxes = await page.locator('.case > *').evaluateAll((all) => all.map((one) => one.getBoundingClientRect().toJSON()));
  for (const [index, [name, { shows, at = [[0.4, 0.5], [0.6, 0.5]] }]] of Object.entries(cases).entries()) {
    const { left, top, right, bottom, width, height } = boxes[index];
    const middle = { x: left + width / 2, y: top + height / 2 };
    const inside = at.map(([x, y]): [number, number] => [left + 6 + x * (width - 12), top + 6 + y * (height - 12)]);
    const edges = (by: number): Array<[number, number]> => [[left + by, middle.y], [right - by, middle.y], [middle.x, top + by], [middle.x, bottom - by]];
    const expected: Array<[string, Color, [number, number]]> = [
      ...inside.map((place, side): [string, Color, [number, number]] => [['left', 'right'][side], shows[side], place]),
      ...edges(3).map((place): [string, Color, [number, number]] => ['border', BORDER, place]),
      ...[...edges(-2), [left + 1, top + 1] as [number, number]].map((place): [string, Color, [number, number]] => ['around', AROUND, place]),
    ];
    const colors = await run.colorsAt(expected.map(([, , place]) => place));
    expected.forEach(([what, color], i) => {
      if (!near(colors[i], color)) found.push(`${name}: ${what} is ${css(colors[i])}, not ${css(color)}`);
    });
  }
  return found;
};

const unreadable = (otherSite: string): Cases => ({
  'a video from another site': { html: video(`src="${otherSite}/video.webm"`), prepare: loaded, shows: BLANK },
  'one that has no frame yet': { html: video(`src="${otherSite}/video.webm" preload="none"`), shows: BLANK },
  'one that moved on from its poster': { html: video(`src="${otherSite}/video.webm" poster="/image.svg"`), prepare: moved, shows: BLANK },
  'one with a size that depends on what is in it': {
    html: video(`src="${otherSite}/video.webm"`, 'max-width: max-content; max-height: max-content'), prepare: loaded, shows: BLANK,
  },
  'crossorigin, but no CORS headers': { html: video(`src="${otherSite}/video.webm" crossorigin`), prepare: failed, shows: BLANK },
  'a video without a source': { html: video(), shows: BLANK },
  'a source that fails': { html: video('src="/none.webm"'), prepare: failed, shows: BLANK },
  'a poster that fails': { html: video('poster="/none.png"'), shows: BLANK },
  'a poster from another site': { html: video(`poster="${otherSite}/image.svg"`), shows: BLANK },
  'a canvas with an image from another site': { html: canvas(), prepare: paintFromOtherSite, shows: BLANK },
  'a bitmap from another site': {
    html: canvas(),
    prepare: async (canvas, otherSite) => {
      const image = new Image();
      image.src = `${otherSite}/image.svg`;
      await new Promise((resolve) => (image.onload = resolve));
      canvas.getContext('bitmaprenderer').transferFromImageBitmap(await createImageBitmap(image));
    },
    shows: BLANK,
  },
  'a canvas without pixels': { html: canvas('width="0"').replace('width="80"', ''), shows: BLANK },
  'an empty bitmap canvas': { html: canvas(), prepare: (canvas) => void canvas.getContext('bitmaprenderer'), shows: BLANK },
  'an empty offscreen canvas': { html: canvas(), prepare: (canvas) => void canvas.transferControlToOffscreen?.(), shows: BLANK },
});

test("leaves a video or canvas that it can't read blank, in its own place and size", async ({ render, page, otherSite }) => {
  const cases = unreadable(otherSite);
  await add(page, render, cases, otherSite);
  // Not on screen, so they only have to do no harm. Nothing should wait for a poster there either.
  const read: string[] = [];
  page.on('request', (request) => void (request.resourceType() === 'fetch' && read.push(request.url())));
  await page.locator('#target').evaluate((target, otherSite) => {
    const hidden = ['display: none', 'width: 0; height: 0; position: absolute'];
    target.insertAdjacentHTML('beforeend', hidden.map((style) => `
      <video muted preload="auto" src="/video.webm" style="${style}"></video>
      <video muted preload="auto" src="${otherSite}/video.webm" poster="/image.svg?hidden" style="${style}"></video>
      <canvas style="${style}"></canvas>`).join(''));
  }, otherSite);
  await page.waitForFunction(() => [...document.querySelectorAll('video')].slice(-4).every(({ readyState }) => readyState >= 2));
  await freezeWithoutCracks(page);
  const run = await shatter(page.locator('#target'), { shardCount: 4 });
  expect(await mistakes(page, run, cases)).toEqual([]);
  expect(read.filter((address) => address.includes('hidden'))).toEqual([]);
});

const readable = (otherSite: string): Cases => ({
  'a video from the same site': { html: video('src="/video.webm"'), prepare: loaded, shows: START },
  'one that was moved to another time': { html: video('src="/video.webm"'), prepare: moved, shows: LATER },
  'one with a <source>': {
    html: video().replace('></video>', '><source src="/none.xyz" type="video/xyz"><source src="/video.webm"></video>'), prepare: loaded, shows: START,
  },
  'one with controls, which are left out': { html: video('src="/video.webm" controls'), prepare: loaded, shows: START },
  'crossorigin, with CORS headers': { html: video(`src="${otherSite}/video.webm?cors" crossorigin`), prepare: loaded, shows: START },
  'a stream, such as a camera': {
    html: video(),
    prepare: async (video) => {
      const canvas = document.createElement('canvas');
      canvas.width = 80;
      canvas.height = 40;
      const context = canvas.getContext('2d')!;
      const draw = () => {
        context.fillStyle = 'rgb(64, 64, 64)';
        context.fillRect(0, 0, 40, 40);
        context.fillStyle = 'rgb(224, 224, 224)';
        context.fillRect(40, 0, 40, 40);
      };
      draw();
      setInterval(draw, 40);
      video.srcObject = canvas.captureStream();
      await video.play();
      // The first frame can still be empty.
      while (video.currentTime < 0.2) await new Promise((resolve) => setTimeout(resolve, 20));
    },
    shows: START,
  },
  // Wider than its box or not as wide: as the page fits it in there.
  'a video in a square': {
    html: video('src="/video.webm"', 'width: 40px'), prepare: loaded, shows: [BACKGROUND, DARK], at: [[0.3, 0.1], [0.3, 0.5]],
  },
  'object-fit: cover': {
    html: video('src="/video.webm"', 'width: 40px; object-fit: cover; object-position: left'), prepare: loaded, shows: [DARK, DARK], at: [[0.1, 0.3], [0.9, 0.7]],
  },
  'object-fit: none': {
    html: video('src="/video.webm"', 'width: 120px; object-fit: none'), prepare: loaded, shows: [BACKGROUND, DARK], at: [[0.1, 0.5], [0.25, 0.5]],
  },
  padding: {
    html: video('src="/video.webm"', 'padding: 0 20px'), prepare: loaded, shows: [BACKGROUND, DARK], at: [[0.1, 0.5], [0.25, 0.5]],
  },
  'a canvas': { html: canvas(), prepare: paint, shows: PAINTED },
  'a bitmap canvas': {
    html: canvas(),
    prepare: async (canvas) => {
      const source = document.createElement('canvas');
      source.width = 80;
      source.height = 40;
      const context = source.getContext('2d')!;
      context.fillStyle = 'rgb(200, 0, 0)';
      context.fillRect(0, 0, 40, 40);
      canvas.getContext('bitmaprenderer').transferFromImageBitmap(await createImageBitmap(source));
    },
    shows: PAINTED,
  },
  'a WebGL canvas that keeps what is on it': {
    html: canvas(),
    prepare: (canvas) => {
      const gl = canvas.getContext('webgl', { preserveDrawingBuffer: true });
      // Not every computer has it.
      if (!gl) return canvas.setAttribute('style', `${canvas.getAttribute('style')}; background: rgb(200, 0, 0)`);
      gl.clearColor(200 / 255, 0, 0, 1);
      gl.clear(gl.COLOR_BUFFER_BIT);
    },
    shows: [RED, RED],
  },
});

const withPoster = (otherSite: string): Cases => ({
  'no source': { html: video('poster="/image.svg"'), shows: POSTER },
  'a source that fails': { html: video('src="/none.webm" poster="/image.svg"'), prepare: failed, shows: POSTER },
  'from another site, not started': { html: video(`src="${otherSite}/video.webm" poster="/image.svg"`), prepare: loaded, shows: POSTER },
  'from another site, no frame yet': { html: video(`src="${otherSite}/video.webm" preload="none" poster="/image.svg"`), shows: POSTER },
  'not started': { html: video('src="/video.webm" poster="/image.svg"'), prepare: loaded, shows: POSTER },
  'moved to another time': { html: video('src="/video.webm" poster="/image.svg"'), prepare: moved, shows: LATER },
  'played and back at the start': {
    html: video('src="/video.webm" poster="/image.svg"'),
    prepare: async (video) => {
      await video.play();
      while (!video.currentTime) await new Promise((resolve) => setTimeout(resolve, 20));
      video.pause();
      const done = new Promise((resolve) => video.addEventListener('seeked', resolve, { once: true }));
      video.currentTime = 0;
      await done;
      while (video.readyState < 2) await new Promise((resolve) => setTimeout(resolve, 20));
    },
    shows: START,
  },
  // Its frame is the next best thing. The second one has the same poster, but no frame.
  "a poster that can't be read": { html: video(`src="/video.webm" poster="${otherSite}/image.svg"`), prepare: loaded, shows: START },
  'the same one without a frame': { html: video(`poster="${otherSite}/image.svg"`), shows: BLANK },
});

for (const [name, all] of Object.entries({
  'draws the videos and canvases that it can read as on screen': readable,
  'draws the poster of a video while that is on screen': withPoster,
})) {
  test(name, async ({ render, page, otherSite }) => {
    const cases = all(otherSite);
    await add(page, render, cases, otherSite);
    await freezeWithoutCracks(page);
    const run = await shatter(page.locator('#target'), { shardCount: 4 });
    expect(await mistakes(page, run, cases)).toEqual([]);
  });
}

test('the element itself can be a video or a canvas', async ({ render, page, otherSite }) => {
  await freezeWithoutCracks(page);
  const all = { ...unreadable(otherSite), ...readable(otherSite), ...withPoster(otherSite) };
  for (const name of ['a video from another site', 'a canvas with an image from another site', 'a video in a square', 'a canvas', 'from another site, not started']) {
    const cases = { [name]: all[name] };
    await add(page, render, cases, otherSite);
    const run = await shatter(page.locator('.case > *'), { shardCount: 4 });
    const wrong = await mistakes(page, run, cases);
    // Nothing around it is in the picture, which counts as black.
    expect(wrong.filter((mistake) => !mistake.includes('around is rgb(0, 0, 0)'))).toEqual([]);
    expect(wrong).toHaveLength(5);
    await run.reset();
    await page.locator('#target').evaluate((element) => element.remove());
  }
});

test('finds videos and canvases in a shadow root, a slot and an iframe', async ({ render, page, otherSite }) => {
  await freezeWithoutCracks(page);
  const target = await render(`<div id="target" style="width: 300px; background: ${css(AROUND)}">
    <div id="shadow"></div>
    <div id="slot">${canvas('id="slotted"')}</div>
    <iframe style="display: block; position: relative; border: 0; width: 300px; height: 60px"></iframe></div>`);
  await target.evaluate(async (_, [video, canvas]) => {
    const shadow = document.querySelector('#shadow')!.attachShadow({ mode: 'open' });
    shadow.innerHTML = `<div style="display: flex">${video}${canvas}</div>`;
    document.querySelector('#slot')!.attachShadow({ mode: 'open' }).innerHTML = '<p style="margin: 0; padding-left: 30px; line-height: 0"><slot></slot></p>';
    const { body } = document.querySelector('iframe')!.contentDocument!;
    // The effect has everything in an iframe twice, one below the other. This puts both in one place.
    body.style.margin = '0';
    body.innerHTML = `<div style="position: absolute; left: 0; top: 0">${canvas}</div>`;
    for (const root of [shadow, document, body]) {
      const context = root.querySelector('canvas')!.getContext('2d')!;
      context.fillStyle = 'rgb(200, 0, 0)';
      context.fillRect(0, 0, 40, 40);
    }
    while (shadow.querySelector('video')!.readyState < 2) await new Promise((resolve) => setTimeout(resolve, 20));
  }, [video(`src="${otherSite}/video.webm"`), canvas()]);
  const run = await shatter(target, { shardCount: 4 });
  // Left and right of the middle of each. They are 92 pixels wide and 52 high.
  const at = (x: number, y: number): Array<[number, number]> => [[x + 36, y + 26], [x + 56, y + 26]];
  const colors = await run.colorsAt([...at(0, 0), ...at(92, 0), ...at(30, 52), ...at(0, 104)]);
  [BLANK, PAINTED, PAINTED, PAINTED].flat().forEach((color, index) => expect(near(colors[index], color), `${index}: ${css(colors[index])}`).toBe(true));
});

test('leaves the videos on the page alone, also in the next effect', async ({ render, page, otherSite }) => {
  const asked: string[] = [];
  const target = await render(`<div id="target">
    ${video(`src="${otherSite}/video.webm" loop`)}${video('poster="/image.svg"')}${video(`src="${otherSite}/video.webm?paused"`)}${canvas()}</div>`);
  await target.evaluate(async (target) => {
    const [video, camera, paused] = target.querySelectorAll('video');
    const source = document.createElement('canvas');
    const context = source.getContext('2d')!;
    setInterval(() => context.fillRect(0, 0, 40, 40), 40);
    camera.srcObject = source.captureStream();
    await Promise.all([video.play(), camera.play()]);
    while (!video.currentTime || paused.readyState < 4) await new Promise((resolve) => setTimeout(resolve, 20));
  });
  page.on('request', (request) => asked.push(request.url()));
  const result = await target.evaluate(async (target: HTMLElement) => {
    const videos = [...target.querySelectorAll('video')];
    const parts = [target, ...videos, target.querySelector('canvas')!, HTMLVideoElement.prototype, HTMLCanvasElement.prototype];
    const state = () => ({
      html: target.innerHTML,
      own: parts.map((part) => Object.getOwnPropertyNames(part).join()),
      stream: videos[1].srcObject,
      isPlaying: videos.map(({ paused }) => !paused),
    });
    const events: string[] = [];
    for (const name of ['pause', 'play', 'seeking', 'emptied', 'loadstart', 'ratechange', 'volumechange']) {
      for (const video of videos) video.addEventListener(name, () => events.push(name));
    }
    const before = state();
    const same: boolean[] = [];
    for (let i = 0; i < 2; i++) {
      const { gone, reset } = window.DOMolition.shatter(target, { effect: 'glass', shardCount: 4 });
      await gone;
      const during = state();
      reset();
      for (const now of [during, state()]) {
        same.push(now.stream === before.stream && JSON.stringify([now.html, now.own, now.isPlaying]) === JSON.stringify([before.html, before.own, before.isPlaying]));
      }
    }
    // Looping makes a video start again, in every browser in its own way.
    return { same, events: events.filter((name) => name !== 'seeking') };
  });
  expect(result).toEqual({ same: [true, true, true, true], events: [] });
  // One that loops can ask for its file again by itself.
  expect(asked.filter((address) => address.includes('paused'))).toEqual([]);
});

test.describe('on a screen with twice the pixels', () => {
  test.use({ deviceScaleFactor: 2 });
  test('reads as many pixels of a video as it has on screen, or as the video has', async ({ render, page }) => {
    const target = await render(`<div id="target">
      ${['20px; height: 10px', '30px; height: 40px', '400px; height: 200px', '20px; height: 10px; object-fit: none'].map(
        (style) => `<video muted preload="auto" src="/video.webm" style="width: ${style}"></video>`
      ).join('')}</div>`);
    await page.waitForFunction(() => [...document.querySelectorAll('video')].every(({ readyState }) => readyState >= 2));
    await page.evaluate(() => {
      const { toDataURL } = HTMLCanvasElement.prototype;
      const sizes: string[] = [];
      Object.assign(window, { sizes });
      HTMLCanvasElement.prototype.toDataURL = function () {
        sizes.push(`${this.width}x${this.height}`);
        return toDataURL.call(this);
      };
    });
    await (await shatter(target)).canvas();
    expect(await page.evaluate(() => (window as unknown as { sizes: string[] }).sizes)).toEqual(['40x20', '80x40', '80x40', '80x40']);
  });
});
