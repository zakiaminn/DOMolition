// What the effects with real physics share. Apart from shared.ts, because matter-js is most of the download
// and the other effects do without it.
import Matter from 'matter-js';
import { cornersOf, sourceScale, type ShatterOptions } from './shared';

// So thick that fast pieces can't tunnel.
const THICK = 1000;
// How many px of a part that sticks out at a side stay. So `collapse` can shake without showing the cut, and a piece
// that is only just in view doesn't get too thin.
const SPARE = 2;
// With less in view, a piece only touches the side of the viewport. Browsers round places to 1/64 px.
const TOUCHING = 0.05;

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

/** Static walls, floor and ceiling around the viewport. */
export const addBounds = (engine: Matter.Engine, canvasWidth: number, canvasHeight: number) => {
  const t = THICK;
  const floor = addFloor(engine, canvasWidth, canvasHeight);
  const leftWall = Matter.Bodies.rectangle(-t / 2, canvasHeight / 2, t, canvasHeight * 6, { isStatic: true });
  const rightWall = Matter.Bodies.rectangle(canvasWidth + t / 2, canvasHeight / 2, t, canvasHeight * 6, { isStatic: true });
  const ceiling = Matter.Bodies.rectangle(canvasWidth / 2, -canvasHeight * 2 - t / 2, canvasWidth * 3, t, { isStatic: true });
  Matter.Composite.add(engine.world, [leftWall, rightWall, ceiling]);
  return floor;
};

/**
 * Bounds for pieces that spread out and land in a heap. When the heap would reach above the middle of the element, or
 * above the middle of the window, there is not enough room for it: it would still look like the element. So then the
 * bounds are bigger than the window, on every side, and the heap ends up partly or completely out of view.
 */
export const addHeapBounds = (
  engine: Matter.Engine,
  { width, height, startX, startY, canvasWidth, canvasHeight, outlines = [cornersOf(0, 0, width, height)] }: ShatterOptions
) => {
  addBounds(engine, canvasWidth, canvasHeight);
  // The part in view, and what is above it, because that falls into the window.
  const across = Math.min(width, canvasWidth, startX + width, canvasWidth - startX);
  const down = Math.min(height, canvasHeight - startY);
  // A turned element, or one with a dialog next to it, doesn't fill its box.
  const drawn = outlines.reduce((sum, outline) => sum + Matter.Vertices.area(outline, false), 0);
  const middle = (Math.max(startY, 0) + Math.min(startY + height, canvasHeight)) / 2;
  const room = canvasHeight - Math.max(middle, canvasHeight / 2);
  // How much of twice the room the pieces cover. So above the half, the heap is higher than the room.
  const covered = Math.min(across * down, drawn) / (canvasWidth * room * 2);
  // 6% bigger for every 1% above the half, so there is no jump: just above it, an effect looks almost the same.
  const size = 1 + 6 * (covered - 0.5);
  if (size > 1) Matter.Composite.scale(engine.world, size, size, { x: canvasWidth / 2, y: canvasHeight / 2 });
};

/** A body counts as done once it's asleep or has left the visible area. */
export const isBodyDone = (body: Matter.Body, canvasWidth: number, canvasHeight: number) =>
  body.isSleeping ||
  body.bounds.min.y > canvasHeight + 20 ||
  body.bounds.max.x < -20 ||
  body.bounds.min.x > canvasWidth + 20;

/**
 * How many px to cut off at each side of the element, because they stick out of the viewport. They would
 * spawn inside a wall and get pushed into view.
 */
export const cutOff = ({ width, startX, canvasWidth }: Pick<ShatterOptions, 'width' | 'startX' | 'canvasWidth'>) => {
  const left = Math.max(0, -startX - SPARE);
  const right = Math.max(0, startX + width - canvasWidth - SPARE);
  // Without anything in view there is nothing to cut: `keepVisible` drops it all.
  return left + right < width - SPARE ? { left, right } : { left: 0, right: 0 };
};

/**
 * Pieces that start entirely below the viewport would spawn inside the floor
 * and get flung out, and beside it inside a wall. Nobody can see them anyway, so drop them. The same goes for
 * pieces with nothing in them: the rubble would lie on something invisible.
 */
export const keepVisible = (
  bodies: Matter.Body[],
  { canvasWidth, canvasHeight, outlines, startX, startY }: Pick<ShatterOptions, 'canvasWidth' | 'canvasHeight' | 'outlines' | 'startX' | 'startY'>
) => {
  const shapes = outlines?.map((outline) => createPolyBody(outline, startX, startY)!);
  return bodies.filter(
    (b) =>
      b.bounds.min.y < canvasHeight &&
      b.bounds.min.x < canvasWidth - TOUCHING &&
      b.bounds.max.x > TOUCHING &&
      (!shapes || shapes.some((shape) => Matter.Collision.collides(b, shape)))
  );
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

/** Chop the element into a rows × cols grid of rectangle bodies, positioned where they sit on screen. `cut` comes off its sides. */
export const createGridBodies = (
  opts: Pick<ShatterOptions, 'width' | 'height' | 'sourceCanvas' | 'startX' | 'startY'>,
  rows: number,
  cols: number,
  bodyOptions: Matter.IChamferableBodyDefinition = {},
  cut = { left: 0, right: 0 }
) => {
  const { width, height, sourceCanvas, startX, startY } = opts;
  const { sx, sy } = sourceScale(sourceCanvas, width, height);
  const pw = width / cols;
  const ph = height / rows;
  const bodies: Matter.Body[] = [];
  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < cols; col++) {
      // `off` comes off the left of this piece, and `w` is what is left of it.
      const off = Math.max(0, cut.left - col * pw);
      const lx = col * pw + off;
      const ly = row * ph;
      const w = Math.min(pw, (cols - col) * pw - cut.right) - off;
      if (w <= 0) continue;
      const piece: RectPiece = {
        sourceX: lx * sx,
        sourceY: ly * sy,
        sourceWidth: w * sx,
        sourceHeight: ph * sy,
        width: w,
        height: ph,
      };
      const body = Matter.Bodies.rectangle(startX + lx + w / 2, startY + ly + ph / 2, w, ph, {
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
