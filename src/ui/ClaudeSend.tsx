/**
 * The two ways a request gets to Claude, once it's saved: its message copied to paste in a chat,
 * or a new chat with it typed in, in the app this person works in. The same message works again in
 * the chat it was sent in.
 */
import { useState } from 'react';
import { useClaudeApp } from '../claude.ts';
import { requestText, textLink, type ClaudeApp } from '../content/claude.ts';

/** On phones and tablets there's no desktop app, and no link opens a chat in the phone app. */
export const onComputer = () => !matchMedia('(pointer: coarse)').matches;
export const APP_LABEL: Record<ClaudeApp, string> = { desktop: 'Open the app', web: 'Open claude.ai' };

/** The app its button opens on this device. */
export function useAppHere(): ClaudeApp {
  const [picked] = useClaudeApp();
  return onComputer() ? picked : 'web';
}

export type SendBy = 'copy' | 'open';

/** Takes a request to Claude. `save` runs first and gives the message for its chat. */
export async function sendToClaude(by: SendBy, app: ClaudeApp, save: () => Promise<string>): Promise<void> {
  // Opened in the click itself, since browsers block one that opens later.
  const tab = by === 'open' && app === 'web' ? window.open('', '_blank') : null;
  if (tab) tab.opener = null;
  try {
    const text = await save();
    if (by === 'copy') await navigator.clipboard.writeText(text);
    else if (app === 'desktop') window.location.href = textLink(app, text);
    // Without a tab the browser blocked it, and copying still works.
    else if (tab) tab.location.href = textLink(app, text);
  } catch (failure) {
    tab?.close();
    throw failure;
  }
}

interface SendProps {
  id: string;
  /** What has to be saved before, if anything. */
  save?: () => Promise<unknown>;
  disabled?: boolean;
  /** Sending also saves a reply, which the buttons say. */
  isReply?: boolean;
  /** Whether the message was copied. The caller keeps it, since saving a reply puts other buttons in place of these. */
  copied: boolean;
  onCopied: (copied: boolean) => void;
}

/** Both ways as buttons. */
export function SendButtons({ id, save, disabled, isReply, copied, onCopied }: SendProps) {
  const app = useAppHere();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const send = async (by: SendBy) => {
    setBusy(true);
    setError(null);
    try {
      await sendToClaude(by, app, async () => (await save?.(), requestText(id)));
      onCopied(by === 'copy');
    } catch (failure) {
      setError((failure as Error).message);
    }
    setBusy(false);
  };
  return (
    <>
      <div className="row claude-send">
        <button type="button" className="primary" disabled={busy || disabled} title="To paste in a chat yourself, in any of Claude's apps" onClick={() => send('copy')}>
          {isReply ? 'Reply and copy' : copied ? 'Copied' : 'Copy'}
        </button>
        <button type="button" disabled={busy || disabled} title="Opens a new chat with the message typed in" onClick={() => send('open')}>
          {isReply ? `Reply and ${APP_LABEL[app].toLowerCase()}` : APP_LABEL[app]}
        </button>
      </div>
      {copied && !isReply && <p className="hint">Now paste it in Claude and send it.</p>}
      {error && <p className="error">{error}</p>}
    </>
  );
}
