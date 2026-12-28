// An element with a transition of its own fades back in after `reset()`. An effect that starts before it is back
// needs a picture of how the element is going to look, not of how far it is.

/** On an element that is fading back in. Every copy of this code finds it there, like `RUN`. */
const RETURNING = Symbol.for('domolition.returning');
export const isReturning = (node: Node): node is Element => RETURNING in node;

/** The transitions that bring it back. An `<svg>` is hidden with `visibility` too, and the shapes in it take that over. */
const fadesOf = (element: Element) =>
  // Older browsers can't tell.
  ((element.getAnimations?.({ subtree: element instanceof SVGElement }) ?? []) as CSSTransition[]).filter(
    ({ transitionProperty: name, effect }) =>
      name === 'visibility' || (name === 'opacity' && (effect as KeyframeEffect).target === element)
  );

/** For an element that has just been put back. Takes the mark off again when it is all there, or gone. */
export const markReturning = async (element: Element & { [RETURNING]?: true }) => {
  element[RETURNING] = true;
  let fade: CSSTransition | undefined;
  do {
    // A transition starts with the next frame. So does the next one, if the page changed the `opacity` on the way.
    await new Promise(requestAnimationFrame);
    [fade] = fadesOf(element);
    await fade?.finished.catch(() => {});
  } while (fade);
  delete element[RETURNING];
};

/** What the copies of a returning element and the shapes in it need, to look like they are going to. */
export const looksOf = (element: Element, copy: Element) => {
  const [parts, copies] = [element, copy].map((root) => [root, ...root.querySelectorAll('*')]);
  return fadesOf(element).map(({ transitionProperty: name, effect }): [HTMLElement, Partial<CSSStyleDeclaration>] => {
    const { target } = effect as KeyframeEffect;
    // A shape follows a little later than the `<svg>`. It can still be on its way to hidden.
    const look = target === element ? String((effect as KeyframeEffect).getKeyframes()[1][name]) : 'inherit';
    return [copies[parts.indexOf(target!)] as HTMLElement, { [name]: look }];
  });
};
