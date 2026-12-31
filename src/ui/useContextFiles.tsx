/** The context's files for a list of them (ContextPage.tsx, ContextSidebar.tsx), and what can be done to one: its menu, a new one, and deleting one. */
import { useCallback, useEffect, useState, type FormEvent, type MouseEvent, type ReactNode } from 'react';
import { cardPath, contextFolderPath, contextPath } from '../content/cardRoute.ts';
import { foldersIn, isInside, nameOf, newPath, titleOf } from '../content/contextFiles.ts';
import { contextCard } from '../content/groups.ts';
import { loadContext, markReady, propose, withdraw, type ContextFile, type Proposal } from '../contextApi.ts';
import { useNews } from '../news.ts';
import { loadContextNoteCounts } from '../postNotes.ts';
import { useConfirm } from './Confirm.tsx';
import { useHistory } from './History.tsx';
import { useMenu, type MenuItem } from './Menu.tsx';
import { Modal } from './Modal.tsx';

/** A file, a change that waits for one, or both. */
export interface Listed {
  path: string;
  file: ContextFile | undefined;
  waiting: Proposal | undefined;
  /** Open comments. */
  comments: number;
}

export function useContextFiles() {
  const [read, setRead] = useState<{ files: ContextFile[]; list: Listed[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(
    () =>
      Promise.all([loadContext(), loadContextNoteCounts()]).then(
        ([{ files, proposals }, counts]) => {
          const paths = [...new Set([...files, ...proposals].map(({ path }) => path))];
          setRead({ files, list: paths.map((path) => ({ path, file: files.find((one) => one.path === path), waiting: proposals.find((one) => one.path === path), comments: counts[path] ?? 0 })) });
          setError(null);
        },
        (failure: Error) => setError(failure.message),
      ),
    [],
  );
  useEffect(() => void load(), [load]);
  useNews('context', () => void load());
  return { files: read?.files ?? null, list: read?.list ?? null, error, load };
}

const open = (path: string) => void (window.location.hash = path);

/** `load` reads the list again. What it gives goes on the page, and `menuOf` opens a file's menu at the mouse. */
export function useFileMenu({ list, load }: Pick<ReturnType<typeof useContextFiles>, 'list' | 'load'>) {
  const [menu, menuFor] = useMenu();
  const [confirmDialog, confirm] = useConfirm();
  const [adding, setAdding] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const history = useHistory();
  const run = (work: Promise<unknown>) => void work.then(() => setError(null), (failure: Error) => setError(failure.message)).then(load);

  const remove = async ({ path, file, waiting }: Listed) => {
    const isNew = !file;
    const yes = await confirm({
      title: `Delete ${titleOf(path)}?`,
      body: isNew ? <p>It was never published, so its text is gone for good.</p> : <p>This waits in Changes too. Claude keeps seeing the file until it's published, and its old versions stay in the history.</p>,
      action: 'Delete',
    });
    if (!yes) return;
    run(isNew ? withdraw(waiting!) : propose({ path, version: file.version, content: null, note: 'Deleted in the panel', seen: waiting }).then((made) => markReady(made)));
  };

  const itemsOf = (one: Listed): MenuItem[] => {
    const { path, waiting } = one;
    const isGoing = waiting?.content === null;
    return [
      { label: 'Open', run: () => open(contextPath(path)) },
      { label: 'Open in a new tab', run: () => void window.open(`#${contextPath(path)}`, '_blank') },
      ...(waiting ? [{ label: 'See in Changes', run: () => open(cardPath({ id: contextCard(waiting.id) })) }] : []),
      { label: 'Version history', run: () => history.showFile(path) },
      ...(isGoing ? [] : [null, { label: 'Delete', danger: true, run: () => void remove(one) }]),
    ];
  };

  const dialogs: ReactNode = (
    <>
      {menu}
      {confirmDialog}
      {adding !== null && <NewFile paths={list?.map(({ path }) => path) ?? []} start={adding} onClose={() => setAdding(null)} />}
    </>
  );
  return {
    dialogs,
    error,
    menuOfFolder: (folder: string) => menuFor(`the folder ${nameOf(folder)}`, () => [{ label: 'Open', run: () => open(contextFolderPath(folder)) }, { label: 'New file in it', run: () => setAdding(folder) }]),
    menuOf: (one: Listed): ((event: MouseEvent) => void) => menuFor(titleOf(one.path), () => itemsOf(one)),
    /** Asks for the name of a new file, which starts in this folder. */
    addTo: setAdding,
  };
}

/** A new file is only its path until something is written in it. */
function NewFile({ paths, start, onClose }: { paths: string[]; start: string; onClose: () => void }) {
  const [folder, setFolder] = useState(start);
  const [name, setName] = useState('');
  const path = newPath(folder.trim().replace(/^\/+|\/+$/g, ''), name);
  const isTaken = path !== null && paths.includes(path);
  const every: string[] = [];
  for (let next = foldersIn(paths, ''); next.length; next = next.flatMap((one) => foldersIn(paths, one))) every.push(...next);
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!path || isTaken) return;
    onClose();
    open(contextPath(path));
  };
  return (
    <Modal title="New file" onClose={onClose}>
      <form onSubmit={submit}>
        <label className="field">
          <span>Name</span>
          <input autoFocus value={name} maxLength={120} placeholder="new-game" onChange={(event) => setName(event.target.value)} />
        </label>
        <label className="field">
          <span>Folder</span>
          <input list="context-folders" value={folder} maxLength={160} onChange={(event) => setFolder(event.target.value)} />
        </label>
        <datalist id="context-folders">
          {every.sort().map((one) => (
            <option key={one} value={one} />
          ))}
        </datalist>
        <p className={name.trim() && (!path || isTaken) ? 'error' : 'hint'}>
          {!name.trim() ? "A folder that isn't there yet is made with the file." : !path ? 'Names can have letters without accents, numbers, dots, dashes and underscores.' : isTaken ? `${path} is already there.` : `It will be ${path}${foldersIn(paths, '').length && folder && !paths.some((one) => isInside(one, folder)) ? ', in a new folder' : ''}.`}
        </p>
        <div className="row">
          <button type="submit" className="primary" disabled={!path || isTaken}>
            Write it
          </button>
          <button type="button" onClick={onClose}>
            Cancel
          </button>
        </div>
      </form>
    </Modal>
  );
}
