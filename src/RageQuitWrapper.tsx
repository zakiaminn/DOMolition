"use client";
import React, { useEffect, useMemo, useRef, useState, useImperativeHandle, forwardRef } from 'react';
import type { Effect } from './engines/shared';
import { shatter } from './shatter';

/** Every prop but the effect, which is a name in some entries and an imported effect in others. */
export interface CommonProps {
  children: React.ReactNode;
  isShattered?: boolean;
  shardCount?: number;
  // rows/cols dictate how many shards the UI breaks into.
  rows?: number;
  cols?: number;
  /**
   * Called once when the UI is visually gone, at most about a second into the effect.
   * The moment to take it out of a list. Set `clearRubbleAfter` too, or unmounting ends the effect.
   */
  onGone?: () => void;
  onShatterComplete?: () => void;
  /**
   * `'respect'` (default) skips the animation for users with reduced motion on and
   * fades the UI out instead. `'ignore'` always plays it: only for an explicit
   * "play anyway" choice by the user.
   */
  reducedMotion?: 'respect' | 'ignore';
  /**
   * Fade the leftover rubble away this many ms after the effect finishes. By default it stays until `reset()`.
   * With this set, a wrapper that unmounts while the effect plays lets it finish and sweep up.
   */
  clearRubbleAfter?: number;
  /** z-index of the full-screen effect canvas. Default 9999. */
  zIndex?: number;
  /** Called when the capture fails. The UI is already back by then. Without it, the error is logged. */
  onError?: (error: unknown) => void;
  /** Class for the wrapper element. */
  className?: string;
  /** Styles for the wrapper element, merged over its default `display: inline-block`. */
  style?: React.CSSProperties;
}

export interface RageQuitWrapperProps extends CommonProps {
  /** The effect to play, such as `melt`. Imported, not a name. */
  effect: Effect;
}

// This lets parents call `ref.current.triggerShatter()` / `reset()` imperatively
export interface RageQuitRef {
  triggerShatter: () => void;
  reset: () => void;
}

// The styles shatter() writes on the element to hide it, and puts back on reset().
// `transition` also matches transitionDuration and the rest of that family.
const isHidingStyle = (name: string) => /^(opacity|pointerEvents|transition)/.test(name);

const pickStyles = (style: React.CSSProperties, keep: (name: string) => boolean): React.CSSProperties =>
  Object.fromEntries(Object.entries(style).filter(([name]) => keep(name)));

export const RageQuitWrapper = forwardRef<RageQuitRef, RageQuitWrapperProps>(
  (
    {
      children,
      effect,
      isShattered = false,
      shardCount = 150,
      rows = 10,
      cols = 8,
      onGone,
      onShatterComplete,
      reducedMotion = 'respect',
      clearRubbleAfter,
      zIndex = 9999,
      onError,
      className,
      style,
    },
    ref
  ) => {
    const contentRef = useRef<HTMLDivElement>(null); // The actual UI we are capturing
    const cancelRef = useRef<(() => void) | null>(null); // Ends the current demolition and puts the UI back
    // One object per demolition, null while the UI is standing. A new object each
    // time means resetting and triggering in the same tick starts a fresh one.
    const [run, setRun] = useState<object | null>(() => (isShattered ? {} : null));

    // Latest props, read at the moment the effect fires. Keeping them out of the
    // effect's dependency list means a parent re-render (say, an inline
    // onShatterComplete arrow, or flipping state when the rubble settles) can't
    // re-run the demolition on the already-hidden element.
    const props = { effect, shardCount, rows, cols, onGone, onShatterComplete, reducedMotion, clearRubbleAfter, zIndex, onError };
    const latest = useRef(props);
    latest.current = props;

    // While the UI is destroyed, React must leave the hiding styles alone: a new
    // opacity would bring the hidden element back, and reset() would then undo it.
    // So keep rendering the ones this run started with; changes land after reset().
    const wrapperStyle: React.CSSProperties = { display: 'inline-block', transition: 'opacity 0.1s', ...style };
    const styleAtStart = useMemo(() => wrapperStyle, [run]);
    const renderedStyle = run
      ? { ...pickStyles(wrapperStyle, (name) => !isHidingStyle(name)), ...pickStyles(styleAtStart, isHidingStyle) }
      : wrapperStyle;

    const triggerShatter = () => setRun((current) => current ?? {});

    // Put the element back first, then render: the other way round, the restored
    // styles would overwrite newer ones React has just written.
    const reset = () => {
      cancelRef.current?.();
      cancelRef.current = null;
      setRun(null);
    };

    // Hook up the imperative handle so the parent component can drive the effect
    useImperativeHandle(ref, () => ({ triggerShatter, reset }));

    // Keep local state in sync with the declarative prop, in both directions. Only when it
    // changes: `run` starts out right, and this first runs a moment after the wrapper is on
    // the page, so it would call off a triggerShatter() from just before.
    const syncedWith = useRef(isShattered);
    useEffect(() => {
      if (syncedWith.current === isShattered) return;
      syncedWith.current = isShattered;
      if (isShattered) triggerShatter();
      else reset();
    }, [isShattered]);

    // The main explosion. Runs once per demolition; resetting puts the UI back and
    // removes the effect canvas. So does unmounting, unless the effect sweeps up by itself.
    useEffect(() => {
      const element = contentRef.current;
      if (!run || !element) return;
      const { effect, shardCount, rows, cols, reducedMotion, clearRubbleAfter, zIndex } = latest.current;
      const handle = shatter(element, {
        effect,
        shardCount,
        rows,
        cols,
        reducedMotion,
        clearRubbleAfter,
        zIndex,
      });

      // No callbacks after a reset or an unmount. React empties the ref as it removes the
      // element, which can be a few frames before it cleans up this effect.
      let isOver = false;
      const isLive = () => !isOver && contentRef.current === element;
      cancelRef.current = () => {
        isOver = true;
        handle.reset();
      };
      handle.gone.then(
        () => {
          if (isLive()) latest.current.onGone?.();
        },
        () => {} // `finished` fails too, and reports it
      );
      handle.finished.then(
        () => {
          if (isLive()) latest.current.onShatterComplete?.();
        },
        (error) => {
          if (!isLive()) return;
          // The UI is back on screen, so be ready for the next trigger.
          reset();
          const { onError } = latest.current;
          if (onError) onError(error);
          else console.error('DOMolition Capture Failed:', error);
        }
      );

      return () => {
        isOver = true;
        // Only shatter() makes the wrapper inert, once the picture is taken. From then on
        // the effect needs nothing from us, and `clearRubbleAfter` leaves nothing behind.
        const isPlaying = element.inert;
        if (!isPlaying || clearRubbleAfter == null) handle.reset();
      };
    }, [run]);

    return (
      <div ref={contentRef} className={className} style={renderedStyle}>
        {children}
      </div>
    );
  }
);

RageQuitWrapper.displayName = 'RageQuitWrapper';
