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
  /**
   * Resolves when the element is visually gone, at most about a second into the effect.
   * From then on you can remove it: the effect plays on without it. Like `finished`, it also
   * resolves when `reset()` is called first and rejects if capture fails.
   */
  gone: Promise<void>;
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

/** The element around this one. Also out of slots and shadow roots: dialog components keep their <dialog> in there. */
const parentOf = (node: Element): Element | null => {
  const root = node.getRootNode();
  return node.assignedSlot ?? node.parentElement ?? (root instanceof ShadowRoot ? root.host : null);
};

/** True when a transform rotates or skews, and not only moves and scales. */
const isTurned = ({ m12, m13, m21, m23 }: DOMMatrix) => [m12, m13, m21, m23].some((value) => Math.abs(value) > 1e-6);

/** True when the `rotate` property is used. Older browsers don't have it. */
const hasRotate = ({ rotate }: CSSStyleDeclaration) => !!rotate && rotate !== 'none';

/**
 * How to take the picture: its size on screen, and style overrides for the copy
 * we take it of. The copy has to sit at the top left of its own picture, so anything
 * that moves the element around the page (margin, offsets, translation) is dropped,
 * or it would slide out of frame. Rotation stays: it is part of how the element looks.
 */
const measure = (element: HTMLElement) => {
  const { offsetWidth, offsetHeight } = element;
  const own = getComputedStyle(element);
  const matrix = new DOMMatrix(own.transform);
  matrix.m41 = 0;
  matrix.m42 = 0;
  const style: Partial<CSSStyleDeclaration> = {
    margin: '0',
    inset: 'auto',
    translate: 'none',
    // html-to-image would set these to the size of the picture, which includes the padding.
    width: own.width,
    height: own.height,
  };
  // Still positioned, so absolutely positioned children keep their anchor.
  if (own.position !== 'static') style.position = 'relative';

  // Inside something rotated or skewed, there is no telling how far the element is scaled.
  let isScaleKnown = !hasRotate(own);
  for (let node = parentOf(element); node && isScaleKnown; node = parentOf(node)) {
    const around = getComputedStyle(node);
    isScaleKnown = !hasRotate(around) && !isTurned(new DOMMatrix(around.transform));
  }
  let scaleX = 1;
  let scaleY = 1;
  if (isScaleKnown) {
    // The picture is taken at the size on screen, so the copy itself isn't scaled or zoomed.
    style.scale = 'none';
    style.zoom = '1';
    if (!isTurned(matrix)) {
      // Mirroring stays.
      matrix.m11 = matrix.m11 < 0 ? -1 : 1;
      matrix.m22 = matrix.m22 < 0 ? -1 : 1;
    }
    const { width, height } = element.getBoundingClientRect();
    // Layout sizes are rounded, so a difference of less than a pixel isn't a scale.
    const ratio = (shown: number, laidOut: number) => (Math.abs(shown - laidOut) < 1 ? 1 : shown / laidOut);
    const { m11, m12, m21, m22 } = matrix;
    scaleX = ratio(width, Math.abs(m11) * offsetWidth + Math.abs(m21) * offsetHeight);
    scaleY = ratio(height, Math.abs(m12) * offsetWidth + Math.abs(m22) * offsetHeight);
  }
  if (own.transform !== 'none') style.transform = matrix.toString();
  const width = offsetWidth * scaleX;
  const height = offsetHeight * scaleY;
  return { style, width, height, isEmpty: width < 1 || height < 1 };
};

/**
 * Changes the copy that html-to-image makes of an element, without touching the page.
 *
 * It copies most elements with their own `cloneNode()`, then adds the styles and children.
 * This steps in for that one call, which follows before the page gets a turn. For the
 * others, such as a canvas, it never comes. So `caught` lists what to undo afterwards.
 */
const onCopy = <T extends Element>(node: T, caught: Element[], change: (copy: T) => void) => {
  caught.push(node);
  node.cloneNode = (deep) => {
    Reflect.deleteProperty(node, 'cloneNode');
    const copy = node.cloneNode(deep) as T;
    change(copy);
    return copy;
  };
};

let scrollCopies = 0;

/**
 * Makes the copy of a scrolled element start where the element is scrolled to.
 * Nothing can scroll a picture, but browsers go to a snap point by themselves. So the
 * copy gets one: a box as big as the part in view, where that part is.
 */
const keepScroll = (node: Node, caught: Element[]) => {
  if (!(node instanceof HTMLElement)) return;
  const { scrollLeft, scrollTop, clientWidth, clientHeight, offsetWidth, offsetHeight } = node;
  const own = getComputedStyle(node);
  const isScrolled = scrollLeft !== 0 || scrollTop !== 0;
  if (!isScrolled && !/auto|scroll/.test(own.overflow)) return;
  const barWidth = offsetWidth - clientWidth - parseFloat(own.borderLeftWidth) - parseFloat(own.borderRightWidth);
  const barHeight = offsetHeight - clientHeight - parseFloat(own.borderTopWidth) - parseFloat(own.borderBottomWidth);

  onCopy(node, caught, (copy) => {
    const id = (copy.dataset.domolitionScroll = String(scrollCopies++));
    // The copied width can leave out the scrollbar. And if there is none, the picture could still draw one.
    const rules =
      barWidth >= 1 || barHeight >= 1
        ? ['box-sizing: border-box', `width: ${offsetWidth}px`, `height: ${offsetHeight}px`]
        : ['overflow: hidden'];
    if (isScrolled) {
      rules.push('scroll-snap-type: both mandatory', 'scroll-padding: 0', 'scroll-behavior: auto');
      if (own.position === 'static') rules.push('position: relative', 'inset: auto');
      const view = document.createElement('div');
      view.style.cssText = `position: absolute; left: ${scrollLeft}px; top: ${scrollTop}px; width: ${clientWidth}px; height: ${clientHeight}px; scroll-snap-align: start !important`;
      copy.append(view);
    }
    const style = document.createElement('style');
    style.textContent = `[data-domolition-scroll="${id}"] { ${rules.join(' !important; ')} !important }
      [data-domolition-scroll] * { scroll-snap-align: none !important }`;
    copy.append(style);
  });
};

/**
 * True when the element is in the browser's top layer: inside an open modal dialog,
 * popover or fullscreen element, or one itself. Those are above any z-index.
 * False when the browser has no popovers, as the canvas can't get up there then.
 */
const isInTopLayer = (element: HTMLElement) => {
  if (!window.CSS?.supports?.('selector(:popover-open)')) return false;
  // Stops at <body>: the canvas goes in there, so a fullscreen page holds it already.
  for (let node: Element | null = element; node && node !== document.body; node = parentOf(node)) {
    if (node.matches(':modal, :popover-open, :fullscreen')) return true;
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
 * const card = document.querySelector('#card');
 * const handle = shatter(card, { effect: 'glass', clearRubbleAfter: 800 });
 * await handle.gone;
 * card.remove(); // or handle.reset() to bring it back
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
  let resolveGone!: () => void;
  let rejectGone!: (e: unknown) => void;
  const gone = new Promise<void>((res, rej) => {
    resolveGone = res;
    rejectGone = rej;
  });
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
    // Never after `finished`, however the run ended.
    resolveGone();
    waiting.forEach((callback) => queueMicrotask(callback));
    resolveFinished();
    if (clearRubbleAfter != null && canvas) fadeTimer = setTimeout(() => fadeCanvas(), clearRubbleAfter);
  };

  // Not on screen (`display: none`, a closed dialog), so there is nothing to destroy.
  const finishWithoutEffect = () => {
    hideElement();
    finish();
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
    resolveGone();
    resolveFinished();
  };

  // A failed capture rejects both promises, but most callers only handle one, and the other
  // would be reported as unhandled. So `gone` keeps quiet, and `finished` does once `gone` is used.
  // A failure that nobody handles is still reported.
  gone.catch(() => {});
  const handle: ShatterHandle = {
    get gone() {
      finished.catch(() => {});
      return gone;
    },
    finished,
    reset,
  };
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
      const picture = measure(element);
      if (picture.isEmpty) return finishWithoutEffect();
      const caught: Element[] = [];
      keepScroll(element, caught);
      const sourceCanvas = await toCanvas(element, {
        // Called for everything inside the element, right before it is copied.
        filter: (node) => {
          keepScroll(node, caught);
          return true;
        },
        pixelRatio: dpr,
        width: element.offsetWidth,
        height: element.offsetHeight,
        canvasWidth: picture.width,
        canvasHeight: picture.height,
        style: picture.style,
        // Images are remembered by address. Without this the part after `?` is left out,
        // and `/avatar?id=2` is drawn as `/avatar?id=1`.
        includeQueryParams: true,
        // One image we can't read shouldn't call off the whole demolition: leave it blank.
        imagePlaceholder: BLANK_IMAGE,
        onImageErrorHandler: (event) => {
          if (event instanceof Event && event.target instanceof HTMLImageElement) event.target.src = BLANK_IMAGE;
        },
      }).finally(() => caught.forEach((node) => Reflect.deleteProperty(node, 'cloneNode')));
      if (isReset) return;

      // 2. The swap: hide the real element but keep it in the layout.
      const rect = element.getBoundingClientRect();
      const { width, height, isEmpty } = measure(element);
      if (isEmpty) return finishWithoutEffect();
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
        onGone: resolveGone,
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
      rejectGone(error);
      rejectFinished(error);
    }
  })();

  return handle;
};
