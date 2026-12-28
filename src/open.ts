// Browsers show open modal dialogs, popovers and fullscreen elements in front of the whole page. What is around
// them doesn't hide them, cut them off or turn them. So what is open in an element gets a picture of its own,
// which goes in front of the one of the element, and is hidden by itself.
import { cornersOf, type Point, type ShatterOptions } from './engines/shared';
import { hasTopLayer, ON_TOP } from './places';

/** What the engines break, and where it is in the window. */
export type Picture = Pick<ShatterOptions, 'sourceCanvas' | 'startX' | 'startY' | 'width' | 'height' | 'outlines'>;

/** Something that is open in an element. */
interface OpenPart {
  part: HTMLElement;
  /** Shows the window with only this part in it. */
  canvas: HTMLCanvasElement;
  /** The size of that, and where the part was in it. */
  picture: { width: number; height: number; anchor: Point };
}

/** Gives an element other styles until this is cancelled. Its own stay as they are, and none of its transitions start. */
const override = (element: Element, styles: Keyframe, duration = 0) =>
  element.animate(styles as PropertyIndexedKeyframes, { duration, easing: 'ease', fill: 'forwards' });

/** True when the first of two open parts is in front of the second. */
const isAbove = (one: Element, other: Element) => {
  // Browsers don't tell. But a part can only get its place from one that is behind it, and otherwise it goes far away.
  const far = '7777px';
  const tries = [
    override(other, { anchorName: '--domolition' }),
    override(one, { left: `anchor(--domolition left, ${far})`, right: 'auto', positionArea: 'none', positionAnchor: 'auto' }),
  ];
  const { left } = getComputedStyle(one);
  tries.forEach((animation) => animation.cancel());
  return left !== far;
};

/** How many shadow roots a node is in. */
const depthOf = (node: Node): number => {
  const root = node.getRootNode();
  return root instanceof ShadowRoot ? 1 + depthOf(root.host) : 0;
};

/** Everything that is open in an element, from back to front. */
export const openIn = (element: Element) => {
  const open: HTMLElement[] = [];
  const find = (root: ParentNode) => {
    for (const node of root.querySelectorAll<HTMLElement>('*')) {
      // It can be open and not on screen, in something that is hidden.
      if (node.matches(ON_TOP) && node.getClientRects().length) open.push(node);
      if (node.shadowRoot) find(node.shadowRoot);
    }
  };
  if (!hasTopLayer()) return open;
  if (element.shadowRoot) find(element.shadowRoot);
  find(element);
  return open.sort((a, b) => {
    const [isFirst, isSecond] = [isAbove(a, b), isAbove(b, a)];
    if (isFirst !== isSecond) return isFirst ? 1 : -1;
    // Older browsers can't tell, and say yes twice. Then it is the order on the page. Safari says no twice when the
    // one in front is outside the shadow root of the other. It doesn't know about two in different shadow roots.
    return isFirst ? 0 : depthOf(b) - depthOf(a);
  });
};

/** Hides open parts, at once or in this many milliseconds, and returns what brings them back. */
export const hideParts = (parts: HTMLElement[], duration = 0) => {
  const undo = parts.map((part) => {
    const { inert } = part;
    const hiding = override(part, { opacity: 0 }, duration);
    // A modal dialog doesn't take this over from what is around it.
    part.inert = true;
    const bringBack = () => {
      hiding.cancel();
      part.inert = inert;
      part.removeEventListener('beforetoggle', onToggle);
    };
    // When the page closes it and opens it again, it is new.
    const onToggle = (event: Event) => (event as ToggleEvent).newState === 'open' && bringBack();
    part.addEventListener('beforetoggle', onToggle);
    return bringBack;
  });
  return () => undo.forEach((bringBack) => bringBack());
};

/** The colour and filter of a dialog's backdrop, on what is drawn so far. */
const drawBackdrop = (ctx: CanvasRenderingContext2D, dialog: Element, scale: number) => {
  const { display, opacity, backgroundColor, backdropFilter } = getComputedStyle(dialog, '::backdrop');
  if (display === 'none') return;
  const { canvas } = ctx;
  ctx.save();
  ctx.resetTransform();
  // Not next to it: what can be seen of the page there has the real backdrop in front of it.
  ctx.globalCompositeOperation = 'source-atop';
  if (/\(/.test(backdropFilter)) {
    ctx.filter = backdropFilter.replace(/([\d.]+)px/g, (_, size) => `${size * scale}px`);
    ctx.drawImage(canvas, 0, 0);
    ctx.filter = 'none';
  }
  ctx.globalAlpha = Number(opacity);
  ctx.fillStyle = backgroundColor;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.restore();
};

/**
 * Puts what is open in an element in front of its picture, if it has one. An element without a size has none.
 * Something open can also be next to the element. Then the picture gets big enough for both.
 */
export const addOpenParts = (picture: Picture | undefined, parts: OpenPart[], dpr: number, longestSide: number): Picture | undefined => {
  // Everything that there is to see, in the window.
  const outlines = parts
    .map(({ part }) => part.getBoundingClientRect())
    .map(({ left, top, right, bottom }) => cornersOf(Math.max(0, left), Math.max(0, top), Math.min(innerWidth, right), Math.min(innerHeight, bottom)))
    .filter(([start, , end]) => start.x < end.x && start.y < end.y);
  if (picture) {
    const { startX, startY, width, height, outlines: own = [cornersOf(0, 0, width, height)] } = picture;
    outlines.push(...own.map((outline) => outline.map(({ x, y }) => ({ x: x + startX, y: y + startY }))));
  }
  if (!outlines.length) return;

  // On whole pixels, to keep it sharp.
  const [[startX, width], [startY, height]] = (['x', 'y'] as const).map((axis) => {
    const places = outlines.flat().map((corner) => corner[axis]);
    const start = Math.floor(Math.min(...places));
    return [start, Math.ceil(Math.max(...places)) - start];
  });

  const sourceCanvas = document.createElement('canvas');
  const scale = Math.min(dpr, longestSide / Math.max(width, height));
  sourceCanvas.width = width * scale;
  sourceCanvas.height = height * scale;
  const ctx = sourceCanvas.getContext('2d')!;
  ctx.scale(scale, scale);
  ctx.translate(-startX, -startY);
  if (picture) ctx.drawImage(picture.sourceCanvas, picture.startX, picture.startY, picture.width, picture.height);
  for (const { part, canvas, picture: { width, height, anchor } } of parts) {
    drawBackdrop(ctx, part, scale);
    // It can have moved since.
    const { left, top } = part.getBoundingClientRect();
    ctx.drawImage(canvas, left - anchor.x, top - anchor.y, width, height);
  }
  return {
    sourceCanvas, startX, startY, width, height,
    outlines: outlines.map((outline) => outline.map(({ x, y }) => ({ x: x - startX, y: y - startY }))),
  };
};
