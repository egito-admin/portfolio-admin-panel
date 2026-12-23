/**
 * The files a CV or a layout uses beside its text: pictures, fonts, data and more Typst.
 * Each change makes a version, so the history draws an old CV with the files it had.
 */
import { useRef, useState, type FormEvent } from 'react';
import { putFile, readObject, removeFile, renameFile, type CvDocument } from '../cv/api.ts';
import { download } from '../cv/download.ts';
import { isFont, isText, pathProblem, sizeLabel, useOf, type CvFile } from '../cv/files.ts';
import { useConfirm } from './Confirm.tsx';
import { Modal } from './Modal.tsx';

interface Props {
  id: string;
  files: CvFile[];
  /** The layout and its files, which a CV can use too. */
  layout: { document: CvDocument; files: CvFile[] } | null;
  canEdit: boolean;
  error: string | null;
  /** Reads the files again after one changed here. */
  onChanged: () => Promise<unknown>;
  /** Writes something where the cursor is in the text. */
  onInsert: (code: string) => void;
}

type Open = { file: CvFile | null; path: string; text: string };

export function CvFiles({ id, files, layout, canEdit, error, onChanged, onInsert }: Props) {
  const [failure, setFailure] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState<Open | null>(null);
  const [renaming, setRenaming] = useState<{ file: CvFile; path: string } | null>(null);
  const [confirmDialog, confirm] = useConfirm();
  const input = useRef<HTMLInputElement>(null);

  const run = async (work: () => Promise<unknown>) => {
    setBusy(true);
    setFailure(null);
    try {
      await work();
      return true;
    } catch (problem) {
      setFailure((problem as Error).message);
      return false;
    } finally {
      // After a failure too: some of several files may be in.
      await onChanged();
      setBusy(false);
    }
  };

  const add = (picked: File[]) =>
    run(async () => {
      for (const file of picked) {
        const problem = pathProblem(file.name);
        if (problem) throw new Error(`${file.name}: ${problem}`);
        const known = files.find((other) => other.path.toLowerCase() === file.name.toLowerCase());
        if (known && !(await confirm({ title: `Replace ${known.path}?`, action: 'Replace', body: <p>The text keeps using the same name. The old file stays in the history.</p> }))) continue;
        await putFile(id, known?.path ?? file.name, file, known?.id);
      }
    });

  const remove = async (file: CvFile) => {
    if (await confirm({ title: `Remove ${file.path}?`, action: 'Remove', body: <p>If the text still uses it, the page shows an error until that part is changed. The history keeps it for the versions that had it.</p> })) await run(() => removeFile(file));
  };

  const edit = (file: CvFile) =>
    run(async () => {
      const text = new TextDecoder().decode(await readObject(file.object));
      setOpen({ file, path: file.path, text });
    });

  const save = (file: CvFile) => run(async () => download(file.path.split('/').at(-1)!, new Blob([await readObject(file.object)])));

  const rename = async (event: FormEvent) => {
    event.preventDefault();
    const { file, path } = renaming!;
    const problem = pathProblem(path);
    if (problem) return setFailure(problem);
    if (path !== file.path && !(await run(() => renameFile(file, path)))) return;
    setRenaming(null);
  };

  const row = (file: CvFile, own: boolean) => (
    <li key={file.id}>
      {renaming?.file.id === file.id ? (
        <form className="note-form" onSubmit={rename}>
          <input autoFocus aria-label={`New name for ${file.path}`} value={renaming.path} onChange={(event) => setRenaming({ file, path: event.target.value })} />
          <button type="submit" disabled={busy}>
            Rename
          </button>
          <button type="button" className="ghost" onClick={() => setRenaming(null)}>
            Cancel
          </button>
        </form>
      ) : (
        <>
          <span>
            <strong>{file.path}</strong> <small>{sizeLabel(file.size)}</small>
          </span>
          {isFont(file.path) && <small className="hint">Use it with #set text(font: "its name")</small>}
          <div className="row">
            {canEdit && !isFont(file.path) && (
              <button type="button" className="ghost small" onClick={() => onInsert(useOf(file.path))}>
                Use in the text
              </button>
            )}
            {own && canEdit && isText(file.path) && (
              <button type="button" className="ghost small" disabled={busy} onClick={() => edit(file)}>
                Edit
              </button>
            )}
            <button type="button" className="ghost small" disabled={busy} onClick={() => save(file)}>
              Download
            </button>
            {own && canEdit && (
              <>
                <button type="button" className="ghost small" disabled={busy} onClick={() => setRenaming({ file, path: file.path })}>
                  Rename
                </button>
                <button type="button" className="ghost small" disabled={busy} onClick={() => remove(file)}>
                  Remove
                </button>
              </>
            )}
          </div>
        </>
      )}
    </li>
  );

  return (
    <div className="cv-side-panel">
      {confirmDialog}
      {canEdit && (
        <div className="row">
          <button type="button" disabled={busy} onClick={() => input.current!.click()}>
            {busy ? 'Working…' : 'Upload files'}
          </button>
          <button type="button" disabled={busy} onClick={() => setOpen({ file: null, path: '', text: '' })}>
            New text file
          </button>
          <input
            ref={input}
            type="file"
            multiple
            hidden
            onChange={(event) => {
              const picked = [...event.target.files!];
              event.target.value = '';
              if (picked.length) add(picked);
            }}
          />
        </div>
      )}
      {(failure ?? error) && <p className="error">{failure ?? error}</p>}
      <ul className="cv-files">{files.map((file) => row(file, true))}</ul>
      {!files.length && <p className="empty">No files. A CV can use pictures, fonts, data (.csv, .json, .yaml, .toml) and more Typst (.typ), up to 5 MB each.</p>}
      {layout && layout.files.length > 0 && (
        <>
          <p className="hint">
            From its layout, <a href={`#/cvs/${layout.document.id}`}>{layout.document.name}</a>:
          </p>
          <ul className="cv-files">{layout.files.map((file) => row(file, false))}</ul>
        </>
      )}
      <p className="hint">Community packages need no file. Import one by its name, like #import "@preview/name:1.0.0": *</p>
      {open && (
        <TextFile
          open={open}
          onClose={() => setOpen(null)}
          onSave={async (path, text) => {
            await putFile(id, path, new Blob([text], { type: 'text/plain' }), open.file?.id);
            await onChanged();
          }}
        />
      )}
    </div>
  );
}

function TextFile({ open, onSave, onClose }: { open: Open; onSave: (path: string, text: string) => Promise<void>; onClose: () => void }) {
  const [path, setPath] = useState(open.path);
  const [text, setText] = useState(open.text);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const problem = pathProblem(path);
    if (problem) return setError(problem);
    setBusy(true);
    try {
      await onSave(path, text);
      onClose();
    } catch (failure) {
      setError((failure as Error).message);
      setBusy(false);
    }
  };
  // A click outside would lose what was typed, so only the buttons close it.
  return (
    <Modal title={open.file ? open.file.path : 'New text file'} wide>
      <form onSubmit={submit}>
        {!open.file && (
          <label className="field">
            <span>Name</span>
            <input autoFocus value={path} placeholder="parts/skills.typ" onChange={(event) => setPath(event.target.value)} />
          </label>
        )}
        <label className="field">
          <span>Text</span>
          <textarea className="cv-file-text" rows={18} spellCheck={false} value={text} onChange={(event) => setText(event.target.value)} />
        </label>
        <p className="hint">This box isn't live: if someone else saves this file while you have it open, saving here says so instead of writing over it.</p>
        {error && <p className="error">{error}</p>}
        <div className="row modal-actions">
          <button type="button" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="primary" disabled={busy}>
            Save
          </button>
        </div>
      </form>
    </Modal>
  );
}
