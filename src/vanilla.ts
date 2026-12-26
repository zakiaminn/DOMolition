import { findEffect } from './engines';
import type { DestructionEffect } from './engines/shared';
import { shatter as play, type CommonConfig, type ShatterHandle, type Target } from './shatter';

export { EFFECTS } from './engines';
export { prefersReducedMotion } from './shatter';
export type { DestructionEffect } from './engines/shared';
export type { ShatterHandle } from './shatter';

export interface ShatterConfig extends CommonConfig {
  /** Which destruction engine to run. Default `'glass'`. */
  effect?: DestructionEffect;
}

/**
 * Blow up an HTML element or a whole `<svg>`. Snapshots it, hides the real one (layout is kept, so
 * nothing jumps), and plays the chosen effect on a full-screen canvas overlay.
 *
 * Calling it again on the same element before `reset()` doesn't start a second
 * effect: you get the first call's handle back, and the new options are ignored
 * except `onComplete`, which is called when the effect finishes (straight away if
 * it already has). To play another effect, `reset()` first. After a failed capture
 * the element is back to normal, so the next call starts fresh.
 *
 * ```js
 * import { shatter } from 'domolition/vanilla';
 * const card = document.querySelector('#card');
 * const handle = shatter(card, { effect: 'glass', clearRubbleAfter: 800 });
 * await handle.gone;
 * card.remove(); // or handle.reset() to bring it back
 * ```
 */
export const shatter = (element: Target, config: ShatterConfig = {}): ShatterHandle =>
  play(element, { ...config, effect: findEffect(config.effect) });
