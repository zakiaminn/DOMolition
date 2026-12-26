// Reads the images in the copy of an element. html-to-image can do that too, but it remembers
// a failed read until the page is reloaded, and it mixes up some addresses that differ.

// A transparent pixel, drawn in place of images the browser won't let us read
// (another site without CORS headers) or that fail to load.
export const BLANK_IMAGE = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';

/** Loads an image. Rejects if it isn't one, such as an error page. */
export const loadImage = (src: string) =>
  new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = reject;
    image.src = src;
  });

// Images that were read, as text and by address, so the next effect doesn't have to read them again.
// The one used last is at the end. Above the limit, in characters, the first ones are forgotten.
const REMEMBER_AT_MOST = 50_000_000;

// Every copy of this code finds them, by this key: each entry can come with its own, and two memories
// would take up twice the room. A page can hold two versions, so don't change what is kept here (from
// address to `data:` address in base64), only add another key.
const IMAGES = Symbol.for('domolition.images');
const page = globalThis as { [IMAGES]?: Map<string, string> };
const memory = () => (page[IMAGES] ??= new Map());

const remember = (address: string, image: string) => {
  const remembered = memory();
  remembered.set(address, image);
  let size = 0;
  for (const { length } of remembered.values()) size += length;
  for (const [oldest, { length }] of remembered) {
    if (size <= REMEMBER_AT_MOST) break;
    remembered.delete(oldest);
    size -= length;
  }
};

const read = async (address: string) => {
  const response = await fetch(address);
  const blob = await response.blob();
  const url = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = reject;
    reader.readAsDataURL(blob);
  });
  // Without what can follow the type, such as `;charset="utf-8"`: quotes would end the attribute it goes in.
  const image = url.replace(/^data:([\w/.+-]*)[^,]*/, 'data:$1;base64');
  await loadImage(image);
  // A server can also send a picture that says something is wrong.
  if (response.ok) remember(address, image);
  return image;
};

const reading = new Map<string, Promise<string>>();

/** The image at an address, as a `data:` address. Blank if it can't be read, and then the next effect tries again. */
const getImage = (address: string) => {
  const remembered = memory();
  const known = remembered.get(address);
  if (known) {
    remembered.delete(address);
    remembered.set(address, known);
    return known;
  }
  let image = reading.get(address);
  if (!image) {
    image = read(address)
      .catch(() => BLANK_IMAGE)
      .finally(() => reading.delete(address));
    reading.set(address, image);
  }
  return image;
};

const MARK = `${BLANK_IMAGE}#`;
const MARKS = new RegExp(`${encodeURIComponent(MARK)}(\\d+)`, 'g');
const isData = (address: string) => /^data:/i.test(address);

/**
 * Starts reading the images in a finished copy, and puts a mark in the place of each. html-to-image leaves
 * those alone, as they are `data:` addresses. Returns a function that waits for the images and
 * puts them in the picture that was made of the copy.
 */
export const readImages = (copy: Element) => {
  const images: Array<string | Promise<string>> = [];
  const link = document.createElement('a');
  const markFor = (address: string) => {
    // In full: the same relative address can mean another file later on.
    link.href = address;
    return MARK + (images.push(getImage(link.href)) - 1);
  };

  for (const node of [copy, ...copy.querySelectorAll('*')] as Array<HTMLElement | SVGElement>) {
    // Not with `instanceof`: that is false for what comes out of an iframe.
    if (node.localName === 'img') {
      const image = node as HTMLImageElement;
      if (!isData(image.src)) {
        // The page's own handlers are copied too, but are not meant for this.
        image.onload = image.onerror = null;
        image.srcset = '';
        image.loading = 'eager';
        image.src = image.getAttribute('src') ? markFor(image.src) : BLANK_IMAGE;
      }
    } else if (node.localName === 'image') {
      const address = (node as SVGImageElement).href?.baseVal;
      // Browsers prefer `href` to the older `xlink:href`, so that one can stay.
      if (address && !isData(address)) node.setAttribute('href', markFor(address));
    }
    for (const name of ['background-image', 'mask-image', '-webkit-mask-image']) {
      const value = node.style?.getPropertyValue(name);
      if (!value?.includes('url("')) continue;
      const marked = value.replace(/url\("((?:[^"\\]|\\.)+)"\)/g, (url, address) =>
        // With only a `#`, it is a mask on this page.
        isData(address) || address.startsWith('#') ? url : `url("${markFor(address)}")`
      );
      node.style.setProperty(name, marked, node.style.getPropertyPriority(name));
    }
  }

  return async (picture: string) => {
    const read = await Promise.all(images);
    return picture.replace(MARKS, (_, index) => read[index]);
  };
};
