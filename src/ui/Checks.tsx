/** What the checks say about a CV, a letter or an email, each with the way to its lines. */
import type { Check } from '../cv/checks.ts';

const MARKS = { ok: '✓', warn: '!', block: '✕' };

export function Checks({ noun, checks, onGo, onWords }: { noun: string; checks: Check[]; onGo: (line: number) => void; onWords: () => void }) {
  return (
    <div className="side-panel">
      <ul className="cv-checks">
        {checks.map((check) => (
          <li key={check.id} className={check.level}>
            <span className="cv-check-mark" aria-label={{ ok: 'Passed', warn: 'Have a look', block: 'Has to be fixed' }[check.level]}>
              {MARKS[check.level]}
            </span>
            <div>
              {check.label}
              {check.found.map((item, index) => (
                <p key={index}>
                  {item.message}{' '}
                  {item.line && (
                    <button type="button" className="ghost small" onClick={() => onGo(item.line!)}>
                      Line {item.line}
                    </button>
                  )}
                </p>
              ))}
            </div>
          </li>
        ))}
      </ul>
      <p className="hint">The ones marked ✕ stop the {noun} from {noun === 'CV' ? 'going to the site or ' : ''}being locked as sent. They never stop you from saving. Nothing here can tell whether a claim is true, so read it once before it goes out.</p>
      <button type="button" onClick={onWords}>
        Words to avoid
      </button>
    </div>
  );
}
