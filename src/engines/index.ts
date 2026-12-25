import { createGridEngine } from './grid';
import { createGlassEngine } from './glass';
import { createImplodeEngine } from './implode';
import { createCollapseEngine } from './collapse';
import { createSliceEngine } from './slice';
import { createMeltEngine } from './melt';
import { createDisintegrateEngine } from './disintegrate';
import type { ShatterEngineInstance, ShatterOptions } from './shared';

export type { ShatterEngineInstance, ShatterOptions } from './shared';

// Written out, not worked out from ENGINES: that would pull the engines' own
// types, and with them an import of matter-js, into the published type files.
export type DestructionEffect = 'grid' | 'glass' | 'implode' | 'collapse' | 'slice' | 'melt' | 'disintegrate';

const ENGINES: Record<DestructionEffect, (opts: ShatterOptions) => ShatterEngineInstance> = {
  grid: createGridEngine,
  glass: createGlassEngine,
  implode: createImplodeEngine,
  collapse: createCollapseEngine,
  slice: createSliceEngine,
  melt: createMeltEngine,
  disintegrate: createDisintegrateEngine,
};

/** Every effect name the library ships, handy for building pickers. */
export const EFFECTS = Object.keys(ENGINES) as DestructionEffect[];

export const getEngine = (effect: DestructionEffect) => ENGINES[effect] ?? createGlassEngine;
