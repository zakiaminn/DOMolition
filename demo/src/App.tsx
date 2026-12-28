import { useEffect, useRef, useState } from 'react';
import type { DestructionEffect } from 'domolition';
import { BreakingProvider, useBreakingState } from './breaking';
import { ZoneDocket } from './ZoneDocket';

const WHOLE_PAGE = 'page';

// In this order they fill two even rows on a phone.
const EFFECTS: DestructionEffect[] = ['glass', 'collapse', 'slice', 'melt', 'disintegrate', 'implode', 'grid'];

// Follows the system's "Reduce motion" setting, also when it changes while the page is open.
const useReducedMotion = () => {
  const query = '(prefers-reduced-motion: reduce)';
  const [reduced, setReduced] = useState(() => window.matchMedia(query).matches);
  useEffect(() => {
    const mql = window.matchMedia(query);
    const onChange = () => setReduced(mql.matches);
    mql.addEventListener('change', onChange);
    return () => mql.removeEventListener('change', onChange);
  }, []);
  return reduced;
};

export const App = () => {
  const [effect, setEffect] = useState<DestructionEffect>('glass');
  const reducedMotion = useReducedMotion();
  const [playAnyway, setPlayAnyway] = useState(false);
  const { phases, message, breakIt, putBack, putAllBack } = useBreakingState(effect, playAnyway);
  const page = useRef<HTMLElement>(null);

  return (
    <>
      <header className="intro">
        <h1>DOMolition</h1>
        <p>
          A JavaScript library that breaks any part of a web page. This one is a copy of{' '}
          <a href="https://zonedocket.com">ZoneDocket</a>, a real site. Click something on it.
        </p>
        <nav aria-label="DOMolition">
          <a href="https://github.com/zakiaminn/DOMolition">GitHub</a>
          <a href="https://www.npmjs.com/package/domolition">npm</a>
        </nav>
      </header>

      <main>
        {/* The controls stick to the top for as long as the copied page is on screen. */}
        <div>
          <div className="controls">
            <fieldset className="effects">
              <legend className="visually-hidden">Effect</legend>
              {EFFECTS.map((name) => (
                <label key={name}>
                  <input
                    type="radio"
                    name="effect"
                    value={name}
                    checked={effect === name}
                    onChange={() => setEffect(name)}
                  />
                  <span>{name}</span>
                </label>
              ))}
            </fieldset>
            <div className="actions">
              <button
                type="button"
                disabled={WHOLE_PAGE in phases}
                onClick={() => page.current && breakIt(WHOLE_PAGE, 'the whole page', page.current)}
              >
                Break the whole page
              </button>
              <button type="button" disabled={Object.keys(phases).length === 0} onClick={putAllBack}>
                Put it all back
              </button>
            </div>
            {reducedMotion && (
              <p className="motion">
                {playAnyway
                  ? 'Playing the full effects, although your device asks for less motion.'
                  : 'Your device asks for less motion, so things fade out instead of breaking.'}{' '}
                <button type="button" onClick={() => setPlayAnyway((on) => !on)}>
                  {playAnyway ? 'Fade instead' : 'Play the full effects'}
                </button>
              </p>
            )}
          </div>
          <p className="visually-hidden" role="status">
            {message}
          </p>

          <BreakingProvider value={{ phases, breakIt, putBack }}>
            <ZoneDocket ref={page} />
          </BreakingProvider>
        </div>

        <Usage effect={effect} />
      </main>

      <footer className="footer">
        <p>
          Made by <a href="https://www.zakiamin.com">Zaki Amin Ahmad</a>. MIT licence.
        </p>
        <p>
          The hearings on the copied page contain information licensed under the{' '}
          <a href="https://open.toronto.ca/open-data-licence/">Open Government Licence – Toronto</a>.
        </p>
      </footer>
    </>
  );
};

const INSTALL = 'npm install domolition';

const Install = () => {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(INSTALL);
      setCopied(true);
      setTimeout(() => setCopied(false), 1400);
    } catch {
      /* The browser said no. The command is right there to select. */
    }
  };
  return (
    <div className="install">
      <code>{INSTALL}</code>
      <button type="button" onClick={copy}>
        {copied ? 'Copied' : 'Copy'}
      </button>
    </div>
  );
};

// The samples use the effect picked above, so they can be pasted as they are.
const Usage = ({ effect }: { effect: DestructionEffect }) => (
  <section className="usage" aria-labelledby="usage-heading">
    <h2 id="usage-heading">Use it on your own page</h2>
    <Install />
    <div className="samples">
      <div>
        <h3>Any page</h3>
        <pre tabIndex={0} aria-label="Code for any page">{`import { shatter } from 'domolition/vanilla';

const card = document.querySelector('#card');
const broken = shatter(card, {
  effect: '${effect}',
  clearRubbleAfter: 800,
});

await broken.gone; // broken up, within about a second
card.remove(); // the pieces keep falling`}</pre>
      </div>
      <div>
        <h3>React</h3>
        <pre tabIndex={0} aria-label="Code for React">{`import { useRef, useState } from 'react';
import { RageQuitWrapper } from 'domolition';

export const Card = () => {
  const card = useRef(null);
  const [isGone, setIsGone] = useState(false);
  if (isGone) return null;

  return (
    <RageQuitWrapper
      ref={card}
      effect="${effect}"
      clearRubbleAfter={800}
      onGone={() => setIsGone(true)}
    >
      <p>Your card</p>
      <button onClick={() => card.current.triggerShatter()}>
        Delete
      </button>
    </RageQuitWrapper>
  );
};`}</pre>
      </div>
    </div>
    <p>
      Every option is in the <a href="https://github.com/zakiaminn/DOMolition/blob/main/docs/guide.md">guide</a>.
    </p>
  </section>
);
