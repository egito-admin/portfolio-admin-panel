/** Whether what's typed in a text that's open is saved, with a way to try again. */
import type { useLiveText } from '../cv/useLive.ts';

type Doc = Pick<ReturnType<typeof useLiveText>, 'live' | 'error' | 'pending' | 'up'>;

/** `fixed` says why it can't change, for one that can't. */
export function SaveState({ doc: { live, error, pending, up }, fixed = null }: { doc: Doc; fixed?: string | null }) {
  const label = fixed ?? (error ? `Not saved: ${error}` : pending ? 'Saving…' : up ? 'Saved' : "Saved. Others' edits take a few seconds to show up.");
  return (
    <span className={`save-state ${error ? 'error' : pending ? 'saving' : 'saved'}`} title={error ?? undefined}>
      {label}
      {error && (
        <button type="button" className="small" onClick={() => live.flush().catch(() => {})}>
          Try again
        </button>
      )}
    </span>
  );
}
