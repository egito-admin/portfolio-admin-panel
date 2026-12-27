/** Copies something to paste in a form. It keeps saying so, which shows how far someone got down a list. */
import { useState } from 'react';
import { faCheck } from '@fortawesome/free-solid-svg-icons/faCheck';
import { faCopy } from '@fortawesome/free-solid-svg-icons/faCopy';
import { Icon } from './Sidebar.tsx';

interface Props {
  /** What it copies, or how to get it when that takes a moment. */
  text: string | (() => Promise<string>);
  /** What it is, for a screen reader. */
  about: string;
  label?: string;
  /** What it says once it's copied. */
  done?: string;
}

export function CopyButton({ text, about, label = 'Copy', done = 'Copied' }: Props) {
  /** What was copied, so it says "Copy" again once that changes. */
  const [copied, setCopied] = useState<Props['text'] | null>(null);
  const [isBusy, setIsBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const copy = async () => {
    setIsBusy(true);
    setError(null);
    let failure: Error | null = null;
    try {
      if (typeof text === 'string') await navigator.clipboard.writeText(text);
      else {
        // The browser only allows a copy at the click, so it gets a promise of the words.
        const words = text().catch((problem: Error) => {
          failure = problem;
          throw problem;
        });
        await navigator.clipboard.write([new ClipboardItem({ 'text/plain': words.then((found) => new Blob([found], { type: 'text/plain' })) })]);
      }
      setCopied(() => text);
    } catch {
      setError((failure as Error | null)?.message ?? 'The browser blocked copying. Select the text and copy it yourself.');
    }
    setIsBusy(false);
  };
  const isCopied = copied !== null && (typeof text !== 'string' || copied === text);
  return (
    <>
      <button type="button" className={`small with-icon copy-button ${isCopied ? 'done' : ''}`} aria-label={`${label}: ${about}`} disabled={isBusy} onClick={() => void copy()}>
        <Icon of={isCopied ? faCheck : faCopy} />
        <span aria-live="polite">{isBusy ? 'Copying…' : isCopied ? done : label}</span>
      </button>
      {error && <small className="error">{error}</small>}
    </>
  );
}
