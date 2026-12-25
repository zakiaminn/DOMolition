// The page for wrapper.spec.ts: one card in a wrapper, driven from the tests through `window`.
import { StrictMode, useLayoutEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { RageQuitWrapper, type RageQuitRef, type RageQuitWrapperProps } from '../src';

type Callback = 'onGone' | 'onShatterComplete' | 'onError';

export interface AppOptions extends Omit<RageQuitWrapperProps, 'children' | Callback> {
  strict?: boolean;
  /** Call triggerShatter() as early as a parent can, before the page is even painted. */
  triggerAtOnce?: boolean;
  /** Take the wrapper off the page in this callback. */
  removeOn?: Callback;
  /** Added to the name of each callback in `window.calls`. */
  tag?: string;
}

declare global {
  interface Window {
    renderApp: (options: AppOptions) => void;
    app: RageQuitRef & { remove: () => void };
    /** The callbacks that were called, in order. */
    calls: string[];
    /** How many effect canvases were ever added to the page. */
    canvases: number;
  }
}

const App = ({ removeOn, triggerAtOnce, tag = '', ...props }: Omit<AppOptions, 'strict'>) => {
  const [isShown, setIsShown] = useState(true);
  const ref = useRef<RageQuitRef>(null);
  window.app = {
    triggerShatter: () => ref.current!.triggerShatter(),
    reset: () => ref.current!.reset(),
    remove: () => setIsShown(false),
  };
  useLayoutEffect(() => {
    if (triggerAtOnce) ref.current!.triggerShatter();
  }, []);
  const on = (name: Callback) => () => {
    window.calls.push(name + tag);
    if (name === removeOn) setIsShown(false);
  };
  if (!isShown) return null;
  return (
    <RageQuitWrapper {...props} ref={ref} onGone={on('onGone')} onShatterComplete={on('onShatterComplete')} onError={on('onError')}>
      <div id="target" style={{ width: 200, height: 120, background: 'teal' }} />
    </RageQuitWrapper>
  );
};

window.calls = [];
window.canvases = 0;
new MutationObserver((records) => {
  for (const node of records.flatMap((record) => [...record.addedNodes])) {
    if (node instanceof HTMLCanvasElement && node.dataset.domolition) window.canvases++;
  }
}).observe(document.body, { childList: true });

const root = createRoot(document.body.appendChild(document.createElement('div')));
window.renderApp = ({ strict, ...options }) => {
  root.render(strict ? <StrictMode><App {...options} /></StrictMode> : <App {...options} />);
};
