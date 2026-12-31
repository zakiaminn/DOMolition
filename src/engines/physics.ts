// What the effects with real physics share. Apart from shared.ts, because matter-js is most of the download
// and the other effects do without it.
import Matter from 'matter-js';
import { sourceScale, type ShatterOptions } from './shared';

// So thick that fast pieces can't tunnel.
const THICK = 1000;
// A heap has a place in the window as long as the element covers at most this share of it.
const HEAP_SHARE = 0.5;
// Above that the bounds move out, by 3% of the window's height for every 1% more. So there is no jump at the limit.
const GROWTH = 3;

/** A static floor with its top at `top`, wider than the viewport. */
export const addFloor = (engine: Matter.Engine, canvasWidth: number, top: number) => {
  const floor = Matter.Bodies.rectangle(canvasWidth / 2, top + THICK / 2, canvasWidth * 3, THICK, {
    isStatic: true,
    friction: 0.8,
    restitution: 0.2,
  });
  Matter.Composite.add(engine.world, floor);
  return floor;
};

/** Static walls, floor and ceiling around the viewport, `outside` px away from it. */
export const addBounds = (engine: Matter.Engine, canvasWidth: number, canvasHeight: number, outside = 0) => {
  const t = THICK;
  const floor = addFloor(engine, canvasWidth, canvasHeight + outside);
  const leftWall = Matter.Bodies.rectangle(-t / 2 - outside, canvasHeight / 2, t, canvasHeight * 6, { isStatic: true });
  const rightWall = Matter.Bodies.rectangle(canvasWidth + t / 2 + outside, canvasHeight / 2, t, canvasHeight * 6, { isStatic: true });
  const ceiling = Matter.Bodies.rectangle(canvasWidth / 2, -canvasHeight * 2 - t / 2 - outside, canvasWidth * 3, t, { isStatic: true });
  Matter.Composite.add(engine.world, [leftWall, rightWall, ceiling]);
  return floor;
};

/**
 * Bounds for pieces that spread out and land in a heap. An element that covers more than half of the window leaves
 * them no place to spread to: the heap would fill the window, and still look like the element. So then the bounds are
 * further away, and the heap ends up partly or completely out of view.
 */
export const addHeapBounds = (
  engine: Matter.Engine,
  { width, height, startX, startY, canvasWidth, canvasHeight, outlines }: ShatterOptions
) => {
  const box = width * height;
  // A turned element, or one with a dialog next to it, doesn't fill its box.
  const drawn = outlines?.reduce((sum, outline) => sum + Matter.Vertices.area(outline as Matter.Vector[], false), 0) ?? box;
  const across = Math.max(0, Math.min(startX + width, canvasWidth) - Math.max(startX, 0));
  // What is above the window counts too, because it falls into it.
  const down = Math.min(startY + height, canvasHeight) - startY;
  const covered = (across * down * Math.min(1, drawn / box)) / (canvasWidth * canvasHeight);
  addBounds(engine, canvasWidth, canvasHeight, Math.max(0, covered - HEAP_SHARE) * GROWTH * canvasHeight);
};

/** A body counts as done once it's asleep or has left the visible area. */
export const isBodyDone = (body: Matter.Body, canvasWidth: number, canvasHeight: number) =>
  body.isSleeping ||
  body.bounds.min.y > canvasHeight + 20 ||
  body.bounds.max.x < -20 ||
  body.bounds.min.x > canvasWidth + 20;

/**
 * Pieces that start entirely below the viewport would spawn inside the floor
 * and get flung out. Nobody can see them anyway, so drop them. The same goes for
 * pieces with nothing in them: the rubble would lie on something invisible.
 */
export const keepVisible = (
  bodies: Matter.Body[],
  { canvasHeight, outlines, startX, startY }: Pick<ShatterOptions, 'canvasHeight' | 'outlines' | 'startX' | 'startY'>
) => {
  const shapes = outlines?.map((outline) => createPolyBody(outline, startX, startY)!);
  return bodies.filter((b) => b.bounds.min.y < canvasHeight && (!shapes || shapes.some((shape) => Matter.Collision.collides(b, shape))));
};

// Data stashed on a polygon body so the renderer knows which slice of the bitmap it owns.
export interface PolyPiece {
  // Where the body's centre of mass sat, in element-local CSS px, before anything moved.
  homeX: number;
  homeY: number;
  // The piece's local bounding box (element-local CSS px), used to blit only what's needed.
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

/**
 * Build a convex polygon body from element-local vertices.
 * Matter's `fromVertices` ignores the x/y you hand it for single-part bodies,
 * so we pass world-space vertices and read the real centre back afterwards.
 */
export const createPolyBody = (
  localVertices: { x: number; y: number }[],
  startX: number,
  startY: number,
  options: Matter.IChamferableBodyDefinition = {}
): Matter.Body | null => {
  const world = localVertices.map((p) => ({ x: p.x + startX, y: p.y + startY }));
  const centre = Matter.Vertices.centre(world);
  const body = Matter.Bodies.fromVertices(centre.x, centre.y, [world], options, true);
  if (!body) return null;
  // Defensive: make sure the centre is where we think, whatever path Matter took.
  Matter.Body.setPosition(body, centre);

  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const p of localVertices) {
    if (p.x < minX) minX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.x > maxX) maxX = p.x;
    if (p.y > maxY) maxY = p.y;
  }
  const piece: PolyPiece = {
    homeX: body.position.x - startX,
    homeY: body.position.y - startY,
    minX, minY, maxX, maxY,
  };
  body.plugin = { ...(body.plugin || {}), domolition: piece };
  return body;
};

/** Paint a polygon body: clip to its current outline, then blit its slice of the bitmap. */
export const drawPolyBody = (
  ctx: CanvasRenderingContext2D,
  body: Matter.Body,
  sourceCanvas: HTMLCanvasElement,
  width: number,
  height: number
) => {
  const piece: PolyPiece | undefined = body.plugin?.domolition;
  if (!piece) return;
  const { sx, sy } = sourceScale(sourceCanvas, width, height);

  ctx.save();
  ctx.beginPath();
  const v = body.vertices;
  ctx.moveTo(v[0].x, v[0].y);
  for (let i = 1; i < v.length; i++) ctx.lineTo(v[i].x, v[i].y);
  ctx.closePath();
  ctx.clip();

  ctx.translate(body.position.x, body.position.y);
  ctx.rotate(body.angle);

  // Pad by a pixel so neighbouring pieces don't show hairline seams.
  const x0 = Math.max(0, piece.minX - 1);
  const y0 = Math.max(0, piece.minY - 1);
  const x1 = Math.min(width, piece.maxX + 1);
  const y1 = Math.min(height, piece.maxY + 1);
  const w = x1 - x0;
  const h = y1 - y0;
  if (w > 0 && h > 0) {
    ctx.drawImage(sourceCanvas, x0 * sx, y0 * sy, w * sx, h * sy, x0 - piece.homeX, y0 - piece.homeY, w, h);
  }
  ctx.restore();
};

// Data stashed on a rectangle body (grid-style effects).
export interface RectPiece {
  sourceX: number;
  sourceY: number;
  sourceWidth: number;
  sourceHeight: number;
  width: number;
  height: number;
}

/** Chop the element into a rows × cols grid of rectangle bodies, positioned where they sit on screen. */
export const createGridBodies = (
  opts: Pick<ShatterOptions, 'width' | 'height' | 'sourceCanvas' | 'startX' | 'startY'>,
  rows: number,
  cols: number,
  bodyOptions: Matter.IChamferableBodyDefinition = {}
) => {
  const { width, height, sourceCanvas, startX, startY } = opts;
  const { sx, sy } = sourceScale(sourceCanvas, width, height);
  const pw = width / cols;
  const ph = height / rows;
  const bodies: Matter.Body[] = [];
  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < cols; col++) {
      const lx = col * pw;
      const ly = row * ph;
      const piece: RectPiece = {
        sourceX: lx * sx,
        sourceY: ly * sy,
        sourceWidth: pw * sx,
        sourceHeight: ph * sy,
        width: pw,
        height: ph,
      };
      const body = Matter.Bodies.rectangle(startX + lx + pw / 2, startY + ly + ph / 2, pw, ph, {
        ...bodyOptions,
        plugin: { domolition: { ...piece, row, col } },
      });
      bodies.push(body);
    }
  }
  return { bodies, pieceWidth: pw, pieceHeight: ph };
};

/** Paint a rectangle body at its current position/rotation, optionally scaled. */
export const drawRectBody = (
  ctx: CanvasRenderingContext2D,
  body: Matter.Body,
  sourceCanvas: HTMLCanvasElement,
  scale = 1
) => {
  const d: RectPiece | undefined = body.plugin?.domolition;
  if (!d) return;
  ctx.save();
  ctx.translate(body.position.x, body.position.y);
  ctx.rotate(body.angle);
  if (scale !== 1) ctx.scale(scale, scale);
  ctx.drawImage(
    sourceCanvas,
    d.sourceX, d.sourceY, d.sourceWidth, d.sourceHeight,
    -d.width / 2, -d.height / 2, d.width, d.height
  );
  ctx.restore();
};
