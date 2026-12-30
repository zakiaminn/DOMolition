import { toSvg } from 'html-to-image';
import { isEffect, type Effect, type ShatterEngineInstance, type ShatterOptions } from './engines/shared';
import {
  BLANK_IMAGE, createImages, hasChoice, imagesLoaded, keepChoice, loadImage, putFirst, readImages, startLimit,
  toBitmap,
} from './images';
import { marginsIn, setMargins } from './margins';
import { copiedFrom, isMedia, mediaIn, setStyles, toImage } from './media';
import { addOpenParts, fadeOut, hideParts, openIn, type Picture } from './open';
import { createPlaceholders, showsPlaceholder } from './placeholders';
import {
  hasWindowScroll, isOnTop, isTurned, layoutSize, parentOf, placeOf, toWindow, transformOnScreen, zoomOf, type Target,
} from './places';
import { isReturning, looksOf, markReturning } from './returning';
import { createTextStyles, exactSize, layoutZoom } from './text';
import { cleanUp, hasBadName, rename } from './xml';

export type { Target };

/** Every option but the effect, which is a name in some entries and an imported effect in others. */
export interface CommonConfig {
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
   * Not used for an element in an open modal dialog, popover or fullscreen element, or with one
   * open in it: the browser shows those above any z-index, so the effect plays in front of them.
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

export interface ShatterConfig extends CommonConfig {
  /** The effect to play, such as `melt`. Imported, not a name. */
  effect: Effect;
}

// How long the reduced-motion fade takes. Short, and opacity only: no movement.
const REDUCED_MOTION_FADE_MS = 200;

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

/** True for a shape in an SVG, or an `<svg>` in another one. These have no box of their own on the page. */
const isInsideSvg = ({ parentElement: parent }: Element) =>
  parent instanceof SVGElement && !(parent instanceof SVGForeignObjectElement);

/**
 * True when margins inside the element can't stick out of it because of where it is on the page, such as
 * in a flex container. Its copy isn't in there, so they could stick out of that.
 */
const keepsMarginsInside = (element: Element, { position, writingMode }: CSSStyleDeclaration) => {
  let parent = parentOf(element);
  while (parent && getComputedStyle(parent).display === 'contents') parent = parentOf(parent);
  if (!parent) return false;
  const around = getComputedStyle(parent);
  return /absolute|fixed/.test(position) || /flex|grid|box/.test(around.display) || around.writingMode !== writingMode;
};

// Layout sizes are rounded, so a difference of less than a pixel isn't a scale.
const ratio = (shown: number, laidOut: number) => (Math.abs(shown - laidOut) < 1 ? 1 : shown / laidOut);

/**
 * `measure()` for a picture that shows what the window shows, with everything in its place there. For `<body>`: a page
 * can be too long for one picture, and what is in it can stick out of its box, or be somewhere else. And for what is
 * open in an element, so its shadow fits too.
 */
const measureInWindow = (element: Element, style: Partial<CSSStyleDeclaration>) => {
  Object.assign(style, {
    transform: String(toWindow(element)),
    transformOrigin: '0 0',
    transformBox: 'border-box',
  });
  if (hasWindowScroll(element)) style.overflow = 'visible';
  // With no background on <html>, browsers paint that of <body> on the window. There it stays, also when <body> is hidden.
  const { backgroundColor, backgroundImage } = getComputedStyle(document.documentElement);
  if (element === document.body && backgroundColor === 'rgba(0, 0, 0, 0)' && backgroundImage === 'none') style.background = 'none';

  const { left, top } = element.getBoundingClientRect();
  // A little higher than the window, so that `slice` drops it out of view. Or it would be left standing on the bottom.
  // And in whole pixels of the screen, or it would be stretched.
  const dpr = window.devicePixelRatio || 1;
  const [width, height] = [window.innerWidth, window.innerHeight + 2].map((size) => Math.ceil(size * dpr) / dpr);
  return {
    style, anchor: { x: left, y: top }, left: 0, top: 0, width, height, copyWidth: width, copyHeight: height,
    // The transform has it already.
    zoom: 1,
    outline: undefined, isEmpty: !element.getClientRects().length || !width || !window.innerHeight,
  };
};

/**
 * How to take the picture: where it goes on screen, the room its copy needs, and style overrides
 * for the copy. The copy has to sit at the top left of its own picture, so anything that moves
 * the element around the page (margin, offsets, translation) is dropped, or it would slide out
 * of frame. Rotation and mirroring stay: they are part of how the element looks.
 *
 * `anchor` is a point of the element that stays where it is when its box changes.
 */
const measure = (element: Target, inWindow = element === document.body) => {
  const own = getComputedStyle(element);
  const [offsetWidth, offsetHeight] = layoutSize(element);
  const rect = element.getBoundingClientRect();
  const matrix = transformOnScreen(element);
  const anchor = { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
  const style: Partial<CSSStyleDeclaration> = {
    margin: '0',
    inset: 'auto',
    translate: 'none',
    rotate: 'none',
    // The picture is taken at the size on screen, so the copy itself isn't scaled or zoomed.
    scale: 'none',
    zoom: '1',
    // html-to-image would set these to the size of the picture, which includes the padding.
    width: own.width,
    height: own.height,
    // Its own limits are in that already, and percentages in them would count from the picture.
    // Only a table cell needs them, or it gets as wide as what is in it, or as the picture.
    minWidth: own.display === 'table-cell' ? own.width : '0',
    minHeight: '0',
    maxWidth: own.display === 'table-cell' ? own.width : 'none',
    maxHeight: 'none',
  };
  // Still positioned, so absolutely positioned children keep their anchor.
  if (own.position !== 'static') style.position = 'relative';
  // Or it would stand on a line of text, with room above it.
  if (element instanceof SVGElement) style.display = 'block';
  // Margins never stick out of a float, and nothing else in it changes.
  if (keepsMarginsInside(element, own)) style.cssFloat = 'left';

  if (inWindow) return measureInWindow(element, style);

  if (!isTurned(matrix)) {
    const [x, y, z] = [matrix.m11, matrix.m22, matrix.m33].map((value) => (value < 0 ? -1 : 1));
    if (own.transform !== 'none' || x < 0 || y < 0) {
      style.transform = new DOMMatrix().scale(x, y, z).toString();
      style.transformOrigin = 'center';
    }
    const zoom = zoomOf(element);
    // Zoomed, a whole number of its own pixels isn't one on screen.
    const [ownWidth, copyHeight] =
      zoom === 1 ? [offsetWidth, offsetHeight] : [rect.width / Math.abs(matrix.m11) / zoom, rect.height / Math.abs(matrix.m22) / zoom];
    // Text in a line has no width of its own. In whole pixels, the picture could be too narrow for it. That goes for a
    // part of a table too, and shared borders stick out by half. The room is whole pixels, or the picture gets blurred.
    const isPart = own.display.startsWith('table-');
    const border = isPart && own.borderCollapse === 'collapse' ? Math.ceil(parseFloat(own.borderLeftWidth) / 2) : 0;
    const copyWidth = ownWidth + (isPart || (own.display === 'inline' && !element.clientWidth) ? 1 + border : 0);
    const width = copyWidth * ratio(rect.width, ownWidth);
    const height = copyHeight * ratio(rect.height, copyHeight);
    return {
      style, anchor, left: rect.left, top: rect.top, width, height, copyWidth, copyHeight,
      zoom, outline: undefined, isEmpty: width < 1 || height < 1,
    };
  }

  // The picture is a box around the turned element, on whole pixels to keep it sharp.
  const left = Math.floor(rect.left);
  const top = Math.floor(rect.top);
  const width = Math.ceil(rect.right) - left;
  const height = Math.ceil(rect.bottom) - top;

  // Where the corners go, seen from the middle of the element.
  const zoom = zoomOf(element);
  const corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([x, y]) => {
    const corner = matrix.transformPoint({ x: (x * offsetWidth) / 2, y: (y * offsetHeight) / 2 });
    return [(corner.x / corner.w) * zoom, (corner.y / corner.w) * zoom];
  });
  const [x, y] = ([[rect.left - left, rect.width], [rect.top - top, rect.height]] as const).map(([start, size], axis) => {
    const places = corners.map((corner) => corner[axis]);
    const first = Math.min(...places);
    const scale = ratio(size, Math.max(...places) - first);
    return { start: start - first * scale, scale };
  });
  const outline = corners.map((corner) => ({ x: x.start + corner[0] * x.scale, y: y.start + corner[1] * y.scale }));
  // The percentages are of the copy's exact size.
  style.transform = `translate(${x.start / zoom}px, ${y.start / zoom}px) scale(${x.scale}, ${y.scale}) ${matrix} translate(-50%, -50%)`;
  style.transformOrigin = '0 0';
  style.transformBox = 'border-box';
  // No line of text to stand on. Browsers make a block of a float, or a table, or whatever is closest.
  if (own.display.startsWith('inline')) style.cssFloat = 'left';
  if (own.width === 'auto') style.width = 'max-content';
  // Without this, a shadow would be cut off by the edges of the picture.
  if (own.clipPath === 'none') style.clipPath = 'inset(0)';
  return {
    style, anchor, left, top, width, height, copyWidth: width / zoom, copyHeight: height / zoom,
    zoom, outline, isEmpty: Math.min(offsetWidth, offsetHeight, rect.width, rect.height) < 1,
  };
};

/**
 * Changes the copy that html-to-image makes of an element, without touching the page.
 *
 * It copies most elements with their own `cloneNode()`, then adds the styles and children.
 * This steps in for that one call, which follows before the page gets a turn. For the
 * others, such as an iframe, it never comes. So `caught` lists what to undo afterwards.
 * `change` can also return another element, to use instead of the copy.
 */
const onCopy = <T extends Element>(node: T, caught: Element[], change: (copy: T) => Element | void) => {
  caught.push(node);
  // The browser's own, or that of an earlier `onCopy`.
  const clone = node.cloneNode;
  node.cloneNode = (deep) => {
    Reflect.deleteProperty(node, 'cloneNode');
    const copy = clone.call(node, deep) as T;
    return change(copy) ?? copy;
  };
};

/**
 * Makes the copy of a text field start where its text is scrolled to. Nothing can go in there,
 * but it is only one line, so it can start further back.
 */
const keepTextInView = (field: HTMLInputElement, caught: Element[]) => {
  const { scrollLeft } = field;
  const { textIndent, fontSize } = getComputedStyle(field);
  onCopy(field, caught, (copy) => {
    // The last thing html-to-image does, after the styles.
    copy.setAttribute = (name, value) => {
      HTMLElement.prototype.setAttribute.call(copy, name, value);
      // It makes text a little smaller, which adds up over a long line.
      if (name === 'value') Object.assign(copy.style, { fontSize, textIndent: `calc(${textIndent} - ${Math.abs(scrollLeft)}px)` });
    };
  });
};

/**
 * The options of a scrolled list that are above the part in view, in WebKit. It draws the options
 * by itself, always from the first, so these have to be left out of the copy.
 */
const optionsAbove = (list: HTMLSelectElement) => {
  // Other browsers have a real box for each option, which can scroll like anything else.
  const options = [...list.querySelectorAll<HTMLElement>('option, optgroup')].filter((option) => !option.offsetHeight);
  const count = Math.round((list.scrollTop / list.scrollHeight) * options.length);
  // A group that is partly in view has to stay.
  return options.slice(0, count).filter((option) => !option.contains(options[count]));
};

let scrollCopies = 0;

/**
 * Makes the copy of a scrolled element start where the element is scrolled to.
 * Nothing can scroll a picture, but browsers go to a snap point by themselves. So the
 * copy gets one: a box as big as the part in view, where that part is.
 * What shouldn't be copied at all is added to `skipped`.
 */
const keepScroll = (node: Node, caught: Element[], skipped: Set<Node>) => {
  if (!(node instanceof HTMLElement) || hasWindowScroll(node)) return;
  const { scrollLeft, scrollTop, clientWidth, clientHeight, offsetWidth, offsetHeight } = node;
  const own = getComputedStyle(node);
  const isScrolled = scrollLeft !== 0 || scrollTop !== 0;
  const isTextarea = node instanceof HTMLTextAreaElement;
  const isField = node instanceof HTMLInputElement;
  if (!isScrolled && (isTextarea || isField || !/auto|scroll/.test(own.overflow))) return;
  if (isField) return keepTextInView(node, caught);
  if (node instanceof HTMLSelectElement) optionsAbove(node).forEach((option) => skipped.add(option));
  const barWidth = offsetWidth - clientWidth - parseFloat(own.borderLeftWidth) - parseFloat(own.borderRightWidth);
  const barHeight = offsetHeight - clientHeight - parseFloat(own.borderTopWidth) - parseFloat(own.borderBottomWidth);

  const addScroll = (copy: HTMLElement) => {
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
  };

  if (!isTextarea) return onCopy(node, caught, addScroll);
  // Nothing but text can go in a <textarea>, so its copy is a <div>. It gets the same styles.
  onCopy(node, caught, () => {
    const copy = document.createElement('div');
    // The last thing html-to-image does is fill in the text. It would take it for HTML here.
    Object.defineProperty(copy, 'innerHTML', {
      set: () => {
        copy.textContent = node.value;
        copy.style.fontSize = own.fontSize;
        addScroll(copy);
      },
    });
    return copy;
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
 * True when the browser can't read back how it writes rounded corners itself. The picture is made of written
 * styles, so its corners would be square. WebKit writes them together with their shape: `corner: superellipse(1) 20px`.
 */
const losesCorners = () => {
  const { style } = document.createElement('p');
  style.cssText = 'border-radius: 1px; corner-shape: round';
  const written = style.cssText;
  style.cssText = written;
  return !style.borderRadius;
};

/** Makes the browser write the corners in a finished copy, and their shape, in a way that it can read back. */
const keepCorners = (copy: Element) => {
  for (const { style } of [copy, ...copy.querySelectorAll('*')] as HTMLElement[]) {
    // Styles are only written as one when all of them are important, or none.
    style?.setProperty('corner-shape', style.getPropertyValue('corner-shape'), 'important');
  }
};

/**
 * Puts an empty block above the copy in a finished picture. A margin inside the element can stick out of it.
 * On the page that is room around it, but in the picture it would push the copy down. Margins that touch
 * count as one: the biggest plus the most negative. With those of this block that is always 0.
 */
const holdInPlace = (svg: string) =>
  putFirst(svg, '<div xmlns="http://www.w3.org/1999/xhtml" style="all:initial;display:block;margin:1e6px 0 -1e6px"></div>');

/** A part of a table gets a table around it in the picture. In that one, its cells have to share their borders too. */
const shareBorders = (svg: string, element: Element) =>
  svg.replace('foreignObject', `$&${encodeURIComponent(` style="border-collapse:${getComputedStyle(element).borderCollapse}"`)}`);

/** The longest side a canvas can have in every browser, in device pixels. */
const MAX_CANVAS_SIDE = 16384;

/** Draws the picture on a canvas of this size, or smaller if browsers can't make one that big. */
const draw = async (svg: string, width: number, height: number) => {
  const image = await loadImage(svg);
  await imagesLoaded(svg);
  await image.decode();
  const nextFrame = new Promise(requestAnimationFrame);
  const fit = Math.min(1, MAX_CANVAS_SIDE / Math.max(width, height));
  const canvas = document.createElement('canvas');
  // Browsers round these down. Without the bit extra, 1129 can become 1128, as computers count in fractions of two.
  canvas.width = width * fit + 1e-6;
  canvas.height = height * fit + 1e-6;
  const bitmap = await toBitmap(image, canvas.width, canvas.height);
  await nextFrame;
  // Moved into the canvas, not copied: for a whole page that would take a lot of memory.
  if (bitmap) canvas.getContext('bitmaprenderer')!.transferFromImageBitmap(bitmap);
  else canvas.getContext('2d')!.drawImage(image, 0, 0, canvas.width, canvas.height);
  return canvas;
};

/** Takes a high-fidelity picture of an element, without what is open in it, on a canvas with `dpr` pixels per CSS pixel. */
const takePicture = async (element: Target, picture: ReturnType<typeof measure>, dpr: number) => {
  const caught: Element[] = [];
  const skipped = new Set<Node>();
  const keepSvgs = keepParts(element);
  // For when the copy is finished: html-to-image writes the styles last.
  const margins: Array<[copy: HTMLElement, margins: number[]]> = [];
  const moved: Array<[copy: HTMLElement, place: Partial<CSSStyleDeclaration>]> = [];
  const limit = new AbortController();
  const images = createImages(limit.signal);
  // The copy that each video and canvas goes in.
  const places = new Map<Node, Element>();
  const zoom = picture.zoom * layoutZoom(element);
  const textStyles = createTextStyles(zoom);
  const placeholders = createPlaceholders();
  const sizes = (['width', 'height', 'minWidth', 'maxWidth'] as const).map((name) => [name, exactSize(picture.style[name]!, zoom)]);
  const beforeCopy = (node: Node) => {
    // Chrome doesn't show it, and doesn't tell. Nothing runs scripts in a picture, so there it would be text.
    if ((node as Element).localName === 'noscript') return false;
    // Not in an iframe: what is open there can't get out of it.
    if (node !== element && node instanceof Element && isOnTop(node)) return false;
    // First, so the others get the copy that is really used.
    if (node.nodeType === 1 && hasBadName(node as Element)) onCopy(node as Element, caught, rename);
    const place = placeOf(node, element, picture);
    const keepPlace = (copy: Element) => void (place && moved.push([copy as HTMLElement, place]));
    if (isMedia(node)) {
      const image = toImage(node, images);
      keepPlace(image);
      // Everything before it is in there already.
      places.get(node)?.append(image);
      return false;
    }
    // First, while the copy of an <svg> has the same shapes in it.
    if (isReturning(node)) onCopy(copiedFrom(node), caught, (copy) => void moved.push(...looksOf(node, copy)));
    const inside = mediaIn(node as Element);
    if (inside.length) onCopy(copiedFrom(node as Element), caught, (copy) => inside.forEach((one) => places.set(one, copy)));
    marginsIn(node).forEach(([box, found]) => onCopy(box, caught, (copy) => void margins.push([copy as HTMLElement, found])));
    keepScroll(node, caught, skipped);
    keepSvgs(node, caught);
    if (hasChoice(node)) onCopy(node, caught, (copy) => keepChoice(node, copy));
    if (showsPlaceholder(node)) onCopy(node, caught, (copy) => placeholders.keep(node, copy));
    // Last, so these get the copy that is really used.
    if (node.nodeType === 1) {
      const styles = textStyles(node as Element);
      onCopy(copiedFrom(node as Element), caught, (copy) => void moved.push([copy as HTMLElement, styles]));
    }
    if (place) onCopy(copiedFrom(node as Element), caught, keepPlace);
    return !skipped.has(node);
  };
  // When the element itself is a video or a canvas, its image is what gets copied.
  const media = isMedia(element) && element;
  const source = media ? toImage(media, images) : element;
  if (!media) beforeCopy(element);
  // Last as well.
  let copy!: HTMLElement;
  onCopy(copiedFrom(source), caught, (made) => void (copy = made as HTMLElement));
  const svg = await toSvg(source as HTMLElement, {
    // Called for everything inside the element, right before it is copied.
    filter: beforeCopy,
    width: picture.copyWidth * zoom,
    height: picture.copyHeight * zoom,
    get style() {
      // The last thing that html-to-image looks at, right before it writes out the copy.
      cleanUp(copy);
      return { ...picture.style, ...Object.fromEntries(sizes), zoom: String(zoom) };
    },
    // Not to pass any fonts: html-to-image looks here when the copy is finished, right before it would
    // read the images in it. So that is when we do that.
    get fontEmbedCSS() {
      margins.splice(0).forEach(([copy, found]) => setMargins(copy, found));
      moved.forEach(([{ style }, place]) => Object.assign(style, place));
      // An image that isn't on the page has no styles, so its copy has none either.
      if (media) setStyles(copy, media);
      if (losesCorners()) keepCorners(copy);
      placeholders.addStyles(copy);
      readImages(copy, images);
      startLimit(limit);
      return undefined;
    },
    // It still reads fonts. It remembers those by address, and would leave out the part after `?`.
    includeQueryParams: true,
    fetchRequestInit: { signal: limit.signal },
    get imagePlaceholder() {
      // It would remember what came too late as blank. Then it just leaves out that font.
      if (limit.signal.aborted) throw limit.signal;
      return BLANK_IMAGE;
    },
  }).finally(() => caught.forEach((node) => Reflect.deleteProperty(node, 'cloneNode')));
  const withImages = await images.putIn(svg);
  return draw(shareBorders(holdInPlace(withImages), element), picture.width * dpr, picture.height * dpr);
};

/**
 * True when the element is in the browser's top layer: inside an open modal dialog,
 * popover or fullscreen element, or one itself. Those are above any z-index.
 * False when the browser has no popovers, as the canvas can't get up there then.
 */
const isInTopLayer = (element: Target, home: Element) => {
  // Stops where the canvas goes: if that is fullscreen, it holds the canvas already.
  for (let node: Element | null = element; node && node !== home; node = parentOf(node)) {
    if (isOnTop(node)) return true;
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

const TRANSITION = ['property', 'duration', 'timing-function', 'delay', 'behavior'].map((part) => `transition-${part}`);

/** The inline styles that hiding an element changes. A `transition` that isn't all there only has some of its parts. */
const keepStyles = ({ style }: Target, isSvg: boolean) =>
  ['opacity', 'pointer-events', ...(isSvg ? ['visibility'] : []), ...(style.transition ? ['transition'] : TRANSITION)].map(
    (name) => [name, style.getPropertyValue(name), style.getPropertyPriority(name)] as const
  );
const putBack = ({ style }: Target, styles: ReturnType<typeof keepStyles>) => styles.forEach((one) => style.setProperty(...one));

/** Gives an element inline styles that win from its animations, and from `!important` in a style sheet. */
const setImportant = ({ style }: Target, styles: Record<string, string>) => {
  for (const name in styles) style.setProperty(name, styles[name], 'important');
};

/** True when an animation of the page holds what a fade out changes. Then no transition starts, or one that never ends. */
const isFadedByPage = (element: Element) =>
  // Older browsers can't tell.
  element.getAnimations?.().some(
    (one) =>
      !('transitionProperty' in one) &&
      (one.effect as KeyframeEffect).getKeyframes().some((frame) => 'opacity' in frame || 'visibility' in frame)
  );

/**
 * Where an element that has been shattered and not put back yet keeps its run. Calling it adds
 * another `onComplete` to that run and returns its handle.
 *
 * It is on the element, under a key that every copy of this code finds: each entry can come with its
 * own, and a page can hold two versions. So don't change what is kept here, only add another key.
 */
const RUN = Symbol.for('domolition.run');
type Run = (onComplete?: () => void) => ShatterHandle;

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
 * import { shatter, melt } from 'domolition/effects';
 * const card = document.querySelector('#card');
 * const handle = shatter(card, { effect: melt });
 * await handle.gone;
 * card.remove(); // or handle.reset() to bring it back
 * ```
 */
export const shatter = (element: Target, config: ShatterConfig): ShatterHandle => {
  // The canvas can't go outside <html>. Everything on the page is in <body>, so breaking that looks the same.
  if (document.body && element === document.documentElement) return shatter(document.body, config);

  const {
    effect,
    shardCount = 150,
    rows = 10,
    cols = 8,
    onComplete,
    clearRubbleAfter,
    zIndex = 2147483000,
    reducedMotion = 'respect',
  } = config ?? ({} as Partial<ShatterConfig>);

  // Already being destroyed. Starting again would save the hidden styles as the
  // ones to restore, and take a picture of an element that can't be seen.
  const marked: Target & { [RUN]?: Run } = element;
  const join = marked[RUN];
  if (join) return join(onComplete);

  // Remember the inline styles and `inert` so reset() restores them exactly.
  const isSvg = element instanceof SVGElement;
  const isPage = element === document.body;
  const prevInert = !isSvg && element.inert;
  const prevStyles = keepStyles(element, isSvg);
  const hadStyle = element.hasAttribute('style');

  let engine: ShatterEngineInstance | null = null;
  let canvas: HTMLCanvasElement | null = null;
  let isHidden = false; // by hideElement(), so it has to come back
  let isReset = false; // the element is back to normal, by reset() or a failed capture
  let isFinished = false;
  let showParts = () => {};
  let fading: Animation | undefined;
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
    isHidden = true;
    // Can't be seen, so it shouldn't be focused or read out either. Only HTML has `inert`.
    setImportant(element, { transition, opacity: '0', 'pointer-events': 'none', ...(isSvg && { visibility: 'hidden' }) });
    if (!isSvg) element.inert = true;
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
    delete marked[RUN];
    clearTimeout(fadeTimer);
    removeCanvas();
    fading?.cancel();
    putBack(element, prevStyles);
    // Browsers only write an attribute when it is read, and can't take it off before that.
    if (!hadStyle && !element.getAttribute('style')) element.removeAttribute('style');
    if (!isSvg) element.inert = prevInert;
    showParts();
    if (isHidden) markReturning(element);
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
  marked[RUN] = (callback) => {
    addOnComplete(callback);
    return handle;
  };

  // Leaves the page as we found it.
  const fail = (error: unknown) => {
    restore();
    rejectGone(error);
    rejectFinished(error);
  };

  if (!isEffect(effect)) {
    const given = typeof effect === 'string' ? `'${effect}'` : String(effect);
    fail(new TypeError(`DOMolition: effect has to be an imported effect, such as melt from 'domolition/effects', not ${given}`));
    return handle;
  }

  if (isInsideSvg(element)) {
    fail(new TypeError(`DOMolition: can't destroy a <${element.localName}> inside an <svg>, only the whole <svg>`));
    return handle;
  }

  // Something open in the element can also have an effect of its own. That hides it already, and shows it again.
  const isPart = (node: Element) => !(RUN in node);

  // Accessibility: if the user opted out of motion, skip the animation. A short
  // opacity fade (no movement) makes it read as intentional rather than broken.
  // We still report completion so app state stays consistent.
  if (reducedMotion === 'respect' && prefersReducedMotion()) {
    const fade = `opacity ${REDUCED_MOTION_FADE_MS}ms ease`;
    if (isFadedByPage(element)) {
      // Another animation wins from it. The styles that would hide the element at once have to wait for the end.
      hideElement();
      putBack(element, prevStyles.filter(([name]) => /opacity|visibility/.test(name)));
      fading = fadeOut(element, REDUCED_MOTION_FADE_MS);
    } else {
      // `visibility` jumps at the end of its time, so the fade can be seen.
      hideElement(isSvg ? `${fade}, visibility ${REDUCED_MOTION_FADE_MS}ms` : fade);
    }
    showParts = hideParts(openIn(element).filter(isPart), REDUCED_MOTION_FADE_MS);
    fadeTimer = setTimeout(() => {
      if (isReset) return;
      if (fading) hideElement();
      finish();
    }, REDUCED_MOTION_FADE_MS);
    return handle;
  }

  (async () => {
    try {
      // 1. Capture: take a picture of the element.
      const dpr = window.devicePixelRatio || 1;
      const picture = measure(element);
      // Only what is open now. What the page opens later is new, and stays.
      const open = openIn(element).map((part) => ({ part, picture: measure(part, true) }));
      if (picture.isEmpty && !open.length) return finishWithoutEffect();
      // After reset() and another effect right away, two copies at once would get in each other's way.
      await undefined;
      if (isReset) return;
      const [elementCanvas, ...canvases] = await Promise.all([
        picture.isEmpty ? undefined : takePicture(element, picture, dpr),
        ...open.map(({ part, picture }) => takePicture(part, picture, dpr)),
      ]);
      if (isReset) return;

      // 2. The swap: hide the real element but keep it in the layout.
      const now = measure(element);
      const parts = open
        .map((one, index) => ({ ...one, canvas: canvases[index]! }))
        .filter(({ part }) => isOnTop(part) && isPart(part));
      let { left, top, width, height, outline } = now;
      if (picture.outline || outline || isPage) {
        // It can still be turning. Then the box around it changes, but its middle doesn't.
        ({ width, height, outline } = picture);
        left = picture.left + now.anchor.x - picture.anchor.x;
        top = picture.top + now.anchor.y - picture.anchor.y;
      }
      let shown: Picture | undefined;
      if (elementCanvas && !now.isEmpty) {
        shown = { sourceCanvas: elementCanvas, startX: left, startY: top, width, height, outlines: outline && [outline] };
      }
      if (parts.length) shown = addOpenParts(shown, parts, dpr, MAX_CANVAS_SIDE);
      if (!shown) return finishWithoutEffect();

      canvas = document.createElement('canvas');
      canvas.setAttribute('aria-hidden', 'true');
      canvas.dataset.domolition = effect.name;
      // Next to a hidden <body>, or it would be hidden too.
      const home = isPage ? document.documentElement : document.body;
      const inTopLayer = parts.length > 0 || isInTopLayer(element, home);
      Object.assign(canvas.style, {
        // Popovers come with a background and more.
        ...(inTopLayer && { all: 'initial' }),
        pointerEvents: 'none',
        zIndex: String(zIndex),
        // Or a zoomed page would zoom the picture once more.
        zoom: String(1 / zoomOf(home)),
      });
      // Rules of the page for all its canvases, or for everything on it, can't move the picture or change its size.
      setImportant(canvas, {
        position: 'fixed',
        top: '0',
        left: '0',
        width: '100vw',
        height: `${window.innerHeight}px`,
        'min-width': '0',
        'min-height': '0',
        'max-width': 'none',
        'max-height': 'none',
        margin: '0',
        border: '0',
        padding: '0',
        transform: 'none',
        // Or it would slide to its place.
        'transition-property': 'opacity',
      });
      // Not `100vh`: on phones that is the height without the address bar. Older browsers skip this.
      setImportant(canvas, { top: '100dvh', height: '100dvh' });
      home.appendChild(canvas);
      if (inTopLayer) showInTopLayer(canvas);
      const place = canvas.getBoundingClientRect();
      // Back the store with device pixels and draw in CSS pixels so pieces stay crisp on retina.
      canvas.width = Math.round(place.width * dpr);
      canvas.height = Math.round(place.height * dpr);
      const canvasWidth = canvas.width / dpr;
      const canvasHeight = canvas.height / dpr;
      setImportant(canvas, {
        // The size it really has, or it would be stretched.
        width: `${canvasWidth}px`,
        height: `${canvasHeight}px`,
        // In the corner of what is in view. Safari starts counting somewhere else when the page is pinched.
        left: `${-place.left}px`,
        // And always this far from the bottom of the window. The rubble lies there, and has to stay on it when the
        // address bar goes away or the phone is turned.
        top: `calc(100dvh - ${place.top}px)`,
      });
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('DOMolition: 2D canvas context unavailable');
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      hideElement();
      showParts = hideParts(parts.map(({ part }) => part));

      // 3. Simulation: hand the bitmap to the chosen engine.
      const create = effect.create as (options: ShatterOptions) => ShatterEngineInstance;
      engine = create({
        ...shown,
        shardCount,
        rows,
        cols,
        ctx,
        canvasWidth,
        canvasHeight,
        onGone: resolveGone,
        onComplete: (settled) => {
          if (isReset) return;
          if (effect.leavesNothing) {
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
