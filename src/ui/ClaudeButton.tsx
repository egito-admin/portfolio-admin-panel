/**
 * Asking Claude to edit what's open: the button in an editor's bar, the box where the
 * request is written, and the steps that connect Claude the first time. The request is saved here and Claude opens on
 * this device with it typed in, for the person to send from their own account.
 */
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { MAX_FILES, mediaReference, readAttachment } from '../attachments.ts';
import { ask, reopen, stop, useClaudeApp, useConnection, useRequests } from '../claude.ts';
import { CLAUDE_CLIENT_ID, CONNECTOR_NAME } from '../config.ts';
import { chatLink, CONNECT_LINK, isInPortfolio, requestText, type ClaudeApp, type SentFile, type Subject } from '../content/claude.ts';
import { inGames } from '../content/paths.ts';
import { ClaudeIcon } from './ClaudeIcon.tsx';
import { MediaChooser } from './MediaChooser.tsx';
import { Menu, pointOf, type Point } from './Menu.tsx';
import { Modal } from './Modal.tsx';
import { Popover } from './Popover.tsx';
import { useFloating } from './useFloating.tsx';
import { useFindUrl } from './useMediaUrl.ts';
import { useNarrow } from './useNarrow.ts';

interface Props {
  subject: Subject;
  /** What it's called, like "Designer CV". */
  name: string;
  /** How many open comments it has, which Claude reads too. */
  comments: number;
  /** Saves what's typed, and gives the page as the draft has it when it's a game's. */
  ready: () => Promise<{ content: string; sha: string } | null>;
}

/** `goOn` is a request Claude didn't finish. */
export type ClaudeStep = 'ask' | 'connect' | { goOn: string };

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
/** On phones and tablets there's no desktop app, and no link opens a chat in the phone app. */
const onComputer = () => !matchMedia('(pointer: coarse)').matches;
const APP_LABEL: Record<ClaudeApp, string> = { desktop: 'Open the app', web: 'Open claude.ai' };

/**
 * The request to Claude, in a corner of the editor until it's dragged elsewhere. The text and its
 * preview stay in reach, to read them and copy from them. What's written in it stays until Claude starts, also while
 * it's closed.
 */
export function ClaudeBox({ step, onStep, subject, name, comments, ready }: Props & { step: ClaudeStep | null; onStep: (step: ClaudeStep | null) => void }) {
  const narrow = useNarrow();
  const [words, setWords] = useState('');
  const [files, setFiles] = useState<SentFile[]>([]);
  /** Files on their way in, or the request on its way out. */
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** The saved request, and whether it was copied rather than opened. */
  const [sent, setSent] = useState<{ id: string; copied: boolean } | null>(null);
  const [picked, pick] = useClaudeApp();
  /** Where the menu that changes the app is open. */
  const [switching, setSwitching] = useState<Point | null>(null);
  const [folded, setFolded] = useState(false);
  const [copiedAgain, setCopiedAgain] = useState(false);
  const floating = useFloating({ key: 'claude-box', initial: { side: 'right', x: 16, end: 'bottom', y: 16, width: 368, height: null }, least: { width: 352, height: 220 }, isShort: folded || sent !== null || typeof step === 'object' });
  const other = floating.place.side === 'right' ? 'left' : 'right';
  const [over, setOver] = useState(false);
  const chooser = useRef<HTMLInputElement>(null);
  /** What's open next to the attach button, which is at `by`: where a file can come from, or the portfolio's media. */
  const [attaching, setAttaching] = useState<{ step: 'where' | 'portfolio'; by: DOMRect } | null>(null);
  const closeAttaching = useCallback(() => setAttaching(null), []);
  const attachAt = useMemo(() => attaching && { x: attaching.by.left, y: attaching.by.bottom + 4 }, [attaching]);
  const findUrl = useFindUrl();
  const canSwitch = onComputer();
  const app = canSwitch ? picked : 'web';
  const canSend = !busy && (words.trim() !== '' || comments > 0);

  const requests = useRequests();
  const goOn = typeof step === 'object' ? step?.goOn : undefined;
  const left = requests.find(({ id }) => id === goOn);
  /** When Claude was last heard from before going on. Anything newer means it's back. */
  const [before, setBefore] = useState<{ id: string; heardAt: string | null } | null>(null);
  if (left && before?.id !== left.id) setBefore({ id: left.id, heardAt: left.heardAt });
  const isBack = goOn !== undefined && before?.id === goOn && left?.heardAt !== before.heardAt;
  useEffect(() => {
    if (goOn === undefined) {
      setBefore(null);
      setCopiedAgain(false);
    }
    if (isBack) onStep(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [goOn, isBack]);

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

  const add = async (chosen: File[], pasted = false) => {
    if (!chosen.length || busy) return;
    setBusy(true);
    setError(null);
    const failed: string[] = [];
    let all = files;
    for (const file of chosen) {
      if (all.length === MAX_FILES) {
        failed.push(`Only ${MAX_FILES} files fit in a request.`);
        break;
      }
      try {
        all = [...all, await readAttachment(file, pasted ? 'Pasted image' : file.name)];
      } catch (failure) {
        failed.push((failure as Error).message);
      }
    }
    setFiles(all);
    setError(failed.join(' ') || null);
    setBusy(false);
  };

  /** Adds a reference to one of the portfolio's own files, or takes it out. */
  const toggleMedia = async (path: string) => {
    if (busy) return;
    const there = files.find((file) => isInPortfolio(file) && file.name === inGames(path));
    if (there) return setFiles(files.filter((file) => file !== there));
    setBusy(true);
    setError(null);
    try {
      setFiles([...files, await mediaReference(path, await findUrl(path))]);
    } catch (failure) {
      setError((failure as Error).message);
    }
    setBusy(false);
  };

  const send = async (how: 'open' | 'copy') => {
    if (!canSend) return;
    // Opened in the click itself, since browsers block one that opens later.
    const tab = how === 'open' && app === 'web' ? window.open('', '_blank') : null;
    if (tab) tab.opener = null;
    setBusy(true);
    setError(null);
    try {
      const id = crypto.randomUUID();
      await ask(id, subject, words.trim() || FROM_COMMENTS, files, await ready());
      setSent({ id, copied: how === 'copy' });
      if (how === 'copy') await navigator.clipboard.writeText(requestText(id));
      else if (app === 'desktop') window.location.href = chatLink(app, id);
      // Without a tab the browser blocked it, and the next step has a button for it.
      else if (tab) tab.location.href = chatLink(app, id);
    } catch (failure) {
      tab?.close();
      setError((failure as Error).message);
    }
    setBusy(false);
  };

  if (step === 'connect') return <ConnectDialog onClose={() => onStep(words || files.length ? 'ask' : null)} />;
  if (!step) return null;

  /** At the bottom right of both steps. */
  const switcher = canSwitch && (
    <button type="button" className="ghost small claude-switch" aria-haspopup="menu" onClick={(event) => setSwitching(pointOf(event))}>
      {app === 'desktop' ? 'Prefer working on claude.ai?' : 'Prefer working in the app?'}
    </button>
  );

  const asking = (
    <form onSubmit={(event: FormEvent) => (event.preventDefault(), void send('copy'))}>
      <textarea
        autoFocus
        aria-label="What should Claude change?"
        rows={narrow ? 3 : 6}
        maxLength={4000}
        value={words}
        onChange={(event) => setWords(event.target.value)}
        onPaste={(event) => {
          const images = [...event.clipboardData.files].filter((file) => file.type.startsWith('image/'));
          // Words copied from Word or a page can come with a picture of themselves.
          if (!images.length || event.clipboardData.types.includes('text/plain')) return;
          event.preventDefault();
          void add(images, true);
        }}
        placeholder={comments ? `What should Claude change? Leave it empty for: ${FROM_COMMENTS}` : 'What should Claude change? Like: make the summary shorter, and say which games are out'}
      />
      {files.length > 0 && (
        <ul className="claude-files" aria-label="Attachments">
          {files.map((file, index) => (
            <li key={index}>
              <span title={file.name}>{file.name}</span>
              <button type="button" className="ghost small" aria-label={`Take out ${file.name}`} title="Take it out" onClick={() => setFiles(files.filter((other) => other !== file))}>
                ✕
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className="row claude-along">
        <button type="button" className="small" disabled={busy || files.length === MAX_FILES} aria-haspopup="menu" title="Files for Claude to look at. You can also paste an image here, or drop files on this box." onClick={(event) => setAttaching({ step: 'where', by: event.currentTarget.getBoundingClientRect() })}>
          + Attach a file
        </button>
        {comments > 0 && <small>{comments === 1 ? 'The open comment goes along.' : `The ${comments} open comments go along.`}</small>}
        <input
          ref={chooser}
          type="file"
          multiple
          hidden
          onChange={(event) => {
            void add([...event.target.files!]);
            event.target.value = '';
          }}
        />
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

  /** Before a new chat with the same request. One that was stopped takes edits again from here. */
  const again = async (run: () => unknown) => {
    try {
      if (left?.stoppedAt) await reopen(left.id);
      await run();
    } catch (failure) {
      setError((failure as Error).message);
    }
  };
  const goingOn = goOn !== undefined && (
    <>
      <p>
        <strong>In a new chat:</strong> {left?.saves ? "Claude sees what it already saved, and does only what's left." : 'the same request, from the start.'}
      </p>
      <div className="row claude-send">
        <button type="button" className="primary" title="To paste in a chat yourself, in any of Claude's apps" onClick={() => again(() => navigator.clipboard.writeText(requestText(goOn)).then(() => setCopiedAgain(true)))}>
          {copiedAgain ? 'Copied' : 'Copy'}
        </button>
        <a className="button" href={chatLink(app, goOn)} target={app === 'web' ? '_blank' : undefined} rel="noreferrer" title="Opens a new chat with the request typed in" onClick={() => void again(() => {})}>
          {APP_LABEL[app]}
        </a>
      </div>
      <p>
        <strong>In the same chat:</strong> if it's still open in Claude, write "go on" there.{' '}
        {left?.stoppedAt && (
          <button type="button" className="small" onClick={() => again(() => setError(null))}>
            Let it save again
          </button>
        )}
      </p>
      <p className="hint">If Claude reached its limit, it says there when you can use it again. {left?.saves ? 'What it saved' : 'Your request'} waits here until then.</p>
      {error && <p className="error">{error}</p>}
      <div className="row claude-foot">
        <span />
        {switcher}
      </div>
    </>
  );

  return (
    <section
      data-floating=""
      style={narrow ? undefined : floating.style}
      className={`claude-box${narrow ? ' sheet' : floating.isInCorner ? ` at-${floating.place.side}` : ''}${folded ? ' folded' : ''}${over ? ' over' : ''}`}
      aria-label={`Edit ${name} with Claude`}
      // Keys pressed in what opens from it come through here too, and are for that.
      onKeyDown={(event) => event.key === 'Escape' && event.currentTarget.contains(event.target as Node) && onStep(null)}
      onDragOver={(event) => {
        if (sent || goingOn || !event.dataTransfer.types.includes('Files')) return;
        event.preventDefault();
        setOver(true);
      }}
      onDragLeave={(event) => !event.currentTarget.contains(event.relatedTarget as Node | null) && setOver(false)}
      onDrop={(event) => {
        setOver(false);
        if (sent || goingOn || !event.dataTransfer.files.length) return;
        event.preventDefault();
        void add([...event.dataTransfer.files]);
      }}
    >
      <header {...(narrow ? {} : floating.header)}>
        <ClaudeIcon />
        <strong title={name}>Edit {name}</strong>
        {!narrow && (
          <button type="button" className="ghost small" aria-label={`Move it to the ${other} corner`} title={`Move it to the ${other} corner. You can also drag it from here, and resize it from its edges.`} onClick={() => floating.toCorner(other)}>
            {other === 'left' ? '←' : '→'}
          </button>
        )}
        <button type="button" className="ghost small" aria-expanded={!folded} aria-label={folded ? 'Open it again' : 'Make it small'} title={folded ? 'Open it again' : 'Make it small'} onClick={() => setFolded(!folded)}>
          {folded ? '▴' : '▾'}
        </button>
        <button type="button" className="ghost small" aria-label="Close" title="Close. What you wrote stays." onClick={() => onStep(null)}>
          ✕
        </button>
      </header>
      {/* Hidden and not gone, so the cursor and the scrolling stay where they were. */}
      <div hidden={folded}>{goingOn || (sending ?? asking)}</div>
      {!narrow && floating.grips}
      {attaching?.step === 'where' && (
        <Menu
          label="Where the file is"
          at={attachAt!}
          items={[
            { label: onComputer() ? 'From your PC' : 'From your phone', run: () => chooser.current!.click() },
            { label: 'From the portfolio', run: () => setAttaching({ ...attaching, step: 'portfolio' }) },
          ]}
          onClose={closeAttaching}
        />
      )}
      {attaching?.step === 'portfolio' && !sent && (
        <Popover title="From the portfolio" anchor={attaching.by} sheet={narrow} onClose={closeAttaching}>
          <MediaChooser game={subject.game} chosen={files.filter(isInPortfolio).map((file) => file.name)} isFull={files.length === MAX_FILES} onToggle={(path) => void toggleMedia(path)} />
          {error ? <p className="error">{error}</p> : <p className="hint">{files.length === MAX_FILES ? `Only ${MAX_FILES} files fit in a request.` : 'Claude gets the path of each one you press, and sees the pictures. It can\'t watch clips.'}</p>}
        </Popover>
      )}
      {switching && (
        <Menu
          label="Where you work with Claude"
          at={switching}
          items={[{ label: app === 'desktop' ? 'Switch the app button to claude.ai' : 'Switch the claude.ai button to the app', run: () => void pick(app === 'desktop' ? 'web' : 'desktop').catch((failure: Error) => setError(failure.message)) }]}
          onClose={() => setSwitching(null)}
        />
      )}
    </section>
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
export function ClaudeConnection({ onConnect }: { onConnect: () => void }) {
  const { connected, error, disconnect } = useConnection();
  const [busy, setBusy] = useState(false);
  return (
    <div className="field">
      <span>Claude</span>
      <small>{connected ? "Connected. It edits a CV or a game when you ask it to there." : 'Connect your own account, to ask it for edits to a CV or a game.'}</small>
      <div className="row">
        {connected ? (
          <button type="button" disabled={busy} onClick={() => (setBusy(true), void disconnect().finally(() => setBusy(false)))}>
            Disconnect
          </button>
        ) : (
          <button type="button" className="claude-button" onClick={onConnect}>
            <ClaudeIcon />
            Connect Claude
          </button>
        )}
      </div>
      {error && <small className="error">{error}</small>}
    </div>
  );
}
