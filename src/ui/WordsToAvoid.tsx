/**
 * The words the checks look for, as two lists of bubbles. Enter in the box under a list adds
 * what's typed, a click on a bubble edits it, and its X takes it out. Each change is saved
 * right away.
 */
import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { changeRules } from '../cv/api.ts';
import type { Rules } from '../cv/checks.ts';
import { addWords, removeWord, renameWord, wordsIn, type WordsChange } from '../cv/words.ts';
import { Modal } from './Modal.tsx';

const LISTS: { kind: keyof Rules; title: string; help: string }[] = [
  {
    kind: 'never',
    title: 'Never on any CV',
    help: "For names that have to stay private, like a confidential client. A CV with one of these can't be put on the site or locked as sent until it's taken out.",
  },
  {
    kind: 'studio',
    title: 'Not in what a CV says about Ludomancer',
    help: "For words Ludomancer's rules leave out. They're only looked for in the entries that mention Ludomancer, and they give a warning that you can go past.",
  },
];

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

function WordList({ title, help, words, onChange }: { title: string; help: string; words: string[]; onChange: (change: WordsChange) => void }) {
  const [text, setText] = useState('');
  const add = () => {
    if (text.trim()) onChange(addWords([text]));
    setText('');
  };
  return (
    <section className="words">
      <h3>{title}</h3>
      <p className="hint">{help}</p>
      {words.length > 0 && (
        <ul aria-label={title}>
          {words.map((word) => (
            <Word key={word} word={word} onChange={onChange} />
          ))}
        </ul>
      )}
      <input
        aria-label={`Add to "${title}"`}
        placeholder="Type a word or phrase and press Enter"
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
    </section>
  );
}

export function WordsToAvoid({ rules, onSaved, onClose }: { rules: Rules; onSaved: () => void; onClose: () => void }) {
  const [lists, setLists] = useState(rules);
  const [error, setError] = useState<string | null>(null);
  /** The changes on their way, one after the other. False once one failed. */
  const saving = useRef(Promise.resolve(true));

  const change = (kind: keyof Rules, work: WordsChange) => {
    setLists((shown) => ({ ...shown, [kind]: work(shown[kind]) }));
    setError(null);
    saving.current = saving.current.then(async () => {
      try {
        await changeRules(kind, work);
        return true;
      } catch (failure) {
        setError(`${(failure as Error).message}. Your last change isn't saved.`);
        return false;
      }
    });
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
      <p>These lists catch a mistake before it reaches an employer. The panel looks for their words in every CV and shows what it finds in the CV's Checks tab. Only the Owner and Admins can see them.</p>
      {LISTS.map(({ kind, title, help }) => (
        <WordList key={kind} title={title} help={help} words={lists[kind]} onChange={(work) => change(kind, work)} />
      ))}
      {error && <p className="error">{error}</p>}
      <div className="row modal-actions">
        <button type="button" className="primary" onClick={close}>
          Done
        </button>
      </div>
    </Modal>
  );
}
