/**
 * A list of words as bubbles. Enter in the box under it adds what's typed, a click on a bubble edits
 * it, and its X takes it out. It says what changed, and whoever shows it saves that.
 */
import { useState, type KeyboardEvent } from 'react';
import { addWords, removeWord, renameWord, wordsIn, type WordsChange } from '../cv/words.ts';

/** A text box that Enter finishes, and Escape leaves without closing the pop-up around it. */
export const keys = (finish: () => void, leave: (event: KeyboardEvent) => void) => (event: KeyboardEvent) => {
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

export function WordList({ label, placeholder = 'Type a word or phrase and press Enter', words, autoFocus, onChange }: ListProps) {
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
