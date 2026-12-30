// The picture is an SVG, so the copy gets written out as XML. That is stricter than HTML: with one name or character
// that it doesn't allow, the browser refuses the whole picture.
import { isWebKit } from './images';

// XML allows more letters, but not every browser does.
const NAME = /^[a-z_][\w.-]*$/i;
const NOT_ALLOWED = /[\0-\x08\v\f\x0e-\x1f\ud800-\udfff\ufffe\uffff]/gu;

/** True when half an emoji looks like U+FFFF: an empty box. In Chrome it is a question mark. */
const showsBox = () => isWebKit() || !!window.CSS?.supports?.('-moz-appearance', 'none');

/** What looks most like a character that isn't allowed. */
const lookalike = (character: string) => {
  // Nothing to see, but it keeps the letters around it apart. Safari only shows nothing for the first one.
  if (character < (isWebKit() ? '\x01' : ' ')) return '\u2060';
  // The last one isn't a real character either, but it is allowed.
  return character < '\ufffe' && !showsBox() ? '\ufffd' : '\ufdd0';
};
// Between tags, in a style, a path or a list of classes, a form feed counts as a space.
const clean = (text: string) => text.replace(/\f/g, ' ').replace(NOT_ALLOWED, lookalike);

/** True for a tag like `<o:p>`. */
export const hasBadName = ({ localName }: Element) => !NAME.test(localName);

/** Gives a copy another name, one that means nothing. */
export const rename = (copy: Element) => {
  const other = document.createElementNS(copy.namespaceURI, 'other');
  for (const attribute of [...copy.attributes]) other.setAttributeNode(copy.removeAttributeNode(attribute));
  while (copy.firstChild) other.append(copy.firstChild);
  copy.replaceWith(other);
  return other;
};

/** True for an attribute that can stay. The others don't change how anything looks: the styles are in the copy already. */
const isAllowed = ({ name, namespaceURI }: Attr) =>
  // The browser writes the right `xmlns` by itself. With another one, HTML would no longer be HTML.
  !/^xmlns\b/.test(name) &&
  // A prefix only means something in an SVG, or when it is `xml:`.
  NAME.test(name.replace(namespaceURI ? ':' : /^xml:/, ''));

let styledTexts = 0;

/**
 * Moves a text with characters that aren't allowed to a style. CSS can have those in it, as a number. Browsers can show
 * a box for them or keep some room, so this way it looks the same and breaks in the same places.
 */
const putInStyle = (text: Text) => {
  const other = document.createElement('other');
  const id = (other.dataset.domolitionText = String(styledTexts++));
  const content = text.data.replace(/["\\\x01-\x1f\ud800-\udfff\ufffe\uffff]/gu, (character) => {
    // Half an emoji is the only one that CSS can't have. It turns that into a question mark.
    const code = character > '\x7f' && showsBox() ? 'ffff' : character.charCodeAt(0).toString(16);
    return `\\${code} `;
  });
  const style = document.createElement('style');
  style.textContent = `[data-domolition-text="${id}"]::before { content: "${content}" !important }`;
  other.append(style);
  text.replaceWith(other);
  return other;
};

/** Takes everything out of a finished copy that XML doesn't allow. */
export const cleanUp = (copy: Element) => {
  // The other half of an emoji can be in the next text.
  copy.normalize();
  const nodes = document.createTreeWalker(copy);
  for (let node: Node | null = copy; node; node = nodes.nextNode()) {
    if (node.nodeType === 1) {
      let element = node as Element;
      if (hasBadName(element)) nodes.currentNode = element = rename(element);
      // What is in a template isn't shown, but does get written out.
      const { content } = element as HTMLTemplateElement;
      if (element.localName === 'template' && content) content.textContent = '';
      for (const attribute of [...element.attributes]) {
        const cleaned = clean(attribute.value);
        if (!isAllowed(attribute)) element.removeAttributeNode(attribute);
        else if (cleaned !== attribute.value) attribute.value = cleaned;
      }
    } else if (node.nodeType === 3 || node.nodeType === 4) {
      const text = node as Text;
      const { data, parentElement: parent } = text;
      const cleaned = clean(data);
      if (cleaned === data) continue;
      // In an SVG, a list or a field, an element would get lost. And browsers show nothing for a form feed between two blocks.
      const canHoldElement = parent!.namespaceURI?.endsWith('xhtml') && !/^(style|option|textarea)$/.test(parent!.localName);
      if (canHoldElement && /\S/.test(data)) nodes.currentNode = putInStyle(text);
      else text.data = cleaned;
    } else {
      // Comments, and what looks like `<?php ?>`. Empty, but still there: they keep the texts around them apart.
      nodes.currentNode = document.createComment('');
      (node as ChildNode).replaceWith(nodes.currentNode);
    }
  }
};
