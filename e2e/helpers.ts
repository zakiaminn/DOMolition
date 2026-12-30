import { readFileSync } from 'node:fs';
import { createServer, type RequestListener } from 'node:http';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import { test as base, expect, type Locator, type Page } from '@playwright/test';
import type * as DOMolition from '../src/vanilla';

declare global {
  interface Window {
    DOMolition: typeof DOMolition;
  }
}

export type Color = [red: number, green: number, blue: number];
export type Box = { x: number; y: number; width: number; height: number };

export const css = (color: Color) => `rgb(${color.join(', ')})`;

// Two seconds of 80x40. The first is dark on the left and light on the right, the second the other way round.
const VIDEO = readFileSync(path.join(__dirname, 'video.webm'));
const BUNDLE = path.join(__dirname, '../dist/domolition.global.js');

// The page starts empty. Tests put their own element in it with `render`.
const PAGE = `<!doctype html>
<meta charset="utf-8">
<title>DOMolition tests</title>
<style>body { margin: 0; background: white }</style>
<body><script src="/domolition.global.js"></script></body>`;

const svg = (color: string) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="40" height="40"><rect width="40" height="40" fill="rgb(${color})"/></svg>`;
export const IMAGE_COLOR: Color = [0, 160, 0];

/** The address of the test image in another colour. Only the part after `?` differs. */
export const imageIn = (color: Color) => `/image.svg?color=${color}`;

// Serves the test page, the bundle, one image and one video. It sends no CORS headers without `?cors`,
// so the same image served from the second port can be shown but not read.
const serve: RequestListener = (request, response) => {
  const send = (type: string, body: string) => response.writeHead(200, { 'content-type': type }).end(body);
  const { pathname, searchParams } = new URL(request.url!, 'http://localhost');
  switch (pathname) {
    case '/':
      return send('text/html', PAGE);
    case '/domolition.global.js':
      return send('text/javascript', readFileSync(BUNDLE, 'utf8'));
    case '/image.svg':
      return send('image/svg+xml', svg(searchParams.get('color') ?? String(IMAGE_COLOR)));
    case '/video.webm': {
      // Safari only plays a video that it can ask for in parts.
      const [, start, end = ''] = request.headers.range?.match(/(\d+)-(\d*)/) ?? [];
      const part = VIDEO.subarray(Number(start ?? 0), end ? Number(end) + 1 : undefined);
      return response
        .writeHead(start ? 206 : 200, {
          'content-type': 'video/webm',
          'accept-ranges': 'bytes',
          'content-length': part.length,
          ...(start && { 'content-range': `bytes ${start}-${Number(start) + part.length - 1}/${VIDEO.length}` }),
          ...(searchParams.has('cors') && { 'access-control-allow-origin': '*' }),
        })
        .end(part);
    }
    default:
      return response.writeHead(404).end();
  }
};

// Any free port, so test runs in several checkouts can't get in each other's way.
const startServer = async () => {
  const server = createServer(serve);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  return { url: `http://127.0.0.1:${port}`, close: () => server.close() };
};

/** Calls `shatter()` on the element and returns what tests need to look at. */
export const shatter = async (element: Locator, config: Omit<DOMolition.ShatterConfig, 'onComplete'> = {}) => {
  const run = await element.evaluateHandle((node, config) => {
    // The canvas is added and first painted in one go, and observers run right
    // after that. So this always gets the first frame, however slow the machine is.
    const canvasAdded = new Promise<ImageData>((resolve) => {
      new MutationObserver((records, observer) => {
        for (const added of records.flatMap((record) => [...record.addedNodes])) {
          if (!(added instanceof HTMLCanvasElement) || !added.dataset.domolition) continue;
          observer.disconnect();
          resolve(added.getContext('2d')!.getImageData(0, 0, added.width, added.height));
        }
        // Not only in <body>: when that is the element, the canvas goes next to it.
      }).observe(document.documentElement, { childList: true, subtree: true });
    });

    const run = {
      completions: 0,
      handle: window.DOMolition.shatter(node as HTMLElement, { ...config, onComplete: () => void run.completions++ }),
      firstFrame: null as unknown as Promise<ImageData>,
    };
    // Rejects with the real reason if the capture fails, instead of waiting for a timeout.
    run.firstFrame = Promise.race([
      canvasAdded,
      run.handle.finished.then(() => Promise.reject(new Error('Finished without drawing anything'))),
    ]);
    run.firstFrame.catch(() => {});
    return run;
  }, config);

  return {
    /** Waits until the effect canvas is on the page. */
    canvas: () => run.evaluate(async ({ firstFrame }) => void (await firstFrame)),
    /** Waits until the element is visually gone. */
    gone: () => run.evaluate(({ handle }) => handle.gone),
    /** Waits until the effect is over. */
    finished: () => run.evaluate(({ handle }) => handle.finished),
    reset: () => run.evaluate(({ handle }) => handle.reset()),
    /** How many times `onComplete` was called. */
    completions: () => run.evaluate(({ completions }) => completions),
    /**
     * Where a colour was painted in the first frame, in page pixels, and how much
     * of that box it fills (0 to 1). Null when the colour isn't there.
     * Use it with `glass`: its first frame is the whole picture, with thin cracks on top.
     */
    painted: (color: Color) =>
      run.evaluate(async ({ firstFrame }, [red, green, blue]) => {
        const { data, width, height } = await firstFrame;
        const near = (a: number, b: number) => Math.abs(a - b) <= 8;
        let count = 0;
        let [left, top, right, bottom] = [Infinity, Infinity, -1, -1];
        for (let i = 0; i < data.length; i += 4) {
          if (data[i + 3] < 250 || !near(data[i], red) || !near(data[i + 1], green) || !near(data[i + 2], blue)) continue;
          const x = (i / 4) % width;
          const y = Math.floor(i / 4 / width);
          count++;
          left = Math.min(left, x);
          right = Math.max(right, x + 1);
          top = Math.min(top, y);
          bottom = Math.max(bottom, y + 1);
        }
        if (!count) return null;
        const scale = width / window.innerWidth;
        const box = { x: left / scale, y: top / scale, width: (right - left) / scale, height: (bottom - top) / scale };
        return { box, filled: count / ((right - left) * (bottom - top)) };
      }, color),
    /** The colours at these places in the first frame, in page pixels. */
    colorsAt: (places: Array<[x: number, y: number]>) =>
      run.evaluate(async ({ firstFrame }, places) => {
        const { data, width } = await firstFrame;
        const scale = width / window.innerWidth;
        return places.map(([x, y]) => {
          const start = (Math.floor(y * scale) * width + Math.floor(x * scale)) * 4;
          return [...data.slice(start, start + 3)] as Color;
        });
      }, places),
    /** How much of a box has anything painted in it in the first frame (0 to 1). */
    filled: (box: Box) =>
      run.evaluate(async ({ firstFrame }, { x, y, width, height }) => {
        const frame = await firstFrame;
        const scale = frame.width / window.innerWidth;
        let count = 0;
        let total = 0;
        for (let row = Math.ceil(y * scale); row < (y + height) * scale; row++) {
          for (let column = Math.ceil(x * scale); column < (x + width) * scale; column++) {
            total++;
            if (frame.data[(row * frame.width + column) * 4 + 3]) count++;
          }
        }
        return count / total;
      }, box),
  };
};

export type Run = Awaited<ReturnType<typeof shatter>>;

/** Checks that a colour was painted exactly over `box`. The cracks blur the edges by a pixel or two. */
export const expectPaintedAt = async (run: Run, color: Color, box: Box | null) => {
  const painted = await run.painted(color);
  expect(painted, `${css(color)} should be in the picture`).not.toBeNull();
  for (const side of ['x', 'y', 'width', 'height'] as const) {
    expect(Math.abs(painted!.box[side] - box![side]), `${css(color)} ${side}: ${painted!.box[side]}, expected ${box![side]}`).toBeLessThanOrEqual(3);
  }
  expect(painted!.filled, `${css(color)} should fill its box`).toBeGreaterThan(0.75);
};

/**
 * Makes `glass` stop at its first frame and leave out the cracks: a copy of the
 * element, in the same place. If it is in front, the page looks as if nothing happened.
 */
export const freezeWithoutCracks = (page: Page) =>
  page.evaluate(() => {
    // The cracked pane holds until a timer lets it go, so that timer never comes.
    const next = window.setTimeout;
    window.setTimeout = ((...timer: Parameters<typeof next>) =>
      document.querySelector('canvas[data-domolition]') ? 0 : next(...timer)) as typeof next;
    CanvasRenderingContext2D.prototype.stroke = () => {};
  });

/** Makes html-to-image fail when it has made the copy. */
export const failCapture = (page: Page) =>
  page.evaluate(() => {
    XMLSerializer.prototype.serializeToString = () => {
      throw new Error('No picture');
    };
  });

/**
 * How many pixels differ between two screenshots, by more than rounding or by more than `tolerance` (of 255).
 * With `skipEdges`, only where both have one colour all around: not every browser smooths edges the same in a picture.
 */
export const differentPixels = (page: Page, before: Buffer, after: Buffer, tolerance = 8, { skipEdges = false } = {}) =>
  page.evaluate(
    async ([[tolerance, skipEdges], screenshots]) => {
      const [a, b] = await Promise.all(
        screenshots.map(async (base64) => {
          const image = new Image();
          image.src = `data:image/png;base64,${base64}`;
          await image.decode();
          const canvas = document.createElement('canvas');
          canvas.width = image.width;
          canvas.height = image.height;
          const ctx = canvas.getContext('2d')!;
          ctx.drawImage(image, 0, 0);
          return ctx.getImageData(0, 0, image.width, image.height);
        })
      );
      if (a.data.length !== b.data.length) throw new Error('The screenshots are not the same size');
      const isDifferent = (one: ImageData, i: number, other: ImageData, j: number) =>
        [0, 1, 2].some((channel) => Math.abs(one.data[i + channel] - other.data[j + channel]) > tolerance);
      const isEdge = (one: ImageData, i: number) => {
        for (let y = -2; y <= 2; y++) for (let x = -2; x <= 2; x++) {
          if (isDifferent(one, i, one, i + (y * one.width + x) * 4)) return true;
        }
        return false;
      };
      let count = 0;
      for (let i = 0; i < a.data.length; i += 4) {
        if (isDifferent(a, i, b, i) && !(skipEdges && (isEdge(a, i) || isEdge(b, i)))) count++;
      }
      return count;
    },
    [[tolerance, skipEdges], [before.toString('base64'), after.toString('base64')]] as const
  );

/**
 * Plays the effect and checks that the page looks the same as before. That means the picture is
 * exactly over the hidden element, with nothing on top of it.
 *
 * `isSmoothed` is for letters, and for edges that don't go straight across or down. Not every browser smooths
 * these the same in a picture, so there only big differences count, and a few of them are fine.
 */
export const expectSameLook = async (page: Page, target: Locator, { isSmoothed = false } = {}) => {
  await freezeWithoutCracks(page);
  const before = await page.screenshot();
  const run = await shatter(target);
  await run.canvas();
  await expect(target).toHaveCSS('opacity', '0');
  const different = await differentPixels(page, before, await page.screenshot(), isSmoothed ? 128 : 8);
  expect(different).toBeLessThanOrEqual(isSmoothed ? 500 : 0);
};

/** Plays the effect and checks that nothing on the page changes for the picture, not even for a moment. */
export const expectOnlyHidden = async (target: Locator) => {
  const seen = await target.evaluate(async (target) => {
    const changes: string[] = [];
    const note = (records: MutationRecord[]) => records.forEach(({ target: node, type, attributeName }) => {
      changes.push(node === target ? `the element: ${attributeName}` : `${node.nodeName} ${type} ${attributeName}`);
    });
    const mutations = new MutationObserver(note);
    mutations.observe(target, { attributes: true, childList: true, characterData: true, subtree: true });
    let sizes = 0;
    const resizes = new ResizeObserver((entries) => void (sizes += entries.length));
    const all = [target, ...target.querySelectorAll('*')];
    all.forEach((node) => resizes.observe(node));
    // It calls once for each when it starts.
    while (!sizes) await new Promise(requestAnimationFrame);
    sizes = 0;
    await window.DOMolition.shatter(target as HTMLElement).gone;
    await new Promise(requestAnimationFrame);
    note(mutations.takeRecords());
    return { changes: [...new Set(changes)].sort(), sizes };
  });
  // That is how it gets hidden.
  expect(seen).toEqual({ changes: ['the element: inert', 'the element: style'], sizes: 0 });
};

type Fixtures = {
  /** Puts HTML on the page, waits for its images, and returns the element with id "target". */
  render: (html: string) => Promise<Locator>;
};
type WorkerFixtures = {
  site: string;
  /** Another origin, which sends no CORS headers. */
  otherSite: string;
};

export const test = base.extend<Fixtures, WorkerFixtures>({
  site: [
    async ({}, use) => {
      const server = await startServer();
      await use(server.url);
      server.close();
    },
    { scope: 'worker' },
  ],
  otherSite: [
    async ({}, use) => {
      const server = await startServer();
      await use(server.url);
      server.close();
    },
    { scope: 'worker' },
  ],
  render: async ({ page, site }, use) => {
    await page.goto(site);
    await use(async (html) => {
      await page.evaluate((html) => document.body.insertAdjacentHTML('beforeend', html), html);
      // Loaded or failed, either is fine. Only "still loading" would make a test unsteady.
      await page.waitForFunction(() => [...document.images].every((image) => image.complete));
      return page.locator('#target');
    });
  },
});

export { expect };
