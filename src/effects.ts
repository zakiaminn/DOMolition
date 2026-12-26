// `domolition/effects`: the effects themselves instead of their names, so bundlers can leave out the
// ones that aren't used. Keep anything that knows all seven out of here.
export { collapse } from './engines/collapse';
export { disintegrate } from './engines/disintegrate';
export { glass } from './engines/glass';
export { grid } from './engines/grid';
export { implode } from './engines/implode';
export { melt } from './engines/melt';
export { slice } from './engines/slice';
export { shatter, prefersReducedMotion } from './shatter';
export type { Effect } from './engines/shared';
export type { ShatterConfig, ShatterHandle } from './shatter';
