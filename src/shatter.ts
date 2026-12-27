import { toSvg } from 'html-to-image';
import { isEffect, type Effect, type ShatterEngineInstance, type ShatterOptions } from './engines/shared';
import {
  BLANK_IMAGE, createImages, decodeAtOnce, hasChoice, imagesLoaded, isLoading, isPoster, keepChoice, loadImage, putFirst,
  readImages, startLimit, toBitmap,
} from './images';
import { marginsIn, setMargins } from './margins';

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

/** The element around this one. Also out of slots and shadow roots: dialog components keep their <dialog> in there. */
const parentOf = (node: Element): Element | null => {
  const root = node.getRootNode();
  return node.assignedSlot ?? node.parentElement ?? (root instanceof ShadowRoot ? root.host : null);
};

/** Everything that turns, scales or mirrors the element on screen, from itself up to the page. Not where it is. */
const transformOnScreen = (element: Element) => {
  let matrix = new DOMMatrix();
  for (let node: Element | null = element; node; node = parentOf(node)) {
    const { display, transform, scale, rotate } = getComputedStyle(node);
    // Does nothing to text in a line, but browsers do report it.
    if (display === 'inline' && !node.clientWidth) continue;
    matrix = new DOMMatrix(transform).multiply(matrix);
    // Older browsers don't have these two properties.
    if (scale && scale !== 'none') {
      const [x, y = x] = scale.split(' ').map(Number);
      matrix = new DOMMatrix().scale(x, y).multiply(matrix);
    }
    if (rotate && rotate !== 'none') {
      // `30deg`, `x 30deg` or `1 1 0 30deg`.
      const [angle, ...axis] = rotate.split(' ').reverse();
      const turn = axis.length === 3 ? `3d(${axis.reverse()},${angle})` : `${(axis[0] ?? 'z').toUpperCase()}(${angle})`;
      matrix = new DOMMatrix(`rotate${turn}`).multiply(matrix);
    }
  }
  matrix.m41 = matrix.m42 = matrix.m43 = 0;
  return matrix;
};

/** True when a transform rotates or skews, and not only scales and mirrors. */
const isTurned = ({ m12, m13, m21, m23 }: DOMMatrix) => [m12, m13, m21, m23].some((value) => Math.abs(value) > 1e-6);

/** What `shatter()` can destroy: an HTML element, or a whole `<svg>`. */
export type Target = HTMLElement | SVGSVGElement;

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
 * How to take the picture: where it goes on screen, the room its copy needs, and style overrides
 * for the copy. The copy has to sit at the top left of its own picture, so anything that moves
 * the element around the page (margin, offsets, translation) is dropped, or it would slide out
 * of frame. Rotation and mirroring stay: they are part of how the element looks.
 */
const measure = (element: Target) => {
  const own = getComputedStyle(element);
  const [offsetWidth, offsetHeight] = layoutSize(element, own);
  const rect = element.getBoundingClientRect();
  const matrix = transformOnScreen(element);
  const middle = { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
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
  };
  // Still positioned, so absolutely positioned children keep their anchor.
  if (own.position !== 'static') style.position = 'relative';
  // Or it would stand on a line of text, with room above it.
  if (element instanceof SVGElement) style.display = 'block';
  // Margins never stick out of a float, and nothing else in it changes.
  if (keepsMarginsInside(element, own)) style.cssFloat = 'left';

  if (!isTurned(matrix)) {
    const [x, y, z] = [matrix.m11, matrix.m22, matrix.m33].map((value) => (value < 0 ? -1 : 1));
    if (own.transform !== 'none' || x < 0 || y < 0) {
      style.transform = new DOMMatrix().scale(x, y, z).toString();
      style.transformOrigin = 'center';
    }
    const width = offsetWidth * ratio(rect.width, offsetWidth);
    const height = offsetHeight * ratio(rect.height, offsetHeight);
    return {
      style, middle, left: rect.left, top: rect.top, width, height, copyWidth: offsetWidth, copyHeight: offsetHeight,
      outline: undefined, isEmpty: width < 1 || height < 1,
    };
  }

  // The picture is a box around the turned element, on whole pixels to keep it sharp.
  const left = Math.floor(rect.left);
  const top = Math.floor(rect.top);
  const width = Math.ceil(rect.right) - left;
  const height = Math.ceil(rect.bottom) - top;

  // Where the corners go, seen from the middle of the element.
  const corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([x, y]) => {
    const corner = matrix.transformPoint({ x: (x * offsetWidth) / 2, y: (y * offsetHeight) / 2 });
    return [corner.x / corner.w, corner.y / corner.w];
  });
  const [x, y] = ([[rect.left - left, rect.width], [rect.top - top, rect.height]] as const).map(([start, size], axis) => {
    const places = corners.map((corner) => corner[axis]);
    const first = Math.min(...places);
    const scale = ratio(size, Math.max(...places) - first);
    return { start: start - first * scale, scale };
  });
  const outline = corners.map((corner) => ({ x: x.start + corner[0] * x.scale, y: y.start + corner[1] * y.scale }));
  // The percentages are of the copy's exact size.
  style.transform = `translate(${x.start}px, ${y.start}px) scale(${x.scale}, ${y.scale}) ${matrix} translate(-50%, -50%)`;
  style.transformOrigin = '0 0';
  style.transformBox = 'border-box';
  // No line of text to stand on. Browsers make a block of a float, or a table, or whatever is closest.
  if (own.display.startsWith('inline')) style.cssFloat = 'left';
  if (own.width === 'auto') style.width = 'max-content';
  // Without this, a shadow would be cut off by the edges of the picture.
  if (own.clipPath === 'none') style.clipPath = 'inset(0)';
  return {
    style, middle, left, top, width, height, copyWidth: width, copyHeight: height,
    outline, isEmpty: Math.min(offsetWidth, offsetHeight, rect.width, rect.height) < 1,
  };
};

/**
 * Changes the copy that html-to-image makes of an element, without touching the page.
 *
 * It copies most elements with their own `cloneNode()`, then adds the styles and children.
 * This steps in for that one call, which follows before the page gets a turn. For the
 * others, such as a canvas, it never comes. So `caught` lists what to undo afterwards.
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

/** Makes the copy of a video with another poster. html-to-image asks for it once. */
const changePoster = (video: HTMLVideoElement, caught: Element[], poster: string) => {
  caught.push(video);
  const get = () => {
    Reflect.deleteProperty(video, 'poster');
    return poster;
  };
  Object.defineProperty(video, 'poster', { get, configurable: true });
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
  if (!(node instanceof HTMLElement)) return;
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
  canvas.width = width * fit;
  canvas.height = height * fit;
  const bitmap = await toBitmap(image, canvas.width, canvas.height);
  await nextFrame;
  // Moved into the canvas, not copied: for a whole page that would take a lot of memory.
  if (bitmap) canvas.getContext('bitmaprenderer')!.transferFromImageBitmap(bitmap);
  else canvas.getContext('2d')!.drawImage(image, 0, 0, canvas.width, canvas.height);
  return canvas;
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
    delete marked[RUN];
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
      const skipped = new Set<Node>();
      const keepSvgs = keepParts(element);
      // For when the copy is finished: html-to-image writes the styles last.
      const margins: Array<[copy: HTMLElement, margins: number[]]> = [];
      const images = createImages();
      const limit = new AbortController();
      let placeholder = BLANK_IMAGE;
      const beforeCopy = (node: Node) => {
        marginsIn(node).forEach(([box, found]) => onCopy(box, caught, (copy) => void margins.push([copy as HTMLElement, found])));
        keepScroll(node, caught, skipped);
        keepSvgs(node, caught);
        if (hasChoice(node) || isLoading(node)) onCopy(node, caught, (copy) => keepChoice(node, copy));
        // The mark is also the placeholder: a page's security policy can forbid to read `data:` addresses.
        if (isPoster(node)) changePoster(node, caught, (placeholder = images.markFor(node.poster)));
        return !skipped.has(node);
      };
      beforeCopy(element);
      // Last, so it gets the copy that is really used. The one of an iframe is made of the <body> in it.
      let copy: Element | undefined;
      const { localName, contentDocument } = element as Element as HTMLIFrameElement;
      onCopy((localName === 'iframe' && contentDocument?.body) || element, caught, (made) => void (copy = made));
      const svg = await toSvg(element as HTMLElement, {
        // Called for everything inside the element, right before it is copied.
        filter: beforeCopy,
        width: picture.copyWidth,
        height: picture.copyHeight,
        style: picture.style,
        // Not to pass any fonts: html-to-image looks here when the copy is finished, right before it would
        // read the images in it. So that is when we do that.
        get fontEmbedCSS() {
          margins.splice(0).forEach(([copy, found]) => setMargins(copy, found));
          if (losesCorners()) {
            if (copy) keepCorners(copy);
            // A canvas or a video, copied in another way (see `onCopy`). Without their shape, the corners are round.
            else Object.assign(picture.style, { cornerShape: '' });
          }
          if (copy) readImages(copy, images);
          placeholder = BLANK_IMAGE;
          startLimit(limit);
          return undefined;
        },
        // It still reads fonts. It remembers those by address, and would leave out the part after `?`.
        includeQueryParams: true,
        fetchRequestInit: { signal: limit.signal },
        get imagePlaceholder() {
          // It would remember what came too late as blank. Then it just leaves out that font.
          if (limit.signal.aborted) throw limit.signal.reason;
          return placeholder;
        },
        onImageErrorHandler: (event) => {
          if (event instanceof Event && event.target instanceof HTMLImageElement) event.target.src = BLANK_IMAGE;
        },
      }).finally(() => {
        for (const node of caught) ['cloneNode', 'poster'].forEach((name) => Reflect.deleteProperty(node, name));
      });
      const withImages = await images.putIn(copy ? svg : decodeAtOnce(svg), limit.signal);
      // Nothing left to read, so this only stops the clock.
      limit.abort();
      const sourceCanvas = await draw(holdInPlace(withImages), picture.width * dpr, picture.height * dpr);
      if (isReset) return;

      // 2. The swap: hide the real element but keep it in the layout.
      const now = measure(element);
      if (now.isEmpty) return finishWithoutEffect();
      let { left, top, width, height, outline } = now;
      if (picture.outline || outline) {
        // It can still be turning. Then the box around it changes, but its middle doesn't.
        ({ width, height, outline } = picture);
        left = picture.left + now.middle.x - picture.middle.x;
        top = picture.top + now.middle.y - picture.middle.y;
      }
      const canvasWidth = window.innerWidth;
      const canvasHeight = window.innerHeight;

      canvas = document.createElement('canvas');
      canvas.setAttribute('aria-hidden', 'true');
      canvas.dataset.domolition = effect.name;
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
      const create = effect.create as (options: ShatterOptions) => ShatterEngineInstance;
      engine = create({
        width,
        height,
        shardCount,
        rows,
        cols,
        sourceCanvas,
        ctx,
        startX: left,
        startY: top,
        canvasWidth,
        canvasHeight,
        outline,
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
