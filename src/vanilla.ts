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

/** What `shatter()` can destroy: an HTML element, or a whole `<svg>`. */
type Target = HTMLElement | SVGSVGElement;

/** True for a shape in an SVG, or an `<svg>` in another one. These have no box of their own on the page. */
const isInsideSvg = ({ parentElement: parent }: Element) =>
  parent instanceof SVGElement && !(parent instanceof SVGForeignObjectElement);

/** The size in the layout. An `<svg>` has no `offsetWidth`, but no scrollbars either. */
const layoutSize = (element: Target, own: CSSStyleDeclaration) => {
  if (!(element instanceof SVGElement)) return [element.offsetWidth, element.offsetHeight];
  if (!element.getClientRects().length) return [0, 0];
  const { borderLeftWidth, borderRightWidth, borderTopWidth, borderBottomWidth } = own;
  return [
    element.clientWidth + parseFloat(borderLeftWidth) + parseFloat(borderRightWidth),
    element.clientHeight + parseFloat(borderTopWidth) + parseFloat(borderBottomWidth),
  ];
};

/**
 * How to take the picture: its size on screen, and style overrides for the copy
 * we take it of. The copy has to sit at the top left of its own picture, so anything
 * that moves the element around the page (margin, offsets, translation) is dropped,
 * or it would slide out of frame. Rotation stays: it is part of how the element looks.
 */
const measure = (element: Target) => {
  const own = getComputedStyle(element);
  const [offsetWidth, offsetHeight] = layoutSize(element, own);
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
  // Or it would stand on a line of text, with room above it.
  if (element instanceof SVGElement) style.display = 'block';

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
  return { style, offsetWidth, offsetHeight, width, height, isEmpty: width < 1 || height < 1 };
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
  // The browser's own, or that of an earlier `onCopy`.
  const clone = node.cloneNode;
  node.cloneNode = (deep) => {
    Reflect.deleteProperty(node, 'cloneNode');
    const copy = clone.call(node, deep) as T;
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

// What CSS can change about the shapes in an SVG. First what they take over from around them,
const PAINT = [
  'color visibility fill fill-opacity fill-rule clip-rule paint-order shape-rendering',
  'stroke stroke-width stroke-opacity stroke-dasharray stroke-dashoffset stroke-linecap stroke-linejoin stroke-miterlimit',
  'marker-start marker-mid marker-end',
].join(' ').split(' ');
const INHERITED = [
  ...PAINT,
  ...'font-family font-size font-style font-weight font-stretch font-variant'.split(' '),
  ...'letter-spacing word-spacing text-anchor text-transform writing-mode'.split(' '),
];
// then what they don't, with the value it has when nothing sets it,
const NOT_INHERITED: Record<string, string> = {
  display: 'inline',
  opacity: '1',
  overflow: 'visible',
  filter: 'none',
  'clip-path': 'none',
  'mix-blend-mode': 'normal',
  'vector-effect': 'none',
  transform: 'none',
  translate: 'none',
  rotate: 'none',
  scale: 'none',
  'transform-origin': '0px 0px',
  'transform-box': 'view-box',
};
// and what only some of them have.
const BOX = { x: '0px', y: '0px', width: 'auto', height: 'auto' };
const CENTER = { cx: '0px', cy: '0px' };
const RADII = { rx: 'auto', ry: 'auto' };
const FLOOD = { 'flood-color': 'rgb(0, 0, 0)', 'flood-opacity': '1' };
const TEXT = { 'dominant-baseline': 'auto', 'alignment-baseline': 'auto', 'baseline-shift': '0px', 'text-decoration': 'none' };
const BY_TAG: Record<string, Record<string, string>> = {
  rect: { ...BOX, ...RADII },
  image: BOX,
  svg: BOX,
  circle: { ...CENTER, r: '0px' },
  ellipse: { ...CENTER, ...RADII },
  text: TEXT,
  tspan: TEXT,
  textPath: TEXT,
  stop: { 'stop-color': 'rgb(0, 0, 0)', 'stop-opacity': '1' },
  feFlood: FLOOD,
  feDropShadow: FLOOD,
};

/** True for two ways to write one number. Browsers round to six digits. */
const isSameNumber = (a: string, b: string) => {
  const [x, y] = [a, b].map((text) => Number(text.replace(/px$/, '')));
  return Math.abs(x - y) <= Math.abs(x) * 1e-5;
};

/** Told about everything a shape uses by id, such as a symbol or a gradient. */
type OnUse = (shape: Element, id: string) => void;

/** The ids in a style like `url("#blur") url("#glow")`. */
const idsIn = (value: string) => [...value.matchAll(/url\("#(.+?)"\)/g)].map(([, id]) => id);

/**
 * Writes what style sheets do to the shapes in an SVG onto the copies of them.
 * html-to-image copies an SVG whole, and only does this for the `<svg>` itself.
 */
const keepShapeStyles = (shapes: Element[], copies: SVGElement[], onUse: OnUse) => {
  const inherited = new Map<Element, string[]>();
  const inheritedBy = (node: Element, style = getComputedStyle(node)) => {
    let values = inherited.get(node);
    if (!values) {
      // Lines, circles and the like have no text in them. There can be thousands.
      values = (node instanceof SVGGeometryElement ? PAINT : INHERITED).map((name) => style.getPropertyValue(name));
      inherited.set(node, values);
    }
    return values;
  };

  shapes.forEach((shape, index) => {
    if (!(shape instanceof SVGElement)) return;
    const style = getComputedStyle(shape);
    const inline = shape.hasAttribute('style') ? shape.style : null;
    const around = inheritedBy(shape.parentElement ?? parentOf(shape)!);
    const own = inheritedBy(shape, style);
    const [color] = own;
    const link = shape instanceof SVGAElement ? '' : (shape as SVGUseElement).href?.baseVal;
    if (link?.startsWith('#')) onUse(shape, link.slice(1));
    if (shape instanceof SVGUseElement && shape.hasAttribute('xlink:href')) {
      // For this older name, html-to-image adds a symbol by itself, in the colours it has on the sheet.
      copies[index].removeAttribute('xlink:href');
      copies[index].setAttribute('href', link!);
    }

    // Set on the shape itself, so its copy has it too. Left alone unless a style sheet overrules it:
    // `<use>` can show the shape in another place, where some of these come out differently.
    const isCopied = (name: string, set: string, value: string, usual: string) =>
      set === value ||
      isSameNumber(set, value) ||
      /(%|em)$/.test(set) ||
      (/^currentcolor$/i.test(set) && value === color) ||
      (set === 'inherit' && value === usual) ||
      (set.startsWith('url(') && value.startsWith('url(')) ||
      // Not every browser counts the attribute as a style.
      (name === 'transform' && !set.includes('var('));

    let rules = '';
    const keep = (name: string, value: string, usual: string) => {
      const set = inline?.getPropertyValue(name) || shape.getAttribute(name);
      if (set ? !isCopied(name, set, value, usual) : value !== usual) rules += `${name}:${value};`;
      if (value.includes('url(')) idsIn(value).forEach((id) => onUse(shape, id));
    };
    own.forEach((value, i) => keep(INHERITED[i], value, around[i]));
    for (const usual of [NOT_INHERITED, BY_TAG[shape.localName]]) {
      for (const name in usual) {
        // Firefox hides a <symbol>, but not where it is used.
        if (name !== 'display' || shape.localName !== 'symbol') keep(name, style.getPropertyValue(name), usual[name]);
      }
    }
    if (rules) copies[index].style.cssText += rules;

    const mask = style.getPropertyValue('mask-image');
    idsIn(mask).forEach((id) => onUse(shape, id));
    if (mask.startsWith('url("#') && !shape.hasAttribute('mask')) {
      // In a style, html-to-image takes it for the address of an image.
      copies[index].style.removeProperty('mask');
      copies[index].setAttribute('mask', mask);
    }
  });
};

/** True where an extra element without a size changes nothing. In a table it would become a row or a cell. */
const hasRoom = (node: Element) => {
  const { display } = getComputedStyle(node);
  return node.getClientRects().length > 0 && (!display.includes('table') || /cell|caption/.test(display));
};

/**
 * Puts what the SVGs in an element use from elsewhere on the page into the copy of that element:
 * icons from a sheet, or gradients, masks and the like from another SVG.
 *
 * Each part is copied once and keeps its id, so nothing that uses it has to change. The parts go
 * first in the copy: if an id is there twice, browsers use the first, as they do on the page.
 */
const keepParts = (element: Element) => {
  const root = element.getRootNode() as Document | ShadowRoot;
  const createSvg = () => document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  const sheet = createSvg();
  sheet.style.cssText = 'position: absolute; width: 0; height: 0; overflow: hidden';
  const added = new Set<Element>();
  const groups = new Map<Element, SVGSVGElement>();
  let holder: Element | undefined;

  // Stands in for what is around a part on the page: the styles it takes over from there, and the size of its SVG.
  const groupIn = (parent: Element) => {
    let group = groups.get(parent);
    if (group) return group;
    group = createSvg();
    const own = getComputedStyle(parent);
    const rules = INHERITED.map((name) => `${name}:${own.getPropertyValue(name)}`);
    const svg = parent.closest('svg');
    if (svg) {
      const { width, height } = getComputedStyle(svg);
      rules.push(`width:${width}`, `height:${height}`);
      for (const name of ['viewBox', 'preserveAspectRatio']) {
        if (svg.hasAttribute(name)) group.setAttribute(name, svg.getAttribute(name)!);
      }
    }
    // From a hidden sheet, symbols are drawn but gradients, masks and the like aren't. So it stays hidden.
    // Except in a hidden <g>: browsers do use what is in there.
    let isHidden = false;
    for (let node: Element | null = parent; node && !isHidden; node = parentOf(node)) {
      isHidden = node.localName !== 'g' && getComputedStyle(node).display === 'none';
    }
    if (isHidden) rules.push('display:none');
    group.style.cssText = rules.join(';');
    sheet.append(group);
    groups.set(parent, group);
    return group;
  };

  const onUse: OnUse = (shape, id) => {
    // In a shadow root inside the element. All it can use is in there too.
    if (shape.getRootNode() !== root) return;
    const part = root.getElementById(id);
    if (!(part instanceof SVGElement) || element.contains(part) || part.contains(element)) return;
    for (let node: Element | null = part; node; node = node.parentElement) if (added.has(node)) return;
    added.add(part);
    if (!sheet.parentNode) holder?.prepend(sheet);
    // Not with `cloneNode()`: another capture can be waiting for that call.
    const copy = document.importNode(part, true);
    groupIn(parentOf(part)!).append(copy);
    keepShapeStyles([part, ...part.querySelectorAll('*')], [copy, ...copy.querySelectorAll<SVGElement>('*')], onUse);
  };

  /** For everything in the element, right before it is copied. */
  return (node: Node, caught: Element[]) => {
    if (!(node instanceof Element)) return;
    if (!holder && hasRoom(node)) onCopy(node, caught, (copy) => void (holder = copy));
    if (!(node instanceof SVGSVGElement)) return;
    onCopy(node, caught, (copy) => {
      keepShapeStyles([...node.querySelectorAll('*')], [...copy.querySelectorAll<SVGElement>('*')], onUse);
      const { filter, clipPath } = getComputedStyle(node);
      idsIn(filter + clipPath).forEach((id) => onUse(node, id));
    });
  };
};

/**
 * True when the element is in the browser's top layer: inside an open modal dialog,
 * popover or fullscreen element, or one itself. Those are above any z-index.
 * False when the browser has no popovers, as the canvas can't get up there then.
 */
const isInTopLayer = (element: Target) => {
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
const running = new WeakMap<Target, (onComplete?: () => void) => ShatterHandle>();

/**
 * Blow up an HTML element or a whole `<svg>`. Snapshots it, hides the real one (layout is kept, so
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
export const shatter = (element: Target, config: ShatterConfig = {}): ShatterHandle => {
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
  const isSvg = element instanceof SVGElement;
  const prevInert = !isSvg && element.inert;
  const prevVisibility = element.style.visibility;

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
    // Can't be seen, so it shouldn't be focused or read out either. Only HTML has `inert`.
    if (isSvg) element.style.visibility = 'hidden';
    else element.inert = true;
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
    if (isSvg) element.style.visibility = prevVisibility;
    else element.inert = prevInert;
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

  // Leaves the page as we found it.
  const fail = (error: unknown) => {
    restore();
    rejectGone(error);
    rejectFinished(error);
  };

  if (isInsideSvg(element)) {
    fail(new TypeError(`DOMolition: can't destroy a <${element.localName}> inside an <svg>, only the whole <svg>`));
    return handle;
  }

  // Accessibility: if the user opted out of motion, skip the animation. A short
  // opacity fade (no movement) makes it read as intentional rather than broken.
  // We still report completion so app state stays consistent.
  if (reducedMotion === 'respect' && prefersReducedMotion()) {
    const fade = `opacity ${REDUCED_MOTION_FADE_MS}ms ease`;
    // `visibility` jumps at the end of its time, so the fade can be seen.
    hideElement(isSvg ? `${fade}, visibility ${REDUCED_MOTION_FADE_MS}ms` : fade);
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
      const keepSvgs = keepParts(element);
      const beforeCopy = (node: Node) => {
        keepScroll(node, caught);
        keepSvgs(node, caught);
        return true;
      };
      beforeCopy(element);
      const sourceCanvas = await toCanvas(element as HTMLElement, {
        // Called for everything inside the element, right before it is copied.
        filter: beforeCopy,
        pixelRatio: dpr,
        width: picture.offsetWidth,
        height: picture.offsetHeight,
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
      if (!isReset) fail(error);
    }
  })();

  return handle;
};
