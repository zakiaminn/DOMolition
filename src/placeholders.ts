// The placeholder of a field isn't an element, so its styles can't be written on its copy, like those of everything else.
// Without them it takes over the colour of the field, and looks like a value. So the copy gets a style sheet for them.

// What pages set on a placeholder. Not only `color`: the copy of the field has both colours, and the second one wins.
const STYLES = [
  'color -webkit-text-fill-color opacity visibility font-family font-size font-style font-weight',
  'letter-spacing line-height text-align text-indent text-shadow text-transform',
].join(' ').split(' ');

/** True for a field that is empty, and shows its placeholder. */
export const showsPlaceholder = (node: Node): node is Element =>
  node.nodeType === 1 && (node as Element).matches(':placeholder-shown');

export const createPlaceholders = () => {
  // Most fields on a page look the same, so there are only a few.
  const looks: string[] = [];

  /** Remembers how the placeholder of a field looks, and marks the copy of the field with it. */
  const keep = (field: Element, copy: Element) => {
    const style = getComputedStyle(field, '::placeholder');
    const look = STYLES.map((name) => `${name}: ${style.getPropertyValue(name)} !important`).join('; ');
    if (!looks.includes(look)) looks.push(look);
    copy.setAttribute('data-domolition-placeholder', String(looks.indexOf(look)));
  };

  /** Puts the styles of all placeholders in the finished copy. */
  const addStyles = (copy: Element) => {
    if (!looks.length) return;
    const style = document.createElement('style');
    style.textContent = looks.map((look, i) => `[data-domolition-placeholder="${i}"]::placeholder { ${look} }`).join('\n');
    copy.append(style);
  };

  return { keep, addStyles };
};
