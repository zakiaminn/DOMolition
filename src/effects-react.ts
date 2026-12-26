'use client';
// `domolition/effects/react`: the same as `domolition/effects`, plus the wrapper.
// All by name, as Next.js doesn't allow `export *` in a client file.
export { RageQuitWrapper } from './RageQuitWrapper';
export type { RageQuitWrapperProps, RageQuitRef } from './RageQuitWrapper';
export { collapse, disintegrate, glass, grid, implode, melt, slice, shatter, prefersReducedMotion } from './effects';
export type { Effect, ShatterConfig, ShatterHandle } from './effects';
