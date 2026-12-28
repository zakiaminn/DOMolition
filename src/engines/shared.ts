import type Matter from 'matter-js';

export type Point = { x: number; y: number };

// Configuration every engine receives. Mostly passed down from the React wrapper.
export interface ShatterOptions {
  width: number;
  height: number;
  rows?: number;
  cols?: number;
  shardCount?: number;
  sourceCanvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  startX: number;
  startY: number;
  canvasWidth: number;
  canvasHeight: number;
  /**
   * The corners of what is in the bitmap, in order, in bitmap-local CSS px. Only when that can leave some of it
   * empty: a rotated or skewed element, or one with something open in it, such as a dialog next to it.
   */
  outlines?: Point[][];
  /** Called once, when the picture has clearly broken up. The effect plays on. */
  onGone?: () => void;
  /** `settled` is false when the time limit cut the effect off, so pieces may still be showing. */
  onComplete?: (settled: boolean) => void;
}

// What we hand back to the React component so it can manage the lifecycle.
// `engine` is only present for the Matter-backed effects.
export interface ShatterEngineInstance {
  engine?: Matter.Engine;
  start: () => void;
  destroy: () => void;
}

// Written out, not worked out from the effects themselves: that would pull the engines'
// own types, and with them an import of matter-js, into the published type files.
export type DestructionEffect = 'grid' | 'glass' | 'implode' | 'collapse' | 'slice' | 'melt' | 'disintegrate';

/** One of the seven effects, to import and hand to `shatter()` or `RageQuitWrapper`. */
export interface Effect {
  readonly name: DestructionEffect;
  /** Internal: nothing is left to look at once it's done, so its canvas goes too. The others leave rubble. */
  readonly leavesNothing: boolean;
  /** Internal: takes `ShatterOptions` and returns a `ShatterEngineInstance`. */
  readonly create: (options: never) => unknown;
}

export const isEffect = (value: unknown): value is Effect => typeof (value as Effect | undefined)?.create === 'function';

// One physics tick. Matter is happiest with a fixed step, so we accumulate real
// frame time and step in fixed slices. That keeps 120Hz screens from running
// the simulation at double speed.
export const STEP_MS = 1000 / 60;

interface LoopConfig {
  /** Advance the simulation by one fixed tick. `tick` counts from 0. */
  step: (tick: number) => void;
  /** Paint the current state. Called once per animation frame. */
  draw: () => void;
  /** True once nothing interesting is moving any more. */
  isSettled: (tick: number) => boolean;
  /**
   * The tick at which the picture has clearly broken up, so the page can close the gap
   * without sliding under something that still looks whole. About a second in at most.
   */
  goneAt: number;
  onGone?: () => void;
  onComplete?: (settled: boolean) => void;
  /** Hard stop so a jittery pile can never keep the loop alive forever. */
  maxDurationMs?: number;
  /** How many consecutive settled frames count as "done". */
  settleFrames?: number;
}

/**
 * The shared render loop. It stops itself once the scene settles (or the hard
 * time limit passes), fires `onComplete` exactly once, and leaves the last
 * frame on the canvas so the rubble stays put.
 */
export const createLoop = ({
  step,
  draw,
  isSettled,
  goneAt,
  onGone,
  onComplete,
  maxDurationMs = 9000,
  settleFrames = 20,
}: LoopConfig) => {
  let rafId = 0;
  let last = 0;
  let acc = 0;
  let tick = 0;
  let calm = 0;
  let isGone = false;
  let stopped = false;

  const frame = (now: number) => {
    if (stopped) return;
    // Clamp huge gaps (tab switched away) so we don't fast-forward wildly.
    acc += Math.min(now - last, 100);
    last = now;

    let steps = 0;
    while (acc >= STEP_MS && steps < 4) {
      step(tick++);
      acc -= STEP_MS;
      steps++;
    }
    if (steps === 4) acc = 0;

    draw();

    if (!isGone && tick >= goneAt) {
      isGone = true;
      onGone?.();
    }

    calm = isSettled(tick) ? calm + 1 : 0;
    if (calm >= settleFrames || tick * STEP_MS >= maxDurationMs) {
      stopped = true;
      onComplete?.(calm >= settleFrames);
      return;
    }
    rafId = requestAnimationFrame(frame);
  };

  return {
    start: () => {
      last = performance.now();
      // Take one step right away so the first painted frame already shows motion.
      step(tick++);
      // And draw it: the element is hidden by now, so a frame without this would be blank.
      draw();
      rafId = requestAnimationFrame(frame);
    },
    stop: () => {
      stopped = true;
      cancelAnimationFrame(rafId);
    },
  };
};

/** Pixels in the captured bitmap per CSS pixel of the element. */
export const sourceScale = (sourceCanvas: HTMLCanvasElement, width: number, height: number) => ({
  sx: sourceCanvas.width / width,
  sy: sourceCanvas.height / height,
});

/** Small seeded PRNG so effects can be deterministic where it matters (glass cracks ↔ shards). */
export const seededRandom = (seed: number) => {
  let s = seed;
  return () => {
    const x = Math.sin(s++) * 10000;
    return x - Math.floor(x);
  };
};

export const cornersOf = (left: number, top: number, right: number, bottom: number): Point[] => [
  { x: left, y: top },
  { x: right, y: top },
  { x: right, y: bottom },
  { x: left, y: bottom },
];

export const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
