import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { shatter, type DestructionEffect, type ShatterHandle } from 'domolition';

/** Where a piece is: not listed when whole, then 'breaking', then 'gone'. */
type Phase = 'breaking' | 'gone';

interface Breaking {
  phases: Record<string, Phase>;
  breakIt: (id: string, name: string, element: HTMLElement) => void;
  putBack: (id: string, name: string) => void;
}

const BreakingContext = createContext<Breaking | null>(null);

// Above the copied page, below the controls, so flying pieces never cover them.
const EFFECT_Z_INDEX = 10;

/** Pieces of about the same size whatever is being broken, and never so many that it stutters. */
const piecesFor = (element: HTMLElement) => {
  const width = element.offsetWidth;
  const height = element.offsetHeight;
  const cell = Math.max(30, Math.sqrt((width * height) / 260));
  return {
    rows: Math.max(2, Math.round(height / cell)),
    cols: Math.max(4, Math.round(width / cell)),
    shardCount: Math.min(260, Math.max(24, Math.round((width * height) / 2600))),
  };
};

export const useBreakingState = (effect: DestructionEffect, playAnyway: boolean) => {
  const handles = useRef(new Map<string, ShatterHandle>());
  const [phases, setPhases] = useState<Record<string, Phase>>({});
  const [message, setMessage] = useState('');

  const setPhase = (id: string, phase?: Phase) =>
    setPhases(({ [id]: _, ...rest }) => (phase ? { ...rest, [id]: phase } : rest));

  const breakIt = useCallback(
    (id: string, name: string, element: HTMLElement) => {
      if (handles.current.has(id)) return;
      const handle = shatter(element, {
        effect,
        ...piecesFor(element),
        zIndex: EFFECT_Z_INDEX,
        clearRubbleAfter: 1200,
        reducedMotion: playAnyway ? 'ignore' : 'respect',
      });
      handles.current.set(id, handle);
      setPhase(id, 'breaking');
      setMessage('');
      handle.finished.then(
        () => {
          // Also resolves when it was put back early. Then there is nothing to report.
          if (handles.current.get(id) !== handle) return;
          setPhase(id, 'gone');
          setMessage(`Broke ${name}.`);
        },
        () => {
          // The library has already put the element back.
          handles.current.delete(id);
          setPhase(id);
          setMessage(`Couldn't break ${name}. Try again.`);
        }
      );
    },
    [effect, playAnyway]
  );

  const putBack = useCallback((id: string, name: string) => {
    handles.current.get(id)?.reset();
    handles.current.delete(id);
    setPhase(id);
    setMessage(`Put back ${name}.`);
  }, []);

  const putAllBack = useCallback(() => {
    handles.current.forEach((handle) => handle.reset());
    handles.current.clear();
    setPhases({});
    setMessage('Everything is back.');
  }, []);

  useEffect(() => {
    const running = handles.current;
    return () => {
      running.forEach((handle) => handle.reset());
      running.clear();
    };
  }, []);

  return { phases, message, breakIt, putBack, putAllBack };
};

export const BreakingProvider = BreakingContext.Provider;

interface BreakableProps {
  id: string;
  /** Read out as "Break {name}", so write it with its article: "the sign". */
  name: string;
  className?: string;
  children: ReactNode;
}

/**
 * A part of the page that breaks when it is clicked. The button lies over it and is not
 * part of what breaks, so it is still there afterwards to put the piece back.
 */
export const Breakable = ({ id, name, className = '', children }: BreakableProps) => {
  const breaking = useContext(BreakingContext);
  const target = useRef<HTMLDivElement>(null);
  if (!breaking) throw new Error('Breakable needs a BreakingProvider');
  const phase = breaking.phases[id];

  const onClick = () => {
    if (phase === 'gone') breaking.putBack(id, name);
    else if (!phase && target.current) breaking.breakIt(id, name, target.current);
  };

  return (
    <div className={`piece ${className}`}>
      <div ref={target} className="piece__content">
        {children}
      </div>
      <button
        type="button"
        className="piece__button"
        data-phase={phase}
        aria-label={`${phase === 'gone' ? 'Put back' : 'Break'} ${name}`}
        aria-disabled={phase === 'breaking'}
        onClick={onClick}
      >
        {phase === 'gone' && <span>Put it back</span>}
      </button>
    </div>
  );
};
