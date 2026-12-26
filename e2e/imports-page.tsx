// The page for imports.spec.ts. It uses the built files, through the names people import them by.
import { createRoot } from 'react-dom/client';
import * as main from 'domolition';
import * as vanilla from 'domolition/vanilla';
import * as effects from 'domolition/effects';
import * as react from 'domolition/effects/react';

const script = window.DOMolition;
const byName = ({ shatter }: typeof vanilla) => shatter;
const byImport =
  (entry: typeof effects): typeof vanilla.shatter =>
  (element, { effect = 'glass', ...config } = {}) =>
    entry.shatter(element, { ...config, effect: entry[effect] });

/** `shatter()` from every file a page can get it from. All of them take a name here. */
const ways = {
  'domolition': byName(main),
  'domolition/vanilla': byName(vanilla),
  'domolition/effects': byImport(effects),
  'domolition/effects/react': byImport(react),
  'domolition in CommonJS': byName(require('domolition')),
  'domolition/vanilla in CommonJS': byName(require('domolition/vanilla')),
  'domolition/effects in CommonJS': byImport(require('domolition/effects')),
  'domolition/effects/react in CommonJS': byImport(require('domolition/effects/react')),
  'the script build': byName(script),
};

const page = {
  ways,
  /** For calls that the types don't allow. */
  effects: effects as any,
  vanilla: vanilla as any,
  calls: [] as string[],
  /** Resolves with the name of the effect when the next canvas is added. Ask before starting one. */
  canvasAdded: () =>
    new Promise<string>((resolve) => {
      new MutationObserver((records, observer) => {
        for (const node of records.flatMap((record) => [...record.addedNodes])) {
          if (!(node instanceof HTMLCanvasElement) || !node.dataset.domolition) continue;
          observer.disconnect();
          resolve(node.dataset.domolition);
        }
      }).observe(document.body, { childList: true });
    }),
  /** Puts a wrapper with a card on the page, which breaks at once. `effect` is the name of an export. */
  renderWrapper: (effect: string) => {
    const root = createRoot(document.body.appendChild(document.createElement('div')));
    root.render(
      <react.RageQuitWrapper
        isShattered
        effect={(react as any)[effect]}
        onGone={() => page.calls.push('onGone')}
        onShatterComplete={() => page.calls.push('onShatterComplete')}
        onError={(error) => page.calls.push(String(error))}
      >
        <div id="target" style={{ width: 200, height: 120, background: 'teal' }} />
      </react.RageQuitWrapper>
    );
  },
};

declare global {
  interface Window {
    imports: typeof page;
  }
}
window.imports = page;

// So the `shatter()` helper of the tests plays imported effects.
window.DOMolition = { ...script, shatter: ways['domolition/effects'] };
