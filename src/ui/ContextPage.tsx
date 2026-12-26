/**
 * The career context (contextApi.ts): every file, to read or edit. An Admin's edit becomes a
 * proposal, which waits on the Changes page (ProposalCard.tsx). The Owner's edit is proposed
 * and approved in one go, since nobody else would approve it.
 */
import { useCallback, useEffect, useState } from 'react';
import { useAuth } from '../auth.tsx';
import { cardPath } from '../content/cardRoute.ts';
import { contextCard } from '../content/groups.ts';
import { mergeText } from '../content/merge.ts';
import { ago } from '../content/time.ts';
import { useNews } from '../news.ts';
import { approve, loadContext, propose, type ContextFile, type Proposal } from '../contextApi.ts';
import { useConfirm } from './Confirm.tsx';

/** `file` is the one to open first. */
export function ContextPage({ file: first }: { file: string | null }) {
  const { role } = useAuth();
  const [confirmDialog, confirm] = useConfirm();
  const [files, setFiles] = useState<ContextFile[] | null>(null);
  const [proposals, setProposals] = useState<Proposal[]>([]);
  const [open, setOpen] = useState<string | null>(first);
  const [newPath, setNewPath] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const context = await loadContext();
    setFiles(context.files);
    setProposals(context.proposals);
  }, []);
  useEffect(() => {
    load().catch((failure: Error) => setError(failure.message));
  }, [load]);
  useNews('context', () => void load().catch(() => {}));

  /** Does something, then shows how things stand, also when it was refused because they changed. */
  const act = async (action: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    try {
      await action();
      return true;
    } catch (failure) {
      setError((failure as Error).message);
      return false;
    } finally {
      await load().catch((failure: Error) => setError(failure.message));
      setBusy(false);
    }
  };

  if (!files) return error ? <p className="error">{error}</p> : <p className="empty">Reading the context…</p>;
  const owner = role === 'owner';
  // A proposed new file isn't in the list of files yet, but it can be opened too.
  const paths = [...new Set([...files.map((file) => file.path), ...proposals.map((proposal) => proposal.path)])].sort();

  return (
    <div className="page">
      {confirmDialog}
      <header className="page-head">
        <h1>Context</h1>
        <p>What Claude reads before it writes about my work. Changes to it wait on the Changes page until the Owner approves them.</p>
      </header>
      {error && <p className="error">{error}</p>}

      {proposals.length > 0 && (
        <p className="notice-bar">
          <span>
            {proposals.length} {proposals.length === 1 ? 'change is' : 'changes are'} waiting for approval.
          </span>
          <a className="button small" href="#/changes">
            See {proposals.length === 1 ? 'it' : 'them'} in Changes
          </a>
        </p>
      )}

      <section className="panel">
        <h2>Files</h2>
        <form
          className="row"
          onSubmit={(event) => {
            event.preventDefault();
            setOpen(newPath.trim());
            setNewPath('');
          }}
        >
          <label className="field">
            <span>New file, with its folder</span>
            <input value={newPath} placeholder="_Career/projects/new-game.md" onChange={(event) => setNewPath(event.target.value)} />
          </label>
          <button type="submit" disabled={!newPath.trim().endsWith('.md')}>
            Write it
          </button>
          <button type="button" onClick={() => download(files)}>
            Download a backup
          </button>
        </form>
        {open && !paths.includes(open) && <FileEditor key={open} path={open} owner={owner} busy={busy} act={act} close={() => setOpen(null)} />}
        <ul className="change-list">
          {paths.map((path) => {
            const file = files.find((one) => one.path === path);
            const waiting = proposals.find((one) => one.path === path);
            return (
              <li key={path}>
                <div className="change-row">
                  <button type="button" className="change-open" aria-expanded={open === path} onClick={() => setOpen(open === path ? null : path)}>
                    {path}
                  </button>
                  <small>{waiting ? <a href={`#${cardPath({ id: contextCard(waiting.id) })}`}>{waiting.returned_at ? 'change sent back' : 'change waiting'}</a> : file && ago(file.updated_at)}</small>
                </div>
                {open === path && (
                  <FileEditor key={path} path={path} file={file} waiting={waiting} owner={owner} busy={busy} act={act} confirm={confirm} close={() => setOpen(null)} />
                )}
              </li>
            );
          })}
        </ul>
      </section>
    </div>
  );
}

interface EditorProps {
  path: string;
  file?: ContextFile;
  waiting?: Proposal;
  owner: boolean;
  busy: boolean;
  act: (action: () => Promise<unknown>) => Promise<boolean>;
  confirm?: ReturnType<typeof useConfirm>[1];
  close: () => void;
}

/** A file's text, or its waiting proposal's, since an edit builds on that one. */
function FileEditor({ path, file, waiting, owner, busy, act, confirm, close }: EditorProps) {
  const start = waiting ? (waiting.content ?? '') : (file?.content ?? '');
  const [text, setText] = useState(start);
  const [note, setNote] = useState('');
  /** The text this was typed over. When someone else changes it, what was typed goes on top of theirs. */
  const [typedOver, setTypedOver] = useState(start);
  const [isMixed, setIsMixed] = useState(false);
  if (typedOver !== start) {
    setTypedOver(start);
    setText(text === typedOver ? start : mergeText(typedOver, text, start).text);
    if (text !== typedOver && text !== start) setIsMixed(true);
  }

  const send = async (content: string | null) => {
    const done = await act(async () => {
      const proposed = await propose({ path, version: file?.version ?? 0, content, note: note.trim() || (content === null ? 'Deleted in the panel' : 'Edited in the panel'), seen: waiting });
      if (owner) await approve(proposed);
    });
    if (done) close();
  };

  return (
    <div className="change-group">
      {!file && <p className="hint">{path} is a new file.</p>}
      {waiting && <p className="warning">This is the text waiting for approval. {owner ? 'Saving approves it with your edits.' : 'Your edits are added to it.'}</p>}
      {waiting?.returned_at && <p className="board-note">Sent back{waiting.return_note ? `: ${waiting.return_note}` : ' to be changed.'}</p>}
      {isMixed && <p className="warning">Someone else changed this while you were writing. Your text has their changes in it now, so read it again before you save.</p>}
      <textarea rows={24} aria-label={path} spellCheck={false} value={text} onChange={(event) => setText(event.target.value)} />
      <label className="field">
        <span>What changes, and where the fact comes from</span>
        <input value={note} maxLength={500} onChange={(event) => setNote(event.target.value)} />
      </label>
      <div className="row">
        <button type="button" className="primary" disabled={busy || text === start || !text.trim() || (!owner && !note.trim())} onClick={() => send(text)}>
          {owner ? 'Save' : 'Propose'}
        </button>
        <button type="button" onClick={close}>
          Close
        </button>
        {file && confirm && (
          <button
            type="button"
            className="danger"
            disabled={busy || (!owner && !note.trim())}
            onClick={async () => {
              const yes = await confirm({ title: `Delete ${path}?`, body: <p>{owner ? 'Claude stops seeing it right away. Its old versions stay in the database.' : 'The Owner has to approve it first.'}</p>, action: owner ? 'Delete' : 'Propose deleting' });
              if (yes) send(null);
            }}
          >
            Delete
          </button>
        )}
      </div>
    </div>
  );
}

/** Every approved file with its exact text, as one JSON file. */
function download(files: ContextFile[]) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(files, null, 2)], { type: 'application/json' }));
  const link = Object.assign(document.createElement('a'), { href: url, download: `context-${new Date().toISOString().slice(0, 10)}.json` });
  link.click();
  URL.revokeObjectURL(url);
}
