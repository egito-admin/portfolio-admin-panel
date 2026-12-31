/**
 * A cover letter as it goes in a form's box: its words, how many there are, and a
 * button that copies them. A letter with a page can also get a version that's only this text,
 * to change on its own.
 */
import { useEffect, useState } from 'react';
import type { CvDocument } from '../cv/api.ts';
import type { Source } from '../cv/files.ts';
import { countWords } from '../cv/source.ts';
import { wordsOf } from '../cv/typst.ts';

/** A letter's words: its own text, or what its page says. */
function useWords(text: string | null, source: Source | null): { words: string | null; error: string | null } {
  const [read, setRead] = useState<{ words: string | null; error: string | null }>({ words: null, error: null });
  useEffect(() => {
    if (text !== null || !source) return;
    let isHere = true;
    wordsOf(source).then(
      (words) => isHere && setRead({ words, error: null }),
      // The last words that could be read stay, like the page does.
      (failure: Error) => isHere && setRead((before) => ({ ...before, error: failure.message })),
    );
    return () => {
      isHere = false;
    };
  }, [text, source]);
  return text === null ? read : { words: text, error: null };
}

interface Props {
  /** The text of a letter that's only words, or null for one with a page. */
  text: string | null;
  source: Source | null;
  /** The versions of it that are only text. */
  versions: CvDocument[];
  /** Makes one more. Left out where there's nothing to make it from. */
  onMake?: (words: string) => void;
  /** Turns it into an email. Only for a letter that's only words. */
  onEmail?: () => void;
}

export function LetterWords({ text, source, versions, onMake, onEmail }: Props) {
  const { words, error } = useWords(text, source);
  const [copied, setCopied] = useState<string | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const copy = () =>
    navigator.clipboard.writeText(words!).then(
      () => (setCopied(words), setFailure(null)),
      () => setFailure('The browser blocked copying. Select the text and copy it yourself.'),
    );
  return (
    <>
      <div className="cv-page-bar">
        <button type="button" className="primary" disabled={!words || error !== null} onClick={copy}>
          {copied !== null && copied === words ? 'Copied' : 'Copy the text'}
        </button>
        {onMake && (
          <button type="button" disabled={!words || error !== null} title="A copy that's only this text, to change for a form" onClick={() => onMake(words!)}>
            Make a text version
          </button>
        )}
        {onEmail && (
          <button type="button" title="Moves it to the emails, with fields for who it's to, the subject and what's attached" onClick={onEmail}>
            Turn it into an email
          </button>
        )}
        {words !== null && (
          <small className="hint">
            {countWords([words])} words, {words.length.toLocaleString('en-US')} characters
          </small>
        )}
      </div>
      {versions.length > 0 && (
        <p className="hint">
          Text versions made from it:{' '}
          {versions.map((version, index) => (
            <span key={version.id}>
              {index > 0 && ', '}
              <a href={`#/cvs/${version.id}`}>{version.name}</a>
            </span>
          ))}
        </p>
      )}
      {(failure ?? error) && <p className="error">{failure ?? error}</p>}
      <div className="side-panel letter-words">{words === null ? !error && <p className="empty">Reading the letter…</p> : words || <p className="empty">It has no words yet.</p>}</div>
    </>
  );
}
