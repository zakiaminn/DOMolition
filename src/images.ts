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

// How long reading can hold up an effect, in ms. The page doesn't tell whether a background, a mask, an image in an
// SVG, a poster or a font has loaded, and a server may never answer.
const READ_AT_MOST = 3000;

/** The one time limit for everything that an effect reads, from when it is called. */
export const startLimit = (limit: AbortController) => {
  const step = 100;
  let left = READ_AT_MOST / step;
  // In steps: while the page is too busy to take in what has been read, the time stands still.
  const timer = setInterval(() => {
    if (--left <= 0) limit.abort();
  }, step);
  limit.signal.addEventListener('abort', () => clearInterval(timer));
};

const MARKS = new RegExp(`${encodeURIComponent(BLANK_IMAGE)}(\\d{8})`, 'g');
const isData = (address: string) => /^data:/i.test(address);

/** True for an `<img>` that can have more than one file to choose from, and for the `<source>`s in a `<picture>`. */
export const hasChoice = (node: Node): node is HTMLImageElement | HTMLSourceElement => {
  // Not with `instanceof`: that is false for what comes out of an iframe.
  const { localName, srcset, parentElement } = node as HTMLImageElement;
  return (localName === 'img' && !!srcset) || (/^(img|source)$/.test(localName) && parentElement?.localName === 'picture');
};

/** True for an `<img>` that is still loading, or lazy and not asked for yet. What is in a `data:` address is there at once. */
export const isLoading = (node: Node): node is HTMLImageElement => {
  const { localName, complete, src } = node as HTMLImageElement;
  return localName === 'img' && !complete && !isData(src);
};

/** True for a video with only a poster. html-to-image would read that by itself, and wait for it. */
export const isPoster = (node: Node): node is HTMLVideoElement => {
  const { localName, currentSrc, poster } = node as HTMLVideoElement;
  return localName === 'video' && !currentSrc && !!poster && !isData(poster);
};

/**
 * True for an `<img>` that still shows its old image while it loads another one. Firefox tells: an image that is
 * all there can go on a canvas. Other browsers don't, but there an image that has no size of its own only takes up
 * room when it shows something. When it does have a size, there is no way to know.
 */
const showsOldImage = (image: HTMLImageElement) => {
  if (image.naturalWidth) return !!document.createElement('canvas').getContext('2d')!.createPattern(image, 'repeat');
  const { width, height } = getComputedStyle(image);
  const own = image.computedStyleMap?.();
  return `${own?.get('width')} ${own?.get('height')}` === 'auto auto' && parseFloat(width) > 0 && parseFloat(height) > 0;
};

// How wide a chosen file is by itself on the page. For a `2x` image that is half of its pixels.
const ownWidths = new WeakMap<Element, number>();

/**
 * Leaves the copy of an image with one file: the one the browser chose on the page. In a picture it would
 * choose again, for a screen as big as the element, and it can't load any file there. With nothing on screen
 * yet it gets no file, so there is nothing to wait for.
 */
export const keepChoice = (node: HTMLImageElement | HTMLSourceElement, copy: HTMLImageElement | HTMLSourceElement) => {
  copy.removeAttribute('srcset');
  // A `<source>` stays, as it can take up room. Without a `srcset` it is never chosen.
  if (node.localName === 'source') return;
  const { complete, currentSrc, src, naturalWidth } = node as HTMLImageElement;
  const image = copy as HTMLImageElement;
  // The page's own handlers are copied too, but are not meant for this.
  image.onload = image.onerror = null;
  if (complete) image.src = currentSrc;
  // In a `data:` address, so nothing to wait for.
  else if (!isLoading(node)) image.src = src;
  // Chrome doesn't tell yet what it chose.
  else image.src = showsOldImage(node) ? currentSrc || src : '';
  // Not before that, or the copy of a lazy image would start loading.
  image.loading = 'eager';
  // Everything else about its size is in the styles.
  if (complete && /none|scale-down/.test(getComputedStyle(node).objectFit)) ownWidths.set(image, naturalWidth);
};

/** Puts HTML in a finished picture, above the copy. */
export const putFirst = (picture: string, html: string) =>
  picture.replace(/foreignObject.*?%3E/, (start) => start + encodeURIComponent(html));

/** True in WebKit, so in Safari: the only one that knows this function. */
const isWebKit = () => !!window.CSS?.supports?.('background-image', 'filter(url("a"), blur(1px))');

/**
 * Waits until the images in a loaded picture are loaded too. In Safari 18 they can still be on their way then.
 * It reads `data:` addresses one by one, so when a new one is there, those before it are as well.
 */
export const imagesLoaded = async (picture: string) => {
  // It is a `data:` address itself, and so is every image in it, encoded or not.
  if (isWebKit() && /data(:|%3A)/i.test(picture.slice(5))) await loadImage(`${BLANK_IMAGE}#${Math.random()}`);
};

/**
 * Makes a bitmap of a loaded picture, in this size. Only in WebKit: on a canvas, it draws the shadows in a picture
 * upside down, and doesn't turn or scale them along with their box. In a bitmap they are right, but only if the
 * picture hasn't been on a canvas yet. WebKit remembers how it drew some of them.
 */
export const toBitmap = async (image: HTMLImageElement, width: number, height: number) => {
  if (!isWebKit()) return undefined;
  try {
    return await createImageBitmap(image, { resizeWidth: width, resizeHeight: height });
  } catch {
    // Too big, or Safari 14 and older. An effect with wrong shadows is better than none.
    return undefined;
  }
};

/**
 * For WebKit, which also leaves out a photo in a style the first time. Only an `<img>` can ask to decode at once,
 * but that counts for the photos in its own styles too. So this is one with that style, which can't be seen.
 * It is behind everything, so it is drawn first, and then the photo is ready for the rest of the picture.
 */
const decodeFirst = (style: string) => {
  const escaped = style.replace(/["&<]/g, (letter) => `&#${letter.charCodeAt(0)};`);
  const hidden = 'all:initial;position:absolute;left:0;top:0;z-index:-2147483648;width:1px;height:1px;opacity:.001';
  return `<img xmlns="http://www.w3.org/1999/xhtml" decoding="sync" style="${hidden};${escaped}"/>`;
};

/** Makes every `<img>` in a finished picture decode at once, for the few elements that `readImages` doesn't get. */
export const decodeAtOnce = (picture: string) =>
  picture.replace(/%3Cimg%20.*?%3E/g, (tag) =>
    tag.replace(/%20decoding%3D%22.*?%22/, '').replace('%20', '%20decoding%3D%22sync%22%20')
  );

/** An image as it goes in a `srcset`, with its width in pixels. */
const withPixels = async (image: string | Promise<string>) => {
  const address = await image;
  const { naturalWidth } = await loadImage(address);
  // The page's own `data:` addresses can have these in them, which would end the address or the attribute.
  const encoded = address.replace(/[ "&<>]/g, encodeURIComponent);
  return encodeURIComponent(`${encoded} ${naturalWidth}w`);
};

/**
 * The images for one effect, while they are read. Each gets a mark in its place: a blank image with a number at the
 * end, which browsers don't look at. html-to-image leaves those alone, as they are `data:` addresses.
 */
export const createImages = () => {
  const reading: Array<Promise<void>> = [];
  const read: string[] = [];
  const mark = (image: string | Promise<string>) => {
    const index = reading.length;
    reading.push(Promise.resolve(image).then((address) => void (read[index] = address)));
    return BLANK_IMAGE + String(index).padStart(8, '0');
  };
  const link = document.createElement('a');
  const marks = new Map<string, string>();
  /** Starts reading the image at an address. */
  const markFor = (address: string) => {
    // In full: the same relative address can mean another file later on.
    link.href = address;
    const marked = marks.get(link.href) ?? mark(getImage(link.href));
    marks.set(link.href, marked);
    return marked;
  };
  // Every style with images in it, once.
  const styles = new Set<string>();

  /** Puts the images in the picture that was made of the copy. What isn't there when the time is up is left blank. */
  const putIn = async (picture: string, limit: AbortSignal) => {
    const timeIsUp = new Promise<unknown>((resolve) => {
      if (limit.aborted) resolve(undefined);
      limit.onabort = resolve;
    });
    await Promise.race([Promise.all(reading), timeIsUp]);
    return putFirst(picture, [...styles].map(decodeFirst).join('')).replace(MARKS, (_, index) => read[Number(index)] ?? BLANK_IMAGE);
  };

  return { mark, markFor, styles, putIn };
};

/** Starts reading the images in a finished copy, and puts a mark in the place of each. */
export const readImages = (copy: Element, { mark, markFor, styles }: ReturnType<typeof createImages>) => {
  const needsDecoding = isWebKit();
  for (const node of [copy, ...copy.querySelectorAll('*')] as Array<HTMLElement | SVGElement>) {
    // Not with `instanceof`: that is false for what comes out of an iframe.
    if (node.localName === 'img') {
      const image = node as HTMLImageElement;
      // At once. Otherwise WebKit only starts decoding a photo when it draws it, and leaves it out that first time.
      image.decoding = 'sync';
      const width = ownWidths.get(image);
      if (width) {
        // Browsers get its scale from these two, and then don't look at `src`.
        image.srcset = mark(withPixels(isData(image.src) ? image.src : getImage(image.src)));
        image.sizes = `${width}px`;
        image.src = BLANK_IMAGE;
      } else if (!isData(image.src)) {
        // The page's own handlers are copied too, but are not meant for this.
        image.onload = image.onerror = null;
        image.srcset = '';
        image.loading = 'eager';
        image.src = image.getAttribute('src') ? markFor(image.src) : BLANK_IMAGE;
      }
    } else if (node.localName === 'image') {
      const address = (node as SVGImageElement).href?.baseVal;
      // Browsers prefer `href` to the older `xlink:href`, so that one can stay.
      if (!address) node.setAttribute('href', BLANK_IMAGE);
      else if (!isData(address)) node.setAttribute('href', markFor(address));
    }
    for (const name of ['background-image', 'mask-image', '-webkit-mask-image']) {
      const value = node.style?.getPropertyValue(name);
      if (!value?.includes('url("')) continue;
      const marked = value.replace(/url\("((?:[^"\\]|\\.)+)"\)/g, (url, address) =>
        // With only a `#`, it is a mask on this page.
        isData(address) || address.startsWith('#') ? url : `url("${markFor(address)}")`
      );
      node.style.setProperty(name, marked, node.style.getPropertyPriority(name));
      // Both names of a mask are the same in WebKit.
      if (needsDecoding && marked.includes('url("data:')) styles.add(`${name.replace(/^mask/, '-webkit-mask')}:${marked}`);
    }
  }
};
