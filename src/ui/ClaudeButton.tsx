/**
 * Asking Claude to edit what's open: the button in an editor's bar, the box where the
 * request is written, and the steps that connect Claude the first time. The request is saved here and Claude opens on
 * this device with it typed in, for the person to send from their own account.
 */
import { useEffect, useState, type FormEvent } from 'react';
import { dropClips, MAX_FILES } from '../attachments.ts';
import { ask, stop, useConnection, useRequests } from '../claude.ts';
import { CLAUDE_CLIENT_ID, CONNECTOR_NAME } from '../config.ts';
import { chatLink, CONNECT_LINK, requestText, type SentFile, type Subject } from '../content/claude.ts';
import { useAttachments } from './Attachments.tsx';
import { AppSwitch, ClaudeFrame } from './ClaudeFrame.tsx';
import { ClaudeIcon } from './ClaudeIcon.tsx';
import { PastButton } from './ClaudePast.tsx';
import { APP_LABEL, sendToClaude, useAppHere, type SendBy } from './ClaudeSend.tsx';
import { Modal } from './Modal.tsx';
import { useNarrow } from './useNarrow.ts';

interface Props {
  subject: Subject;
  /** What it's called, like "Designer CV". */
  name: string;
  /** How many open comments it has, which Claude reads too. */
  comments: number;
  /** Saves what's typed, for Claude to start from. */
  ready: () => Promise<unknown>;
  /** What to know before asking, like which CVs a layout changes. */
  note?: string;
  /** What it's asked for when nothing is written and there are no comments. */
  usual?: string;
}

export type ClaudeStep = 'ask' | 'connect';

/** Apart from its box, since on a phone it's in a menu that closes once it's pressed. */
export function ClaudeButton({ onOpen, isWorking }: { onOpen: (step: ClaudeStep) => void; /** Claude is at work here already. */ isWorking: boolean }) {
  const first = useConnection().connected === false;
  const title = isWorking ? "Claude is working on this now. You can ask for more once it's done." : first ? 'Connect your Claude account, so it can edit this for you' : 'Tell Claude what to change here. It saves in the panel, under Editing.';
  return (
    <button type="button" className="claude-button" aria-label={first ? 'Connect Claude' : 'Edit with Claude'} title={title} disabled={isWorking} onClick={() => onOpen(first ? 'connect' : 'ask')}>
      <ClaudeIcon />
      <span>
        <span className="when-wide">{first ? 'Connect ' : 'Edit with '}</span>Claude
      </span>
    </button>
  );
}

const FROM_COMMENTS = 'Do what the open comments ask for.';

/**
 * The request to Claude, in a box over the editor (ClaudeFrame.tsx). The text and its
 * preview stay in reach, to read them and copy from them. What's written in it stays until Claude starts, also while
 * it's closed.
 */
export function ClaudeBox({ step, onStep, subject, name, comments, ready, note, usual }: Props & { step: ClaudeStep | null; onStep: (step: ClaudeStep | null) => void }) {
  const narrow = useNarrow();
  const [words, setWords] = useState('');
  const [files, setFiles] = useState<SentFile[]>([]);
  /** The request on its way out. */
  const [isSending, setIsSending] = useState(false);
  const [failure, setError] = useState<string | null>(null);
  /** The saved request, and whether it was copied rather than opened. */
  const [sent, setSent] = useState<{ id: string; copied: boolean } | null>(null);
  const app = useAppHere();
  const attached = useAttachments({
    files,
    most: MAX_FILES,
    game: subject.game,
    add: (file) => setFiles((now) => [...now, file]),
    takeOut: (file) => {
      setFiles((now) => now.filter((other) => other !== file));
      if (file.object) void dropClips([file.object]);
    },
    isOff: isSending || sent !== null,
  });
  const busy = isSending || attached.busy;
  const error = failure ?? attached.error;
  const otherwise = comments > 0 ? FROM_COMMENTS : usual;
  const canSend = !busy && (words.trim() !== '' || otherwise !== undefined);

  const requests = useRequests();
  const request = requests.find(({ id }) => id === sent?.id);
  const hasStarted = Boolean(request?.startedAt);
  const isCanceled = Boolean(request?.stoppedAt);
  useEffect(() => {
    if (!hasStarted && !isCanceled) return;
    setSent(null);
    setError(null);
    if (!hasStarted) return;
    // Claude's work is what there is to see from here on.
    setWords('');
    setFiles([]);
    onStep(null);
    // `onStep` is made anew on each draw, and the work is told once.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hasStarted, isCanceled]);

  const send = async (how: SendBy) => {
    if (!canSend) return;
    setIsSending(true);
    setError(null);
    try {
      await sendToClaude(how, app, async () => {
        const id = crypto.randomUUID();
        await ready();
        await ask(id, subject, words.trim() || otherwise!, files);
        setSent({ id, copied: how === 'copy' });
        return requestText(id);
      });
    } catch (failure) {
      setError((failure as Error).message);
    }
    setIsSending(false);
  };

  if (step === 'connect') return <ConnectDialog onClose={() => onStep(words || files.length ? 'ask' : null)} />;
  if (!step) return null;

  /** At the bottom right of both steps. */
  const switcher = <AppSwitch onError={setError} />;

  const asking = (
    <form onSubmit={(event: FormEvent) => (event.preventDefault(), void send('copy'))}>
      {note && <p className="claude-note">{note}</p>}
      <textarea
        autoFocus
        aria-label="What should Claude change?"
        rows={narrow ? 3 : 6}
        maxLength={4000}
        value={words}
        onChange={(event) => setWords(event.target.value)}
        onPaste={attached.onPaste}
        placeholder={otherwise ? `What should Claude change? Leave it empty for: ${otherwise}` : 'What should Claude change? Like: make the summary shorter, and say which games are out'}
      />
      {attached.list}
      <div className="row claude-along">
        {attached.button}
        {comments > 0 && <small>{comments === 1 ? 'The open comment goes along.' : `The ${comments} open comments go along.`}</small>}
      </div>
      <p className="hint">It goes to your own Claude account. You pick the model and the effort there, beside the message box, before you send.</p>
      {error && <p className="error">{error}</p>}
      <div className="row claude-send">
        <button type="submit" className="primary" disabled={!canSend} title="To paste in a chat yourself, in any of Claude's apps">
          Copy
        </button>
        <button type="button" disabled={!canSend} title="Opens a new chat with the request typed in" onClick={() => send('open')}>
          {APP_LABEL[app]}
        </button>
      </div>
      <div className="row claude-foot">
        <button type="button" className="ghost small" onClick={() => onStep('connect')}>
          How to connect Claude
        </button>
        <PastButton subject={subject} name={name} />
        {switcher}
      </div>
    </form>
  );

  const sending = sent && (
    <>
      <p>
        <strong>{sent.copied ? 'Now paste it in Claude and send it.' : 'Now press send in Claude.'}</strong>
      </p>
      <p>Before that, pick the model and the effort beside its message box. The text here is locked while Claude works, and each edit shows up as it's saved.</p>
      <p className="hint">Claude may ask to use the {CONNECTOR_NAME} connector. Allow it there. If it says it doesn't have it, connect it again from your picture at the top right.</p>
      <p>{sent.copied ? 'Need it again?' : "Didn't open?"}</p>
      <div className="row">
        <button type="button" className="small" title="To paste in a chat yourself" onClick={() => navigator.clipboard.writeText(requestText(sent.id)).then(() => setSent({ ...sent, copied: true }), (failure: Error) => setError(failure.message))}>
          Copy
        </button>
        <a className="button small" href={chatLink(app, sent.id)} target={app === 'web' ? '_blank' : undefined} rel="noreferrer">
          {APP_LABEL[app]}
        </a>
      </div>
      {error && <p className="error">{error}</p>}
      <div className="row claude-foot">
        <button type="button" title="Forgets this request and goes back to what you wrote" onClick={() => stop(sent.id).catch((failure: Error) => setError(failure.message))}>
          Change the request
        </button>
        {switcher}
      </div>
    </>
  );

  return (
    <ClaudeFrame
      id="claude-box"
      title={`Edit ${name}`}
      label={`Edit ${name} with Claude`}
      closeTitle="Close. What you wrote stays."
      isShort={sent !== null}
      onClose={() => onStep(null)}
      popups={attached.popups}
      isOver={attached.isOver}
      drop={attached.drop}
    >
      {sending ?? asking}
    </ClaudeFrame>
  );
}

/** Adding the connector to someone's Claude account, step by step. It notices by itself when it's done. */
export function ConnectDialog({ onClose }: { onClose: () => void }) {
  const { connected, error, look } = useConnection();
  const [copied, setCopied] = useState(false);
  const [asked, setAsked] = useState(false);
  // Allowing it happens in another tab.
  useEffect(() => {
    const back = () => !document.hidden && void look();
    window.addEventListener('focus', back);
    document.addEventListener('visibilitychange', back);
    return () => {
      window.removeEventListener('focus', back);
      document.removeEventListener('visibilitychange', back);
    };
  }, [look]);
  const copy = async () => {
    await navigator.clipboard.writeText(CLAUDE_CLIENT_ID);
    setCopied(true);
  };

  return (
    <Modal title="Connect Claude" onClose={onClose}>
      {connected && <p className="success">Your Claude account is connected.{asked ? '' : " Do this again only if Claude says it doesn't have the connector."}</p>}
      <ol className="connect-steps">
        <li>
          <p>Copy this ID. Claude asks for it in the next step.</p>
          {CLAUDE_CLIENT_ID ? (
            <div className="row">
              <code>{CLAUDE_CLIENT_ID}</code>
              <button type="button" className="small" onClick={copy}>
                {copied ? 'Copied' : 'Copy'}
              </button>
            </div>
          ) : (
            <p className="error">The ID isn't in the panel's config.ts yet. The Owner finds it in Supabase, under Authentication, OAuth Apps.</p>
          )}
        </li>
        <li>
          <p>
            Open Claude's settings. The connector's name and address are filled in. Choose <strong>Your own OAuth client</strong>, paste the ID, leave the secret empty, and add it.
          </p>
          <a className="button" href={CONNECT_LINK} target="_blank" rel="noreferrer" onClick={() => setAsked(true)}>
            <ClaudeIcon />
            Open Claude's settings
          </a>
        </li>
        <li>
          <p>
            Press <strong>Connect</strong> there. It brings you to this panel in that tab, where you press <strong>Allow</strong>.
          </p>
        </li>
      </ol>
      <p className="hint">You do this once, and it works in every Claude app where you're signed in. A Free account can have one connector of this kind, and this would be it.</p>
      {error && <p className="error">{error}</p>}
      <div className="row modal-actions">
        <button type="button" className={connected ? 'primary' : ''} onClick={onClose}>
          {connected ? 'Done' : 'Close'}
        </button>
      </div>
    </Modal>
  );
}

/** Whether Claude is connected, with a button for each way, in the account menu. */
export function ClaudeConnection({ onConnect, onDisconnect }: { onConnect: () => void; onDisconnect: () => void }) {
  const { connected, error } = useConnection();
  return (
    <section className="claude-connection" aria-label="Claude">
      <header>
        <ClaudeIcon />
        <strong>Claude</strong>
        {connected !== null && <span className={`claude-status${connected ? ' on' : ''}`}>{connected ? 'Connected' : 'Not connected'}</span>}
      </header>
      <small>{connected ? 'It edits a CV or a game when you ask it to there.' : 'Connect your own account, to ask it for edits to a CV or a game.'}</small>
      {connected ? (
        <button type="button" onClick={onDisconnect}>
          Disconnect
        </button>
      ) : (
        <button type="button" onClick={onConnect}>
          Connect
        </button>
      )}
      {error && <small className="error">{error}</small>}
    </section>
  );
}

/** Asks before ending the connection, and stays open to say so if that fails. */
export function DisconnectDialog({ onClose }: { onClose: () => void }) {
  const { connected, error, disconnect } = useConnection();
  const [busy, setBusy] = useState(false);
  const isDone = connected === false;
  useEffect(() => {
    if (isDone) onClose();
  }, [isDone, onClose]);
  return (
    <Modal title="Disconnect Claude?" onClose={onClose}>
      <p>Claude can't read or edit anything here until you connect it again. What it already changed stays.</p>
      {error && <p className="error">{error}</p>}
      <div className="row modal-actions">
        <button type="button" autoFocus onClick={onClose}>
          Cancel
        </button>
        <button type="button" className="danger-solid" disabled={busy} onClick={() => (setBusy(true), void disconnect().finally(() => setBusy(false)))}>
          Disconnect
        </button>
      </div>
    </Modal>
  );
}
