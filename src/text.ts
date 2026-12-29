// html-to-image makes all text a little smaller, so that lines that just fit don't wrap in the picture. But then other
// lines break in another place. At its real size, text breaks where it does on the page if the browser lays out the
// picture in the same way: with the same zoom, and with sizes that are exactly the same.
import { isWebKit } from './images';
import { contentOf } from './margins';
import { isTurned, transformOnScreen } from './places';

const isInline = ({ display }: CSSStyleDeclaration) => /^(inline|contents)$/.test(display);

/** How wide the first letters of the first texts in it are on screen. */
const lettersIn = (root: Element) => {
  const widths: number[] = [];
  const range = document.createRange();
  const texts = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  while (widths.length < 100 && texts.nextNode()) {
    const text = texts.currentNode as Text;
    const start = text.data.search(/\S/);
    for (let i = start; i >= 0 && i < Math.min(text.length, start + 10); i++) {
      range.setStart(text, i);
      range.setEnd(text, i + 1);
      const { width } = range.getBoundingClientRect();
      if (width) widths.push(width);
      // It can't be seen.
      else if (i === start) break;
    }
  }
  return widths;
};

/**
 * How much bigger than a CSS pixel the browser makes one in the layout. Chrome lays out a page in pixels of the
 * screen, with everything on whole 64ths of those, but not a picture. Safari and Firefox don't, and nor does Chrome
 * when a developer tool pretends to have another screen. No browser tells, but letters show it.
 */
export const layoutZoom = (element: Element) => {
  const dpr = window.devicePixelRatio || 1;
  // In Safari, letters can have any width.
  if (dpr === 1 || isWebKit()) return 1;
  const isWhole = (width: number, zoom: number) => Math.abs(width * zoom * 64 - Math.round(width * zoom * 64)) < 0.02;
  // When the element is scaled, its letters don't show it, but others on the page do.
  return [element, document.body].some((root) => {
    const widths = lettersIn(root).filter((width) => !isWhole(width, 1));
    return widths.filter((width) => isWhole(width, dpr)).length > widths.length / 2;
  }) ? dpr : 1;
};

/** Where everything on the lines of a box is, piece by piece: its text, and whole images, buttons and the like. */
const piecesIn = (box: Element, range: Range): DOMRect[] =>
  contentOf(box).flatMap((node) => {
    // Not `instanceof`: what is in an iframe has its own classes.
    if (node.nodeType === 3) {
      range.selectNodeContents(node);
      return [...range.getClientRects()];
    }
    if (node.nodeType !== 1) return [];
    const part = node as Element;
    const style = getComputedStyle(part);
    if (style.display === 'contents') return piecesIn(part, range);
    return isOutside(style) ? [] : [...part.getClientRects()];
  });

/** True for something that doesn't stand on a line with the rest. */
const isOutside = ({ float, position }: CSSStyleDeclaration) => float !== 'none' || /absolute|fixed/.test(position);

/** True when a box has text from the style sheet. No browser tells where that is. */
const hasStyledText = (box: Element) =>
  ['::before', '::after'].some((name) => {
    const style = getComputedStyle(box, name);
    return !/^(none|normal)$/.test(style.content) && !isOutside(style);
  });

/** True when everything in a box is on one line, so nothing in it wraps. */
const isOneLine = (box: Element, { writingMode }: CSSStyleDeclaration, range: Range) => {
  const pieces = piecesIn(box, range)
    .filter(({ width, height }) => width && height)
    .map(({ left, right, top, bottom }) =>
      writingMode.startsWith('horizontal') ? { left, right, top, bottom } : { left: top, right: bottom, top: left, bottom: right },
    );
  if (!pieces.length) return false;
  pieces.sort((one, other) => one.left - other.left);
  // With a small line-height the letters of two lines overlap, but the middle of one line isn't in the other.
  const { top, bottom } = pieces.reduce((one, other) => (other.bottom - other.top > one.bottom - one.top ? other : one));
  return (
    pieces.every(
      (piece, i) =>
        (!i || piece.left > pieces[i - 1].right - 1) &&
        Math.abs(piece.top + piece.bottom - top - bottom) < bottom - top,
    ) && (pieces.length < 2 || !isTurned(transformOnScreen(box))) && !hasStyledText(box)
  );
};

/** Finds the styles that make the text in a copy as big as on the page, with its lines where they are there. */
export const createTextStyles = (zoom: number) => {
  const onOneLine = new Set<Element | null>();
  // Only one: with every change in the document, browsers go through all the ranges that there are.
  const range = document.createRange();
  return (node: Element) => {
    const own = getComputedStyle(node);
    const { fontSize, width, height, whiteSpace } = own;
    const styles: Partial<CSSStyleDeclaration> = { fontSize, width: exactSize(width, zoom), height: exactSize(height, zoom) };
    // A row that stands alone in the picture gets a table of its own, and that would make its cells narrower.
    if (own.display === 'table-cell') styles.minWidth = styles.width;
    if (isInline(own) ? onOneLine.has(node.parentElement) : isOneLine(node, own, range)) {
      onOneLine.add(node);
      if (whiteSpace === 'normal') styles.whiteSpace = 'nowrap';
    }
    return styles;
  };
};

/**
 * Browsers round sizes when they write them, and then down to a whole 64th when they read them. That could make a box
 * a 64th too narrow for its text. With half of one more, it gets the size it had. Not zero: only without any height
 * do the margins above and below a box become one.
 */
export const exactSize = (size: string, zoom: number) => size.replace(/^(?!0px)[\d.]+(?=px$)/, (value) => String(Number(value) + 1 / 128 / zoom));
