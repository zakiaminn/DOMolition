import { toCanvas } from 'html-to-image';
import { getEngine, type DestructionEffect, type ShatterEngineInstance } from './engines';

export { EFFECTS } from './engines';
export type { DestructionEffect } from './engines';

export interface ShatterConfig {
  /** Which destruction engine to run. Default `'glass'`. */
  effect?: DestructionEffect;
  /** Number of shards for `glass`. Default 150. */
  shardCount?: number;
  /** Grid rows for `grid`, `implode` and `collapse`. Default 10. */
  rows?: number;
  /** Grid columns for `grid`, `implode` and `collapse`. Default 8. */
  cols?: number;
  /** Called once when the effect finishes (rubble settled, or the element fully gone). */
  onComplete?: () => void;
  /**
   * Fade the leftover rubble away this many ms after the effect finishes.
   * Handy for "delete" flows. By default the rubble stays until `reset()`.
   */
  clearRubbleAfter?: number;
  /**
   * z-index of the full-screen effect canvas. Default 2147483000 (above nearly everything).
   * Not used for an element in an open modal dialog, popover or fullscreen element:
   * the browser shows those above any z-index, so the effect plays in front of them.
   */
  zIndex?: number;
  /**
   * How to treat the user's `prefers-reduced-motion` setting.
   * - `'respect'` (default): skip the animation and fade the element out quickly instead.
   * - `'ignore'`: always play the full effect. Only use this when the user explicitly
   *   asked to see the animation (e.g. a "play anyway" control), never as a blanket default.
   */
  reducedMotion?: 'respect' | 'ignore';
}

// How long the reduced-motion fade takes. Short, and opacity only: no movement.
const REDUCED_MOTION_FADE_MS = 200;

// Effects with nothing left to look at once they are done, so their canvas goes too.
// The others leave rubble.
const LEAVES_NOTHING: DestructionEffect[] = ['implode', 'melt', 'disintegrate'];

// A transparent pixel, drawn in place of images the browser won't let us read
// (another site without CORS headers) or that fail to load.
const BLANK_IMAGE = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';

export interface ShatterHandle {
  /** Resolves when the effect finishes, or when `reset()` is called first. Rejects if capture fails. */
  finished: Promise<void>;
  /** Put the element back exactly as it was and tear down the effect canvas. Safe to call any time. */
  reset: () => void;
}

/** True when the user has asked their OS/browser for reduced motion. */
export const prefersReducedMotion = () =>
  typeof window !== 'undefined' &&
  typeof window.matchMedia === 'function' &&
  window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/**
 * Style overrides for the copy we take the picture of. It has to sit at the top
 * left of its own picture, so anything that moves the element around the page
 * (margin, offsets, translation) is dropped, or it would slide out of frame.
 * Rotation and scale stay: they are part of how the element looks.
 */
const captureStyle = (element: HTMLElement): Partial<CSSStyleDeclaration> => {
  const { position, transform } = getComputedStyle(element);
  const style: Partial<CSSStyleDeclaration> = { margin: '0', inset: 'auto', translate: 'none' };
  // Still positioned, so absolutely positioned children keep their anchor.
  if (position !== 'static') style.position = 'relative';
  if (transform !== 'none') {
    const matrix = new DOMMatrix(transform);
    matrix.m41 = 0;
    matrix.m42 = 0;
    style.transform = matrix.toString();
  }
  return style;
};

/**
 * True when the element is in the browser's top layer: inside an open modal dialog,
 * popover or fullscreen element, or one itself. Those are above any z-index.
 * False when the browser has no popovers, as the canvas can't get up there then.
 */
const isInTopLayer = (element: HTMLElement) => {
  if (!window.CSS?.supports?.('selector(:popover-open)')) return false;
  let node: Element | null = element;
  // Stops at <body>: the canvas goes in there, so a fullscreen page holds it already.
  while (node && node !== document.body) {
    if (node.matches(':modal, :popover-open, :fullscreen')) return true;
    // Also out of slots and shadow roots: dialog components keep their <dialog> in there.
    const root = node.getRootNode();
    node = node.assignedSlot ?? node.parentElement ?? (root instanceof ShadowRoot ? root.host : null);
  }
  return false;
};

let noBackdrop: CSSStyleSheet | undefined;

/** Puts the canvas in the top layer, in front of everything that is open. */
const showInTopLayer = (canvas: HTMLCanvasElement) => {
  // A page's own `::backdrop` styles would show behind the canvas too, over the dialog.
  // Inline styles can't change that.
  if (!noBackdrop) {
    noBackdrop = new CSSStyleSheet();
    noBackdrop.replaceSync('canvas[data-domolition]::backdrop { display: none !important }');
  }
  if (!document.adoptedStyleSheets.includes(noBackdrop)) document.adoptedStyleSheets.push(noBackdrop);
  // Manual, so it doesn't close other popovers and Escape doesn't close it.
  canvas.popover = 'manual';
  canvas.showPopover();
};

/**
 * Elements that have been shattered and not put back yet. Calling the entry adds
 * another `onComplete` to that run and returns its handle.
 */
const running = new WeakMap<HTMLElement, (onComplete?: () => void) => ShatterHandle>();

/**
 * Blow up a DOM element. Snapshots it, hides the real one (layout is kept, so
 * nothing jumps), and plays the chosen effect on a full-screen canvas overlay.
 *
 * Calling it again on the same element before `reset()` doesn't start a second
 * effect: you get the first call's handle back, and the new options are ignored
 * except `onComplete`, which is called when the effect finishes (straight away if
 * it already has). To play another effect, `reset()` first. After a failed capture
 * the element is back to normal, so the next call starts fresh.
 *
 * ```js
 * import { shatter } from 'domolition/vanilla';
 * const handle = shatter(document.querySelector('#card'), { effect: 'disintegrate' });
 * await handle.finished;
 * handle.reset(); // bring it back
 * ```
 */
export const shatter = (element: HTMLElement, config: ShatterConfig = {}): ShatterHandle => {
  const {
    effect = 'glass',
    shardCount = 150,
    rows = 10,
    cols = 8,
    onComplete,
    clearRubbleAfter,
    zIndex = 2147483000,
    reducedMotion = 'respect',
  } = config;

  // Already being destroyed. Starting again would save the hidden styles as the
  // ones to restore, and take a picture of an element that can't be seen.
  const join = running.get(element);
  if (join) return join(onComplete);

  // Remember the inline styles and `inert` so reset() restores them exactly.
  const prevOpacity = element.style.opacity;
  const prevPointerEvents = element.style.pointerEvents;
  const prevTransition = element.style.transition;
  const prevInert = element.inert;

  let engine: ShatterEngineInstance | null = null;
  let canvas: HTMLCanvasElement | null = null;
  let isReset = false; // the element is back to normal, by reset() or a failed capture
  let isFinished = false;
  let fadeTimer: ReturnType<typeof setTimeout> | undefined;
  let resolveFinished!: () => void;
  let rejectFinished!: (e: unknown) => void;
  const finished = new Promise<void>((res, rej) => {
    resolveFinished = res;
    rejectFinished = rej;
  });

  // At once, unless asked otherwise: the element's own transition would fade it out under the pieces.
  const hideElement = (transition = 'none') => {
    element.style.transition = transition;
    element.style.opacity = '0';
    element.style.pointerEvents = 'none';
    // Can't be seen, so it shouldn't be focused or read out either.
    element.inert = true;
  };

  const removeCanvas = () => {
    engine?.destroy();
    engine = null;
    if (!canvas) return;
    canvas.remove();
    // Frees the pixels now, instead of whenever the browser next collects garbage.
    canvas.width = canvas.height = 0;
    canvas = null;
  };

  const fadeCanvas = (then?: () => void) => {
    if (!canvas) return;
    canvas.style.transition = 'opacity 400ms ease';
    canvas.style.opacity = '0';
    fadeTimer = setTimeout(() => {
      removeCanvas();
      then?.();
    }, 420);
  };

  // One per call, each in its own microtask: if one throws, the others still run.
  const waiting: Array<() => void> = [];
  const addOnComplete = (callback?: () => void) => {
    if (!callback) return;
    if (isFinished) queueMicrotask(callback);
    else waiting.push(callback);
  };
  addOnComplete(onComplete);

  const finish = () => {
    isFinished = true;
    waiting.forEach((callback) => queueMicrotask(callback));
    resolveFinished();
    if (clearRubbleAfter != null && canvas) fadeTimer = setTimeout(() => fadeCanvas(), clearRubbleAfter);
  };

  const restore = () => {
    isReset = true;
    running.delete(element);
    clearTimeout(fadeTimer);
    removeCanvas();
    element.style.transition = prevTransition;
    element.style.opacity = prevOpacity;
    element.style.pointerEvents = prevPointerEvents;
    element.inert = prevInert;
  };

  const reset = () => {
    if (isReset) return;
    restore();
    resolveFinished();
  };

  const handle: ShatterHandle = { finished, reset };
  running.set(element, (callback) => {
    addOnComplete(callback);
    return handle;
  });

  // Accessibility: if the user opted out of motion, skip the animation. A short
  // opacity fade (no movement) makes it read as intentional rather than broken.
  // We still report completion so app state stays consistent.
  if (reducedMotion === 'respect' && prefersReducedMotion()) {
    hideElement(`opacity ${REDUCED_MOTION_FADE_MS}ms ease`);
    fadeTimer = setTimeout(() => {
      if (!isReset) finish();
    }, REDUCED_MOTION_FADE_MS);
    return handle;
  }

  (async () => {
    try {
      // 1. Capture: take a high-fidelity picture of the element.
      const dpr = window.devicePixelRatio || 1;
      const sourceCanvas = await toCanvas(element, {
        pixelRatio: dpr,
        style: captureStyle(element),
        // Images are remembered by address. Without this the part after `?` is left out,
        // and `/avatar?id=2` is drawn as `/avatar?id=1`.
        includeQueryParams: true,
        // One image we can't read shouldn't call off the whole demolition: leave it blank.
        imagePlaceholder: BLANK_IMAGE,
        onImageErrorHandler: (event) => {
          if (event instanceof Event && event.target instanceof HTMLImageElement) event.target.src = BLANK_IMAGE;
        },
      });
      if (isReset) return;

      // 2. The swap: hide the real element but keep it in the layout.
      const rect = element.getBoundingClientRect();
      const width = element.offsetWidth;
      const height = element.offsetHeight;
      const canvasWidth = window.innerWidth;
      const canvasHeight = window.innerHeight;

      canvas = document.createElement('canvas');
      canvas.setAttribute('aria-hidden', 'true');
      canvas.dataset.domolition = effect;
      const inTopLayer = isInTopLayer(element);
      Object.assign(canvas.style, {
        // Popovers come with a border, padding, a background and more, which would move the picture.
        ...(inTopLayer && { all: 'initial' }),
        position: 'fixed',
        top: '0',
        left: '0',
        width: '100vw',
        height: '100vh',
        pointerEvents: 'none',
        zIndex: String(zIndex),
      });
      // Back the store with device pixels and draw in CSS pixels so pieces stay crisp on retina.
      canvas.width = canvasWidth * dpr;
      canvas.height = canvasHeight * dpr;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('DOMolition: 2D canvas context unavailable');
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      document.body.appendChild(canvas);
      if (inTopLayer) showInTopLayer(canvas);
      hideElement();

      // 3. Simulation: hand the bitmap to the chosen engine.
      engine = getEngine(effect)({
        width,
        height,
        shardCount,
        rows,
        cols,
        sourceCanvas,
        ctx,
        startX: rect.left,
        startY: rect.top,
        canvasWidth,
        canvasHeight,
        onComplete: (settled) => {
          if (isReset) return;
          if (LEAVES_NOTHING.includes(effect)) {
            // Cut off by the time limit (very large elements): fade what's left, or it would pop out of view.
            if (!settled) return fadeCanvas(finish);
            removeCanvas();
          }
          finish();
        },
      });
      engine.start();
    } catch (error) {
      // Reset while capturing: the element may already belong to a newer call.
      if (isReset) return;
      // Leave the page as we found it.
      restore();
      rejectFinished(error);
    }
  })();

  return handle;
};
