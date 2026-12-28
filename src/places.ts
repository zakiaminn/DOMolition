// In the picture there is nothing around the element, and nothing is scrolled. So a part that gets its place from
// the screen, or from a box around the element, would end up somewhere else. This gives its copy the place it has.

/** What `shatter()` can destroy: an HTML element, or a whole `<svg>`. */
export type Target = HTMLElement | SVGSVGElement;

/** The element around this one. Also out of slots and shadow roots: dialog components keep their <dialog> in there. */
export const parentOf = (node: Element): Element | null => {
  const root = node.getRootNode();
  return node.assignedSlot ?? node.parentElement ?? (root instanceof ShadowRoot ? root.host : null);
};

/** What browsers show in front of the whole page, whatever is around it. */
export const ON_TOP = ':modal, :popover-open, :fullscreen';
let hasPopovers: boolean | undefined;
/** False when the browser has no popovers. Then the canvas can't get up there. */
export const hasTopLayer = () => (hasPopovers ??= !!window.CSS?.supports?.('selector(:popover-open)'));
export const isOnTop = (node: Element) => hasTopLayer() && node.matches(ON_TOP);

/** What turns, scales or mirrors the element itself. Without `translate`. */
const ownTransform = (node: Element) => {
  const { display, transform, scale, rotate } = getComputedStyle(node);
  // Does nothing to text in a line, or to an element without a box, but browsers do report it.
  if (/^(inline|contents)$/.test(display) && !node.clientWidth) return new DOMMatrix();
  let matrix = new DOMMatrix(transform);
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
  return matrix;
};

/** Everything that turns, scales or mirrors the element on screen, from itself up to the page. Not where it is. */
export const transformOnScreen = (element: Element) => {
  let matrix = new DOMMatrix();
  // What is around an open dialog doesn't turn it.
  for (let node: Element | null = element; node; node = isOnTop(node) ? null : parentOf(node)) {
    matrix = ownTransform(node).multiply(matrix);
  }
  matrix.m41 = matrix.m42 = matrix.m43 = 0;
  return matrix;
};

/** True when a transform rotates or skews, and not only scales and mirrors. */
export const isTurned = ({ m12, m13, m21, m23 }: DOMMatrix) =>
  [m12, m13, m21, m23].some((value) => Math.abs(value) > 1e-6);

/** The size in the layout. An `<svg>` has no `offsetWidth`, but no scrollbars either. */
export const layoutSize = (element: Target) => {
  if (!(element instanceof SVGElement)) return [element.offsetWidth, element.offsetHeight];
  if (!element.getClientRects().length) return [0, 0];
  const { borderLeftWidth, borderRightWidth, borderTopWidth, borderBottomWidth } = getComputedStyle(element);
  return [
    element.clientWidth + parseFloat(borderLeftWidth) + parseFloat(borderRightWidth),
    element.clientHeight + parseFloat(borderTopWidth) + parseFloat(borderBottomWidth),
  ];
};

type Styles = Partial<CSSStyleDeclaration>;

/** How much an element is zoomed, with everything around it. Not every browser has `currentCSSZoom` for that. */
export const zoomOf = (element: Element) => {
  let zoom = 1;
  for (let node: Element | null = element; node; node = parentOf(node)) zoom *= parseFloat(getComputedStyle(node).zoom) || 1;
  return zoom;
};

/** True when fixed or absolute parts in this box get their place from it. `changed` is what its copy has instead. */
const isAnchor = (node: Element, isFixed: boolean, changed: Styles = {}) => {
  const own = getComputedStyle(node);
  const { display, position, willChange, contain, transformStyle, contentVisibility } = own;
  const isSet = (name: keyof Styles) => !/^(none)?$/.test(String(changed[name] ?? own[name] ?? ''));
  if (display === 'contents') return false;
  if ((!isFixed && position !== 'static') || isSet('filter') || isSet('backdropFilter') || /filter/.test(willChange)) return true;
  // The rest does nothing to text in a line.
  if (display === 'inline' && !node.clientWidth) return false;
  return (
    (['transform', 'translate', 'rotate', 'scale', 'perspective'] as const).some(isSet) ||
    /transform|translate|rotate|scale|perspective|contain|position|offset/.test(willChange) ||
    /strict|content|layout|paint/.test(contain) ||
    transformStyle === 'preserve-3d' ||
    contentVisibility === 'auto'
  );
};

/** The middle of a box on screen, everything that turns or scales it, and its size without that. */
const boxOf = (node: Element) => {
  const { left, top, width, height } = node.getBoundingClientRect();
  const matrix = transformOnScreen(node);
  const { m11, m12, m21, m22 } = matrix;
  const size = isTurned(matrix)
    ? layoutSize(node as Target).map((side) => side * zoomOf(node))
    : [width / Math.abs(m11), height / Math.abs(m22)];
  return { x: left + width / 2, y: top + height / 2, size, matrix: new DOMMatrix([m11, m12, m21, m22, 0, 0]) };
};

/** From places in an element, before anything zooms, scales or turns it, to places in the window. */
export const toWindow = (node: Element) => {
  const { x, y, size: [width, height], matrix } = boxOf(node);
  return new DOMMatrix().translate(x, y).multiply(matrix).translate(-width / 2, -height / 2).scale(zoomOf(node));
};

/**
 * True for `<body>`, unless it scrolls by itself. Browsers use its `overflow` for the window then, and on a page
 * without a doctype it gives the scroll position of the window.
 */
export const hasWindowScroll = (node: Node) =>
  node === document.body && [document.documentElement, document.body].some((one) => getComputedStyle(one).overflow === 'visible');

const scrollOf = (node: Element) => (hasWindowScroll(node) ? [0, 0] : [node.scrollLeft, node.scrollTop]);

/** How far a part is from the top left of a box around it, without its own transform. */
const placeIn = (box: Element, part: Element) => {
  const outer = boxOf(box);
  const { x, y, size } = boxOf(part);
  const zoom = zoomOf(part);
  const { transformOrigin, translate = '' } = getComputedStyle(part);
  const middle = outer.matrix.inverse().transformPoint({ x: x - outer.x, y: y - outer.y });
  // Where its own transform puts the middle of the part, seen from the point that it turns around.
  const origin = transformOrigin.split(' ').map((value) => parseFloat(value) * zoom);
  const own = ownTransform(part);
  own.m41 *= zoom;
  own.m42 *= zoom;
  const turned = own.transformPoint({ x: size[0] / 2 - origin[0], y: size[1] / 2 - origin[1] });
  const moved = translate.split(' ').map((value, axis) => (parseFloat(value) || 0) * (value.endsWith('%') ? size[axis] / 100 : zoom));
  return [
    outer.size[0] / 2 + middle.x - origin[0] - turned.x - moved[0],
    outer.size[1] / 2 + middle.y - origin[1] - turned.y - (moved[1] ?? 0),
  ];
};

/** The styles that put the copy of a part where the part is on screen, if it needs any. */
export const placeOf = (
  part: Node,
  element: Element,
  { style, copyWidth, copyHeight }: { style: Styles; copyWidth: number; copyHeight: number }
): Styles | undefined => {
  // Not in an iframe: the copy of that has its own size, and what is in it stays in there.
  if (part === element || !(part instanceof Element)) return;
  const { position } = getComputedStyle(part);
  const inset = (...sides: number[]) => sides.map((side) => `${side / zoomOf(part)}px`).join(' ');
  let node: Element = part;

  if (position === 'sticky') {
    // Where it would be without sticking can't be measured. But with the place it has now on all four sides,
    // it sticks right there in the picture. Browsers leave out transforms around it for that, so we do too.
    let [x, y] = [0, 0];
    let inner = node;
    while (node !== element) {
      node = parentOf(node)!;
      const { overflow, translate = 'none' } = getComputedStyle(node);
      // It sticks to this box, also in the picture.
      if (!/visible|clip/.test(overflow) && !hasWindowScroll(node)) return;
      if (node !== element && translate === 'none' && ownTransform(node).isIdentity) continue;
      const place = placeIn(node, inner);
      [x, y, inner] = [x + place[0], y + place[1], node];
    }
    const [width, height] = boxOf(part).size;
    const zoom = zoomOf(element);
    const rules: Styles = { inset: inset(y, copyWidth * zoom - x - width, copyHeight * zoom - y - height, x) };
    // Its margins have to fit in the box around it as well. The size that was copied for an automatic margin
    // is all the room there was, and would leave it none to move.
    for (const side of ['margin-top', 'margin-right', 'margin-bottom', 'margin-left']) {
      const margin = part.computedStyleMap?.().get(side);
      if (margin) rules[side as 'margin'] = String(margin);
    }
    return rules;
  }

  if (!/fixed|absolute/.test(position)) return;
  let isFixed = position === 'fixed';
  let isMoved = false;
  let isInAnchor = false;
  while (node !== element && !isInAnchor) {
    node = parentOf(node)!;
    // The copy of a scrolled box is an anchor for absolute parts (see `keepScroll`), but not for fixed ones.
    if (!isFixed && scrollOf(node).some(Boolean) && !isAnchor(node, false)) isFixed = isMoved = true;
    isInAnchor = isAnchor(node, isFixed, node === element ? style : {});
  }
  // It has the same anchor in the picture.
  if (isInAnchor && !isMoved && isAnchor(node, isFixed)) return;
  let [x, y] = placeIn(node, part);
  if (isInAnchor) {
    const [left, top] = scrollOf(node);
    x += (left - node.clientLeft) * zoomOf(node);
    y += (top - node.clientTop) * zoomOf(node);
  }
  return {
    position: isFixed ? 'fixed' : 'absolute',
    inset: `${inset(y)} auto auto ${inset(x)}`,
    positionArea: 'none',
    // The size is in pixels already. These could be a part of the screen, or of the box around it.
    margin: '0',
    minWidth: '0',
    minHeight: '0',
    maxWidth: 'none',
    maxHeight: 'none',
  };
};
