import Matter from 'matter-js';
import { addBounds, createPolyBody, drawPolyBody, isBodyDone } from './physics';
import { STEP_MS, clamp, cornersOf, createLoop, type Point, type Effect, type ShatterEngineInstance, type ShatterOptions } from './shared';

// Timeline, in physics ticks (60 per second).
const SLASH_TICKS = 7; // the blade crosses the element
const HANG_TICKS = 26; // halves hover and slide apart along the cut, gravity off
const GLOW_FADE_TICKS = 24;
const GONE_TICKS = 48; // the halves have parted and are on their way down
const STILL_TICKS = 20; // both halves still for this long: it's over

// The halves turn as they fall. With too little room below, their ends would push off
// the floor and throw them up, so there they turn less.
const TURN_ROOM = 0.2; // room for a full turn, as a share of the element's width
const LEAST_TURN = 0.15;
// Room the halves need on both sides, as a share of the element's width. With less, the walls push them back together.
const SIDE_ROOM = 0.05;

// Big halves can teeter on a corner for seconds. Once both are down, time eases up to
// this many times faster while they barely move. A real fall still runs at normal speed.
const DOWN_RATE = 3;
const DOWN_RAMP_TICKS = 60;
const FALL_SPEED = 10; // px per tick, at the fastest corner
// Matter's friction barely slows a body lying flat on the floor, so add our own.
const FLOOR_DRAG = 0.055; // px per tick, every tick
const STILL_SPEED = 0.1; // px per tick, at the fastest corner

/** Split a convex polygon along the infinite line through `p` with direction `d`. */
const splitPolygon = (poly: Point[], p: Point, d: Point) => {
  const side = (v: Point) => d.x * (v.y - p.y) - d.y * (v.x - p.x);
  const a: Point[] = [];
  const b: Point[] = [];
  const hits: Point[] = [];
  for (let i = 0; i < poly.length; i++) {
    const v0 = poly[i];
    const v1 = poly[(i + 1) % poly.length];
    const s0 = side(v0);
    const s1 = side(v1);
    if (s0 >= 0) a.push(v0);
    if (s0 <= 0) b.push(v0);
    if ((s0 > 0 && s1 < 0) || (s0 < 0 && s1 > 0)) {
      const t = s0 / (s0 - s1);
      const hit = { x: v0.x + (v1.x - v0.x) * t, y: v0.y + (v1.y - v0.y) * t };
      a.push(hit);
      b.push(hit);
      hits.push(hit);
    }
  }
  return { a, b, hits };
};

/** How long a shape is, from corner to corner. */
const lengthOf = (poly: Point[]) => Math.max(...poly.flatMap((p) => poly.map((q) => Math.hypot(p.x - q.x, p.y - q.y))));

/**
 * One clean katana stroke. A blade of light crosses the element, the two halves
 * hang for a beat and slide apart along the cut, then drop.
 */
export const createSliceEngine = ({
  width,
  height,
  sourceCanvas,
  ctx,
  startX,
  startY,
  canvasWidth,
  canvasHeight,
  outlines = [],
  onGone,
  onComplete,
}: ShatterOptions): ShatterEngineInstance => {
  // No sleeping: Matter only looks at how fast the centre moves, so it can freeze a
  // half that is still tipping over. `settle` below looks at the corners instead.
  const engine = Matter.Engine.create({ enableSleeping: false });
  engine.gravity.y = 0;
  const room = canvasHeight - (startY + height);
  const turn = clamp(room / (width * TURN_ROOM), LEAST_TURN, 1);

  // A diagonal-ish cut through somewhere near the middle.
  const angle = ((12 + Math.random() * 20) * Math.PI) / 180 * (Math.random() < 0.5 ? -1 : 1);
  let dir: Point = { x: Math.cos(angle), y: Math.sin(angle) };
  const across = 0.5 + (Math.random() - 0.5) * 0.3;
  const downwards = 0.5 + (Math.random() - 0.5) * 0.3;
  // One cut goes through everything, so for more than one outline it is the box around them.
  const outline = outlines.length === 1 ? outlines[0] : cornersOf(0, 0, width, height);
  const [corner, next, , last] = outline;
  const through: Point = {
    x: corner.x + (next.x - corner.x) * across + (last.x - corner.x) * downwards,
    y: corner.y + (next.y - corner.y) * across + (last.y - corner.y) * downwards,
  };
  const { a, b, hits } = splitPolygon(outline, through, dir);

  // Falling halves turn, and a half that is longer than the window is wide can get stuck between the walls.
  // Not if the element sticks out at a side: there is no wall there.
  const beside = Math.min(startX, canvasWidth - startX - width);
  const canFall = beside < -1 || Math.max(lengthOf(a), lengthOf(b)) < canvasWidth;
  // They also have to end up clearly apart: with more room below than the element is high, or with room to slide
  // apart sideways along a cut that is on the screen.
  const canPart = room > height || (beside > width * SIDE_ROOM && startY > -height / 4);
  // The others drop out of view, and so does an element that reaches below the screen. A floor would throw
  // that up, and between walls it could get stuck. Less than a pixel is only touching.
  const hasFloor = room > -1 && canFall && canPart;
  if (hasFloor) {
    addBounds(engine, canvasWidth, canvasHeight);
    // The same goes for a side it sticks out of: that wall would push it away.
    const across = { min: { x: startX + 1, y: 0 }, max: { x: startX + width - 1, y: 0 } };
    Matter.Composite.remove(engine.world, Matter.Query.region(engine.world.bodies, across));
  }

  // Sweep the blade left to right.
  const [h0, h1] = hits[0].x <= hits[1].x ? [hits[0], hits[1]] : [hits[1], hits[0]];
  const bladeFrom = { x: startX + h0.x, y: startY + h0.y };
  const bladeTo = { x: startX + h1.x, y: startY + h1.y };

  const opts = { restitution: 0.15, friction: 0.8, density: 0.05, frictionAir: 0.004 };
  const halves = [createPolyBody(a, startX, startY, opts), createPolyBody(b, startX, startY, opts)].filter(
    (x): x is Matter.Body => !!x
  );

  // `dir` points "downhill" (positive y) so the upper half slides down the slope.
  if (dir.y < 0) dir = { x: -dir.x, y: -dir.y };
  // Normal pointing up and away from the cut.
  const up: Point = dir.x >= 0 ? { x: dir.y, y: -dir.x } : { x: -dir.y, y: dir.x };
  const cutMidY = startY + (h0.y + h1.y) / 2;

  let cutTick = -1;
  let glow = 0;
  let blade = 0; // 0..1 how far across the blade has travelled
  let down = 0; // ticks since both halves came down
  let still = 0; // ticks with nothing really moving
  let rate = 1; // how fast time runs

  const isTouching = (half: Matter.Body) =>
    engine.pairs.list.some((p: Matter.Pair) => p.isActive && (p.bodyA === half || p.bodyB === half));
  const isOnFloor = (half: Matter.Body) => hasFloor && half.bounds.max.y > canvasHeight - 1;
  const cornerSpeed = ({ bounds, speed, angularSpeed }: Matter.Body) =>
    speed + (angularSpeed * Math.hypot(bounds.max.x - bounds.min.x, bounds.max.y - bounds.min.y)) / 2;

  /** Help the halves come to rest, and notice when they have. */
  const settle = () => {
    const moving = halves.filter((h) => !isBodyDone(h, canvasWidth, canvasHeight));
    if (moving.some(isOnFloor) && moving.every(isTouching)) down++;
    if (down > 0) {
      for (const half of moving) {
        const { x, y } = half.velocity;
        const isGliding = isOnFloor(half) && Math.abs(y) < 0.1 && half.angularSpeed < 0.0005;
        if (isGliding) Matter.Body.setVelocity(half, { x: x - clamp(x, -FLOOR_DRAG, FLOOR_DRAG), y });
      }
    }
    const fastest = Math.max(0, ...moving.map(cornerSpeed));
    // Count back instead of starting over, so a trembling half can't hold up the end.
    still = fastest < STILL_SPEED ? still + 1 : Math.max(0, still - 1);

    const hurry = Math.min(1, down / DOWN_RAMP_TICKS) * Math.max(0, 1 - fastest / FALL_SPEED);
    // Slow back down before the end, so a last bit of creep fades out instead of stopping dead.
    const limit = Math.max(1, Math.ceil(DOWN_RATE * (1 - still / STILL_TICKS)));
    rate = Math.min(limit, 1 + (DOWN_RATE - 1) * hurry);
  };

  const loop = createLoop({
    step: (tick) => {
      if (tick < SLASH_TICKS) {
        blade = (tick + 1) / SLASH_TICKS;
        glow = 1;
        return;
      }
      if (cutTick < 0) {
        cutTick = tick;
        Matter.Composite.add(engine.world, halves);
        for (const half of halves) {
          // Upper half slides off down the slope; lower half eases the other way.
          const isUpper = half.position.y < cutMidY;
          const along = isUpper ? 0.9 : -0.35;
          const apart = isUpper ? 0.35 : -0.25;
          Matter.Body.setVelocity(half, {
            x: dir.x * along + up.x * apart,
            y: dir.y * along + up.y * apart,
          });
        }
      }
      const since = tick - cutTick;
      glow = Math.max(0, 1 - since / GLOW_FADE_TICKS);
      if (since === HANG_TICKS) {
        engine.gravity.y = 1;
        for (const half of halves) {
          const isUpper = half.position.y < cutMidY;
          Matter.Body.setAngularVelocity(half, (isUpper ? 1 : -1) * Math.sign(dir.x || 1) * (0.01 + Math.random() * 0.02) * turn);
        }
      }
      const substeps = Math.ceil(rate);
      for (let i = 0; i < substeps; i++) Matter.Engine.update(engine, (STEP_MS * rate) / substeps);
      if (since > HANG_TICKS) settle();
    },
    draw: () => {
      ctx.clearRect(0, 0, canvasWidth, canvasHeight);
      if (cutTick < 0) {
        ctx.drawImage(sourceCanvas, startX, startY, width, height);
      } else {
        for (const half of halves) drawPolyBody(ctx, half, sourceCanvas, width, height);
      }

      if (glow > 0) {
        // The blade: a hot white line with a soft glow, overshooting the element a little.
        const over = 28;
        const len = Math.hypot(bladeTo.x - bladeFrom.x, bladeTo.y - bladeFrom.y) || 1;
        const ux = (bladeTo.x - bladeFrom.x) / len;
        const uy = (bladeTo.y - bladeFrom.y) / len;
        const sx = bladeFrom.x - ux * over;
        const sy = bladeFrom.y - uy * over;
        const reach = (len + over * 2) * blade;
        ctx.save();
        ctx.globalAlpha = glow;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(sx, sy);
        ctx.lineTo(sx + ux * reach, sy + uy * reach);
        // A soft navy edge underneath, so the white core shows on white too.
        ctx.shadowColor = 'rgb(20, 45, 100)';
        ctx.shadowBlur = 12;
        ctx.strokeStyle = 'rgba(20, 45, 100, 0.7)';
        ctx.lineWidth = 3.5;
        ctx.stroke();
        ctx.shadowColor = 'rgba(255, 255, 255, 0.9)';
        ctx.shadowBlur = 18;
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.95)';
        ctx.lineWidth = 2.5;
        ctx.stroke();
        ctx.restore();
      }
    },
    isSettled: () => still >= STILL_TICKS,
    settleFrames: 1,
    goneAt: GONE_TICKS,
    onGone,
    onComplete,
  });

  return {
    engine,
    start: loop.start,
    destroy: () => {
      loop.stop();
      Matter.Engine.clear(engine);
      Matter.World.clear(engine.world, false);
    },
  };
};

export const slice: Effect = { name: 'slice', leavesNothing: false, create: createSliceEngine };
