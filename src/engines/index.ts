import { grid } from './grid';
import { glass } from './glass';
import { implode } from './implode';
import { collapse } from './collapse';
import { slice } from './slice';
import { melt } from './melt';
import { disintegrate } from './disintegrate';
import { isEffect, type DestructionEffect, type Effect } from './shared';

const BY_NAME: Record<DestructionEffect, Effect> = { grid, glass, implode, collapse, slice, melt, disintegrate };

/** Every effect name the library ships, handy for building pickers. */
export const EFFECTS = Object.keys(BY_NAME) as DestructionEffect[];

/** Unknown names play `glass`. So would an imported effect, but then it's clear what was meant. */
export const findEffect = (effect: DestructionEffect | Effect = 'glass') =>
  isEffect(effect) ? effect : (BY_NAME[effect] ?? glass);
