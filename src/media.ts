// Makes an image of every video and canvas in an element, to put in its place in the copy. html-to-image does that
// too, but then a single one that the browser won't let us read makes the whole picture fail. So it skips them.
import { BLANK_IMAGE, type createImages } from './images';
import { contentOf } from './margins';
import { isReturning, looksOf } from './returning';

type Media = HTMLVideoElement | HTMLCanvasElement;

// Not with `instanceof`: that is false for what comes out of an iframe.
const isVideo = (node: Node): node is HTMLVideoElement => (node as Element).localName === 'video';
export const isMedia = (node: Node): node is Media => isVideo(node) || (node as Element).localName === 'canvas';

/** What html-to-image makes the copy of an element of. For an iframe that is the `<body>` in it. */
export const copiedFrom = (node: Element) =>
  (node.localName === 'iframe' && (node as HTMLIFrameElement).contentDocument?.body) || node;

/** The videos and canvases directly in an element. */
export const mediaIn = (node: Element) => contentOf(copiedFrom(node)).filter(isMedia);

/**
 * True when the poster of a video is on screen. Browsers don't tell, but they show it until the video plays or is
 * moved to another time. One that was only moved back to its start looks the same from here.
 */
const showsPoster = ({ clientWidth, played, currentTime, paused, readyState }: HTMLVideoElement) =>
  clientWidth && !played.length && !currentTime && (paused || readyState < 2);

/** The frame of a video that is on screen, with as many pixels as it has there, or as the video has. */
const frameOf = (video: HTMLVideoElement) => {
  const { videoWidth, videoHeight, clientWidth, clientHeight } = video;
  const onScreen = Math.max(clientWidth / videoWidth, clientHeight / videoHeight) * (window.devicePixelRatio || 1);
  // With these two, the size of the video itself counts.
  const scale = /none|scale-down/.test(getComputedStyle(video).objectFit) ? 1 : Math.min(1, onScreen);
  const canvas = document.createElement('canvas');
  canvas.width = Math.ceil(videoWidth * scale);
  canvas.height = Math.ceil(videoHeight * scale);
  canvas.getContext('2d')!.drawImage(video, 0, 0, canvas.width, canvas.height);
  return canvas;
};

/** What is on it, as a `data:` address. Blank if the browser won't let us read that. */
const read = (media: Media) => {
  try {
    const image = (isVideo(media) ? frameOf(media) : media).toDataURL();
    // Without a size there is nothing after the comma.
    if (image !== 'data:,') return image;
  } catch {
    // It is from another site.
  }
  return BLANK_IMAGE;
};

/** Gives an image the styles of a video or canvas, and exactly its size, whatever is in the image. */
export const setStyles = ({ style }: HTMLElement, media: Media) => {
  const own = getComputedStyle(media);
  for (const name of own) style.setProperty(name, own.getPropertyValue(name));
  style.minWidth = style.maxWidth = own.width;
  style.minHeight = style.maxHeight = own.height;
  if (isReturning(media)) looksOf(media, media).forEach(([, look]) => Object.assign(style, look));
};

export const toImage = (media: Media, { markFor }: ReturnType<typeof createImages>) => {
  const image = new Image();
  setStyles(image, media);
  image.src = markFor(isVideo(media) && showsPoster(media) ? media.poster : '', () => read(media));
  return image;
};
