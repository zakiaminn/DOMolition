// Where a box is on the page, how big it is there, and what turns and scales it.

/** What `shatter()` can destroy: an HTML element, or a whole `<svg>`. */
export type Target = HTMLElement | SVGSVGElement;

/** The element around this one. Also out of slots and shadow roots: dialog components keep their <dialog> in there. */
export const parentOf = (node: Element): Element | null => {
  const root = node.getRootNode();
  return node.assignedSlot ?? node.parentElement ?? (root instanceof ShadowRoot ? root.host : null);
};

/** What turns, scales or mirrors the element itself. Without `translate`. */
const ownTransform = (node: Element) => {
  const { display, transform, scale, rotate } = getComputedStyle(node);
  // Does nothing to text in a line, but browsers do report it.
  if (display === 'inline' && !node.clientWidth) return new DOMMatrix();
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
  for (let node: Element | null = element; node; node = parentOf(node)) matrix = ownTransform(node).multiply(matrix);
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
