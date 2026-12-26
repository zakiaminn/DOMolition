import React, { createElement, forwardRef } from 'react';
import { findEffect } from './engines';
import type { DestructionEffect } from './engines/shared';
import { RageQuitWrapper as Wrapper, type CommonProps, type RageQuitRef } from './RageQuitWrapper';

export type { RageQuitRef } from './RageQuitWrapper';
export { shatter, EFFECTS, prefersReducedMotion } from './vanilla';
export type { ShatterConfig, ShatterHandle, DestructionEffect } from './vanilla';

export interface RageQuitWrapperProps extends CommonProps {
  effect?: DestructionEffect;
}

export const RageQuitWrapper = forwardRef<RageQuitRef, RageQuitWrapperProps>(({ effect, ...props }, ref) =>
  createElement(Wrapper, { ...props, ref, effect: findEffect(effect) })
);

RageQuitWrapper.displayName = 'RageQuitWrapper';
