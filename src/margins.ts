// The margin at the end of a box can stick out of it, and then it pushes away what comes after the box.
// Browsers only do that when the height of the box is `auto`. In the copy that html-to-image makes every
// height is in pixels, so there the margin stays inside. This finds the boxes that need it on the outside.

/** Something that takes up room in a box: a block, a float, or a piece of a line of text. */
interface Part {
  node: Node;
  /** Text has none of its own. */
  style?: CSSStyleDeclaration;
  isBlock: boolean;
}

const isBlock = ({ display, cssFloat }: CSSStyleDeclaration) => cssFloat === 'none' && !/^(inline|ruby)/.test(display);
const isOutOfFlow = ({ position }: CSSStyleDeclaration) => /absolute|fixed/.test(position);
// Older browsers don't have it.
const zoomOf = ({ zoom }: CSSStyleDeclaration) => parseFloat(zoom) || 1;

/** What the browser shows in a box. With a slot or a shadow root, that isn't what is in it. */
export const contentOf = (box: Element): Node[] => [
  ...(box.localName === 'slot' ? (box as HTMLSlotElement).assignedNodes() : (box.shadowRoot ?? box).childNodes),
];

/** Everything in a box, in order. Blocks in a link or another inline element count as in the box itself. */
const partsOf = (box: Element): Part[] =>
  contentOf(box).flatMap((node): Part[] => {
    if (node instanceof Text) return /\S/.test(node.data) ? [{ node, isBlock: false }] : [];
    if (!(node instanceof Element)) return [];
    const style = getComputedStyle(node);
    const { display } = style;
    if (display === 'none' || isOutOfFlow(style)) return [];
    if (node instanceof HTMLElement && /^(inline|contents)$/.test(display)) {
      const parts = partsOf(node);
      if (display === 'contents' || parts.some((part) => part.isBlock)) return parts;
    }
    return [{ node, style, isBlock: isBlock(style) }];
  });

/** Where a box starts before anything turns, scales or moves it. */
const startInLayout = (box: HTMLElement, side: 'Top' | 'Left') => {
  let start = 0;
  let parent: HTMLElement | null;
  for (let node = box; (parent = node.offsetParent as HTMLElement | null); node = parent) {
    start += node[`offset${side}`] + parent[`client${side}`];
    const style = getComputedStyle(node);
    if (style.position === 'relative') start -= parseFloat(side === 'Top' ? style.top : style.left) || 0;
  }
  return start;
};

const placeOnScreen = (node: Node) => {
  const range = document.createRange();
  range.selectNode(node);
  return range.getBoundingClientRect();
};

/** Where two parts start and end, in the direction in which blocks follow each other. */
const edgesOf = (writingMode: string, ...nodes: [Node, Node]) => {
  const isDown = writingMode.startsWith('horizontal');
  // Text and an `<svg>` only have a place on screen. And with a `zoom`, places in the layout can't be compared.
  const inLayout = nodes.every((node) => node instanceof HTMLElement && zoomOf(getComputedStyle(node)) === 1);
  return nodes.map((node) => {
    let start: number;
    let size: number;
    if (inLayout) {
      start = startInLayout(node as HTMLElement, isDown ? 'Top' : 'Left');
      size = (node as HTMLElement)[isDown ? 'offsetHeight' : 'offsetWidth'];
    } else {
      const { left, top, width, height } = placeOnScreen(node);
      [start, size] = isDown ? [top, height] : [left, width];
    }
    return writingMode.endsWith('rl') ? { Start: -start - size, End: -start } : { Start: start, End: start + size };
  });
};

/** The margins that can touch at one side of a box: its own, and those of what is first or last in it. */
const marginsAt = (side: 'Start' | 'End', box: Node, style: CSSStyleDeclaration): number[] => {
  const margin = `marginBlock${side}` as const;
  const own = parseFloat(style[margin]);
  if (!(box instanceof HTMLElement) || !/^(block|list-item)$/.test(style.display)) return [own];
  // With a height of its own, the margins at the end stay inside. Not every browser can tell, see `marginsIn`.
  if (side === 'End' && /\dpx$/.test(String(box.computedStyleMap?.().get('block-size')))) return [own];

  const pseudo = getComputedStyle(box, side === 'End' ? '::after' : '::before');
  if (isBlock(pseudo) && !isOutOfFlow(pseudo) && !/^(none|normal)$/.test(pseudo.content) && parseFloat(pseudo[margin])) {
    return [own, parseFloat(pseudo[margin])];
  }

  const parts = partsOf(box).filter(({ style }) => !style || style.cssFloat === 'none');
  if (side === 'End') parts.reverse();
  const ofEmpty: number[] = [];
  for (const { node, style: inner, isBlock } of parts) {
    // A line of text keeps the margins apart.
    if (!isBlock || !inner) break;
    const [inside, around] = edgesOf(style.writingMode, node, box);
    if (inside.Start === inside.End) {
      // The margins on both sides of an empty box touch each other as well.
      ofEmpty.push(parseFloat(inner.marginBlockStart), parseFloat(inner.marginBlockEnd));
      continue;
    }
    // Room between the two edges means that the margin is inside. Places are rounded to whole pixels.
    if (Math.abs(inside[side] - around[side]) > 1) break;
    return [own, ...ofEmpty, ...marginsAt(side, node, inner).map((value) => value * zoomOf(inner))];
  }
  return [own];
};

/** Margins that touch count as one: the biggest plus the most negative. */
const extremes = (margins: number[]) => [Math.max(0, ...margins), Math.min(0, ...margins)];
const collapse = (margins: number[]) => {
  const [biggest, mostNegative] = extremes(margins);
  return biggest + mostNegative;
};

/** The boxes in this one that margins stick out of at the end, with all margins that count there. */
export const marginsIn = (box: Node) => {
  const found: Array<[box: Element, margins: number[]]> = [];
  if (!(box instanceof HTMLElement)) return found;
  const { display, writingMode } = getComputedStyle(box);
  // Margins never touch in a flex container or a grid.
  if (!/^(block|list-item|flow-root|inline|table-c)/.test(display)) return found;
  partsOf(box).forEach(({ node, style, isBlock }, index, parts) => {
    const next = parts[index + 1];
    // With nothing after it, the margin of a box changes nothing in the copy.
    if (!isBlock || !next) return;
    const margins = marginsAt('End', node, style!);
    const [own] = margins;
    if (String(extremes(margins)) === String(extremes([own]))) return;

    // A box can have a height of its own that is just as high as what is in it. Then the margins from there on are
    // inside, and Firefox can't tell. But where the next part is shows which ones count. If that fits none, all do.
    const [before, after] = edgesOf(writingMode, node, next.node);
    const room = after.Start - before.End;
    const nextMargins = next.style ? marginsAt('Start', next.node, next.style) : [0];
    const roomWith = (some: number[]) =>
      next.isBlock ? collapse([...some, ...nextMargins]) : collapse(some) + nextMargins[0];
    let counting = margins;
    let distance = Math.abs(roomWith(margins) - roomWith([own])) / 2;
    margins.forEach((_, last) => {
      const some = margins.slice(0, last + 1);
      const off = Math.abs(room - roomWith(some));
      if (off < distance) [counting, distance] = [some, off];
    });
    if (counting.length > 1) found.push([node as Element, counting]);
  });
  return found;
};

/** Gives the copy of a box these margins at the end. */
export const setMargins = (copy: HTMLElement, margins: number[]) => {
  const [biggest, mostNegative] = extremes(margins);
  copy.style.setProperty('margin-block-end', `${biggest || mostNegative}px`, 'important');
  if (!biggest || !mostNegative) return;
  // Adding these up would go wrong if what comes next has a margin too. So an empty block gets the second one.
  const block = document.createElement('div');
  block.style.cssText = `all: initial; display: block; writing-mode: inherit; margin-block-start: ${mostNegative}px`;
  copy.after(block);
};
