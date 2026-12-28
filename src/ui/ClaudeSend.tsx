/**
 * The ways a request gets to Claude, once it's saved: its message copied to paste in a chat, a new
 * chat with it typed in, or the chat it was worked on in, which opens with the message copied, since no link can
 * type in one that exists. All of them in the app this person works in.
 */
import { useState } from 'react';
import { setChat, useClaudeApp } from '../claude.ts';
import { chatUrlOf, requestText, sameChatLink, textLink, type ClaudeApp } from '../content/claude.ts';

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

/** Copies a message and opens the chat it goes in. The copy comes first, since a page behind a new tab can't write to the clipboard. */
async function sendToChat(url: string, app: ClaudeApp, text: string, save: () => Promise<unknown>): Promise<void> {
  await navigator.clipboard.writeText(text);
  const tab = app === 'web' ? window.open('', '_blank') : null;
  if (tab) tab.opener = null;
  try {
    await save();
    if (tab) tab.location.href = sameChatLink(app, url);
    else if (app === 'desktop') window.location.href = sameChatLink(app, url);
  } catch (failure) {
    tab?.close();
    throw failure;
  }
}

interface SendProps {
  /** The request's, or what makes one as it's sent and gives its id. */
  id: string | (() => Promise<string>);
  /** What has to be saved before, if anything. */
  save?: () => Promise<unknown>;
  disabled?: boolean;
  /** Sending also saves a reply, which the buttons say. */
  isReply?: boolean;
  /** For a request that has a chat already: its link, once it's pasted, and what to say in it. */
  chat?: { url: string | null; text: string };
  /** Whether the message was copied. The caller keeps it, since saving a reply puts other buttons in place of these. */
  copied: boolean;
  onCopied: (copied: boolean) => void;
}

/** Both ways as buttons. */
export function SendButtons({ id, save, disabled, isReply, chat, copied, onCopied }: SendProps) {
  const app = useAppHere();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const send = async (by: SendBy | 'same') => {
    setBusy(true);
    setError(null);
    try {
      if (by === 'same') await sendToChat(chat!.url!, app, chat!.text, async () => save?.());
      else await sendToClaude(by, app, async () => (await save?.(), requestText(typeof id === 'string' ? id : await id())));
      onCopied(by !== 'open');
    } catch (failure) {
      setError((failure as Error).message);
    }
    setBusy(false);
  };
  return (
    <>
      <div className="row claude-send">
        {chat?.url ? (
          <button type="button" className="primary" disabled={busy || disabled} title="Copies the message and opens that chat, where you paste it" onClick={() => send('same')}>
            Continue in the same chat
          </button>
        ) : (
          <button type="button" className="primary" disabled={busy || disabled} title="To paste in a chat yourself, in any of Claude's apps" onClick={() => send('copy')}>
            {isReply ? 'Reply and copy' : copied ? 'Copied' : 'Copy'}
          </button>
        )}
        <button type="button" disabled={busy || disabled} title="Opens a new chat with the message typed in" onClick={() => send('open')}>
          {chat ? 'New chat' : isReply ? `Reply and ${APP_LABEL[app].toLowerCase()}` : APP_LABEL[app]}
        </button>
      </div>
      {chat && typeof id === 'string' && <ChatLink id={id} url={chat.url} />}
      {copied && !isReply && <p className="hint">Now paste it in Claude and send it.</p>}
      {error && <p className="error">{error}</p>}
    </>
  );
}

/** Where the link of the chat goes, once for each request. It's saved as soon as it's a chat's link. */
function ChatLink({ id, url }: { id: string; url: string | null }) {
  const [pasted, setPasted] = useState('');
  const [error, setError] = useState<string | null>(null);
  const save = (next: string | null) => setChat(id, next).then(() => (setPasted(''), setError(null)), (failure: Error) => setError(failure.message));
  const isWrong = pasted.trim() !== '' && !chatUrlOf(pasted);
  return url ? (
    <p className="hint">
      It goes on in the chat whose link you pasted.{' '}
      <button type="button" className="small ghost" onClick={() => void save(null)}>
        Use another chat
      </button>
      {error && <span className="error">{error}</span>}
    </p>
  ) : (
    <label className="claude-chat">
      <small>To go on in the chat you already have, paste its link here once</small>
      <input
        type="url"
        placeholder="https://claude.ai/chat/…"
        value={pasted}
        onChange={({ target: { value } }) => {
          setPasted(value);
          const next = chatUrlOf(value);
          if (next) void save(next);
        }}
      />
      {isWrong && <small className="warning">That isn't the link of a chat. It looks like https://claude.ai/chat/ and an ID.</small>}
      {error && <small className="error">{error}</small>}
    </label>
  );
}
