/**
 * From an editor to its card on the Changes page, compared before and after. The card's Edit
 * button is the way back.
 */
import { useState } from 'react';
import { cardPath } from '../content/cardRoute.ts';

/** `card` is null while nothing of it waits there. `ready` saves what's typed, so the card has it. */
export function ChangesButton({ card, ready }: { card: string | null; ready: () => Promise<unknown> }) {
  const [busy, setBusy] = useState(false);
  const go = async () => {
    setBusy(true);
    // An edit that can't be saved now says so in the editor, and is tried again when it closes.
    await ready().catch(() => {});
    window.location.hash = cardPath({ id: card! });
  };
  return (
    <button type="button" disabled={!card || busy} title={card ? 'What changed here, before and after, on its card on the Changes page' : 'Nothing here is waiting on the Changes page'} onClick={go}>
      See in Changes
    </button>
  );
}
