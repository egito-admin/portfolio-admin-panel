/**
 * The words the checks look for in CVs and in the site's games: names that stay private, and
 * a list for each company with words of its own to leave out. Admins pick those companies
 * here, from the ones the site already names or by typing another. Everything comes from the
 * database, so the panel's code, which is public, names no company and no word.
 *
 * The lists are bubbles. Enter in the box under one adds what's typed, a click on a bubble
 * edits it, and its X takes it out. Each change is saved right away.
 */
import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { useAuth } from '../auth.tsx';
import { mentions } from '../content/avoid.ts';
import { readFields, splitMdx } from '../content/mdx.ts';
import { atLeast } from '../content/paths.ts';
import { addCompany, changeCompany, changeNames, loadRules, removeCompany, type CompanyChange } from '../cv/api.ts';
import { useNews } from '../news.ts';
import type { Company, Rules } from '../cv/checks.ts';
import { addWords, removeWord, renameWord, wordsIn, type WordsChange } from '../cv/words.ts';
import { useWorkspace } from '../workspace.tsx';
import { Modal } from './Modal.tsx';

/** A text box that Enter finishes, and Escape leaves without closing the pop-up around it. */
const keys = (finish: () => void, leave: (event: KeyboardEvent) => void) => (event: KeyboardEvent) => {
  if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
    event.preventDefault();
    finish();
  }
  if (event.key === 'Escape') leave(event);
};

function Word({ word, onChange }: { word: string; onChange: (change: WordsChange) => void }) {
  const [text, setText] = useState<string | null>(null);
  const finish = () => {
    if (text !== null && text !== word) onChange(renameWord(word, text));
    setText(null);
  };
  if (text !== null) {
    return (
      <li className="word editing">
        <input
          aria-label={`Change "${word}"`}
          autoFocus
          size={Math.max(4, text.length + 1)}
          value={text}
          onChange={(event) => setText(event.target.value)}
          onBlur={finish}
          onKeyDown={keys(finish, (event) => {
            event.stopPropagation();
            setText(null);
          })}
        />
      </li>
    );
  }
  return (
    <li className="word">
      <button type="button" title="Click to change it" onClick={() => setText(word)}>
        {word}
      </button>
      <button type="button" className="word-remove" aria-label={`Remove "${word}"`} title="Remove" onClick={() => onChange(removeWord(word))}>
        ✕
      </button>
    </li>
  );
}

interface ListProps {
  /** What the list is, for a screen reader. */
  label: string;
  placeholder?: string;
  words: string[];
  autoFocus?: boolean;
  onChange: (change: WordsChange) => void;
}

function WordList({ label, placeholder = 'Type a word or phrase and press Enter', words, autoFocus, onChange }: ListProps) {
  const [text, setText] = useState('');
  const add = () => {
    if (text.trim()) onChange(addWords([text]));
    setText('');
  };
  return (
    <>
      {words.length > 0 && (
        <ul aria-label={label}>
          {words.map((word) => (
            <Word key={word} word={word} onChange={onChange} />
          ))}
        </ul>
      )}
      <input
        aria-label={`Add to "${label}"`}
        autoFocus={autoFocus}
        placeholder={placeholder}
        enterKeyHint="done"
        value={text}
        onChange={(event) => setText(event.target.value)}
        onBlur={add}
        onPaste={(event) => {
          const pasted = event.clipboardData.getData('text');
          if (!pasted.trim().includes('\n')) return;
          event.preventDefault();
          onChange(addWords(wordsIn(pasted)));
        }}
        onKeyDown={keys(add, (event) => {
          if (!text) return;
          event.stopPropagation();
          setText('');
        })}
      />
    </>
  );
}

/** A company's words, with what's rarely changed folded under them. */
function CompanyWords({ company, isNew, onChange, onRemove }: { company: Company; isNew: boolean; onChange: (change: CompanyChange) => void; onRemove: () => void }) {
  const { name, aliases, words, approves } = company;
  const [text, setText] = useState(name);
  const [removing, setRemoving] = useState(false);
  useEffect(() => setText(name), [name]);
  const rename = () => {
    const next = text.trim().replace(/\s+/g, ' ');
    if (next && next !== name) onChange(() => ({ name: next }));
    else setText(name);
  };
  return (
    <section className="words company">
      <h4>{name}</h4>
      <WordList label={`Words left out for ${name}`} words={words} autoFocus={isNew} onChange={(change) => onChange((now) => ({ words: change(now.words) }))} />
      <details>
        <summary>Settings for {name}</summary>
        <label className="field">
          <span>Name</span>
          <input value={text} maxLength={80} onChange={(event) => setText(event.target.value)} onBlur={rename} onKeyDown={keys(rename, (event) => {
            if (text === name) return;
            event.stopPropagation();
            setText(name);
          })} />
        </label>
        <div className="field">
          <span>Also written as</span>
          <WordList label={`Other names for ${name}`} placeholder="Type another name and press Enter" words={aliases} onChange={(change) => onChange((now) => ({ aliases: change(now.aliases) }))} />
          <small className="hint">A post or CV entry with any of these names, or the one above, is checked for the words.</small>
        </div>
        <label className="check-field">
          <input type="checkbox" checked={approves} onChange={(event) => {
            const { checked } = event.target;
            onChange(() => ({ approves: checked }));
          }} />
          It approves CVs that mention it, in writing
        </label>
        <small className="hint">Putting one of those CVs on the site then asks for the date it was approved.</small>
        <div className="row">
          {removing ? (
            <>
              <span>Remove {name} and its {words.length === 1 ? 'word' : `${words.length} words`}?</span>
              <button type="button" className="danger" onClick={onRemove}>
                Remove
              </button>
              <button type="button" autoFocus onClick={() => setRemoving(false)}>
                Keep
              </button>
            </>
          ) : (
            <button type="button" className="danger" onClick={() => (words.length ? setRemoving(true) : onRemove())}>
              Remove {name}
            </button>
          )}
        </div>
      </details>
    </section>
  );
}

/** The companies the site names: its client tags, and the studios its games say they're made by. */
function useSiteCompanies(): { name: string; aliases: string[] }[] {
  const { tags, pages } = useWorkspace();
  return useMemo(() => {
    const clients = Object.entries(tags ?? {}).filter(([, tag]) => tag.category === 'client').map(([id, { label }]) => ({ name: label, aliases: id.toLowerCase() === label.toLowerCase() ? [] : [id] }));
    const makers = [...pages.values()].map((page) => readFields(splitMdx(page).frontmatter).madeBy).filter((name): name is string => typeof name === 'string' && name.trim() !== '');
    return [...clients, ...[...new Set(makers)].filter((name) => !clients.some((client) => mentions(name, client))).map((name) => ({ name, aliases: [] }))];
  }, [tags, pages]);
}

function AddCompany({ companies, onAdd }: { companies: Company[]; onAdd: (name: string, aliases: string[]) => void }) {
  const [text, setText] = useState('');
  const left = useSiteCompanies().filter(({ name, aliases }) => !companies.some((company) => [name, ...aliases].some((called) => mentions(called, company))));
  const add = () => {
    const name = text.trim().replace(/\s+/g, ' ');
    if (name) onAdd(name, []);
    setText('');
  };
  return (
    <div className="words">
      <h4>Add a company</h4>
      {left.length > 0 && (
        <div className="chips">
          {left.map(({ name, aliases }) => (
            <button key={name} type="button" className="chip" onClick={() => onAdd(name, aliases)}>
              + {name}
            </button>
          ))}
        </div>
      )}
      <input aria-label="Another company" placeholder="Type another company and press Enter" enterKeyHint="done" maxLength={80} value={text} onChange={(event) => setText(event.target.value)} onKeyDown={keys(add, (event) => {
        if (!text) return;
        event.stopPropagation();
        setText('');
      })} />
    </div>
  );
}

export function WordsToAvoid({ rules, onSaved, onClose }: { rules: Rules; onSaved: () => void; onClose: () => void }) {
  const [never, setNever] = useState(rules.never);
  const [companies, setCompanies] = useState(rules.companies);
  /** The company that was just added, whose box is ready to type in. */
  const [added, setAdded] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  /** The changes on their way, one after the other. False once one failed. */
  const saving = useRef(Promise.resolve(true));

  const save = (work: () => Promise<void>) => {
    setError(null);
    saving.current = saving.current.then(async () => {
      try {
        await work();
        return true;
      } catch (failure) {
        setError(`${(failure as Error).message}. Your last change isn't saved.`);
        // What's shown goes back to what's saved.
        await loadRules().then((now) => (setNever(now.never), setCompanies(now.companies)), () => {});
        return false;
      }
    });
  };
  // Someone else can have them open too. Not over a change of one's own that's on its way.
  useNews('words', () => void saving.current.then(async () => {
    const now = await loadRules();
    setNever(now.never);
    setCompanies(now.companies);
  }).catch(() => {}));
  const change = (id: string, work: CompanyChange) => {
    setCompanies((shown) => shown.map((company) => (company.id === id ? { ...company, ...work(company) } : company)));
    save(() => changeCompany(id, work));
  };
  const close = async () => {
    // Leaving the box adds what's still typed in it, and the pop-up may go before that happens.
    (document.activeElement as HTMLElement | null)?.blur();
    if (await saving.current) onClose();
    saving.current = Promise.resolve(true);
  };
  const saved = useRef(onSaved);
  saved.current = onSaved;
  useEffect(() => () => saved.current(), []);

  return (
    <Modal title="Words to avoid" onClose={close}>
      <p>The panel looks for these in every CV, game and setting, and shows what it finds where you edit them. Only the Owner and Admins can see the lists. Moderators and Editors only see the words that are already in a game.</p>
      <section className="words">
        <h3>Never on the site or a CV</h3>
        <p className="hint">For names that have to stay private, like a confidential client. A game or setting with one of these can't be published, and a CV with one can't be put on the site or locked as sent, until it's taken out.</p>
        <WordList label="Never on the site or a CV" words={never} onChange={(work) => {
          setNever(work);
          save(() => changeNames(work));
        }} />
      </section>
      <section className="words">
        <h3>Left out for a company</h3>
        <p className="hint">For words a company doesn't want in what's said about its games. Each company has its own list, only looked for in the posts and CV entries that mention it. They give a warning that you can go past.</p>
        {companies.map((company) => (
          <CompanyWords key={company.id} company={company} isNew={company.id === added} onChange={(work) => change(company.id, work)} onRemove={() => {
            setCompanies((shown) => shown.filter(({ id }) => id !== company.id));
            save(() => removeCompany(company.id));
          }} />
        ))}
        <AddCompany companies={companies} onAdd={(name, aliases) =>
          save(async () => {
            const company = await addCompany(name, aliases);
            setAdded(company.id);
            setCompanies((shown) => [...shown, company]);
          })
        } />
      </section>
      {error && <p className="error">{error}</p>}
      <div className="row modal-actions">
        <button type="button" className="primary" onClick={close}>
          Done
        </button>
      </div>
    </Modal>
  );
}

/** Opens the lists from outside the CVs. Only for who can see them. */
export function WordsButton({ onSaved }: { onSaved: () => void }) {
  const { role } = useAuth();
  const [rules, setRules] = useState<Rules | null>(null);
  const [error, setError] = useState<string | null>(null);
  if (!atLeast(role, 'admin')) return null;
  const open = () => {
    setError(null);
    loadRules().then(setRules, (failure: Error) => setError(failure.message));
  };
  return (
    <>
      <button type="button" className="small" title="The names and words the panel looks for in games, settings and CVs" onClick={open}>
        Words to avoid
      </button>
      {error && <span className="error">{error}</span>}
      {rules && <WordsToAvoid rules={rules} onSaved={onSaved} onClose={() => setRules(null)} />}
    </>
  );
}
