/** Copies something to paste in a form. It keeps saying so, which shows how far someone got down a list. */
import { useState } from 'react';
import { faCheck } from '@fortawesome/free-solid-svg-icons/faCheck';
import { faCopy } from '@fortawesome/free-solid-svg-icons/faCopy';
import { copyWords } from './copying.ts';
import { Icon } from './Sidebar.tsx';

interface Props {
  /** What it copies, or how to get it when that takes a moment. */
  text: string | (() => Promise<string>);
  /** The same with its look, for where that can be pasted. Goes with a `text` that takes a moment. */
  html?: () => Promise<string>;
  /** What it is, for a screen reader. */
  about: string;
  label?: string;
  /** What it says once it's copied. */
  done?: string;
  /** The main thing to do where it is. */
  isMain?: boolean;
}

export function CopyButton({ text, html, about, label = 'Copy', done = 'Copied', isMain = false }: Props) {
  /** What was copied, so it says "Copy" again once that changes. */
  const [copied, setCopied] = useState<Props['text'] | null>(null);
  const [isBusy, setIsBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const copy = async () => {
    setIsBusy(true);
    setError(null);
    try {
      await copyWords(text, html);
      setCopied(() => text);
    } catch (failure) {
      setError((failure as Error).message);
    }
    setIsBusy(false);
  };
  const isCopied = copied !== null && (typeof text !== 'string' || copied === text);
  return (
    <>
      <button type="button" className={`${isMain ? 'primary' : 'small'} with-icon copy-button ${isCopied ? 'done' : ''}`} aria-label={`${label}: ${about}`} disabled={isBusy} onClick={() => void copy()}>
        <Icon of={isCopied ? faCheck : faCopy} />
        <span aria-live="polite">{isBusy ? 'Copying…' : isCopied ? done : label}</span>
      </button>
      {error && <small className="error">{error}</small>}
    </>
  );
}
