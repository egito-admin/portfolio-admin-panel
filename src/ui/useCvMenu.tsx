/**
 * What can be done with a CV, a cover letter, an email, a layout or a folder from a list of them: the menu a right-click
 * opens, the forms and questions behind it, and a new one. The library's page (CvsPage.tsx) and
 * the list beside an open CV (CvSidebar.tsx) share it, so both offer the same.
 */
import { useState, type MouseEvent, type ReactNode } from 'react';
import { changeCv, copyCv, deleteCv, deleteFolder, letterToEmail, loadCv, pinVersions, type CvDocument, type Folder } from '../cv/api.ts';
import { download } from '../cv/download.ts';
import { pathName, type List } from '../cv/library.ts';
import { stamp } from '../cv/source.ts';
import type { useLibrary } from '../cv/useLibrary.ts';
import { fileNames } from '../cv/zip.ts';
import { detachDocument } from '../jobs/attach.ts';
import { jobPath } from '../jobs/route.ts';
import { AttachToJob } from './AttachDocument.tsx';
import { useConfirm } from './Confirm.tsx';
import { CvDetails, FolderForm, NewOne, PARTS, type DetailsPart } from './CvDetails.tsx';
import { useMenu, type MenuItem } from './Menu.tsx';

type Form = { details: CvDocument; only: DetailsPart } | { folder?: Folder; only?: 'name' | 'folder'; parentId: string | null } | { attach: CvDocument } | { list: List; newIn: string | null; category: string | null };

interface Options {
  library: ReturnType<typeof useLibrary>;
  open: (cv: CvDocument) => void;
  seeActivity: (cv: CvDocument) => void;
  /** Only where a folder can be opened, and an empty one is seen. */
  openFolder?: (id: string) => void;
  /** After it's deleted for good. */
  onGone?: (cv: CvDocument) => void;
  onFolderGone?: (folder: Folder) => void;
}

export function useCvMenu({ library, open, seeActivity, openFolder, onGone, onFolderGone }: Options) {
  const { documents, folders, categories, reload, nameOf } = library;
  const [form, setForm] = useState<Form | null>(null);
  const [menu, menuFor] = useMenu();
  const [failure, setFailure] = useState<string | null>(null);
  const [notice, setNotice] = useState<ReactNode>(null);
  const [confirmDialog, confirm] = useConfirm();

  /** A CV can't be made before there's a layout for it. A letter can come with a new one, or with none. */
  const canMake = (list: List) => documents !== null && (list !== 'cv' || documents.some((cv) => cv.kind === 'layout' && cv.purpose === 'cv'));

  /** Runs a change, then reads the library again. What it says about how it went is in `messages`. */
  const run = async (work: () => Promise<unknown>) => {
    setFailure(null);
    setNotice(null);
    try {
      await work();
    } catch (problem) {
      setFailure((problem as Error).message);
    }
    // After a failure too: part of it may have worked, like the first of several files.
    await reload();
  };

  const copy = (cv: CvDocument) =>
    run(async () => {
      open(await copyCv(cv, { name: `${cv.name} copy`.slice(0, 120) }));
    });

  const downloadText = (cv: CvDocument) =>
    run(async () => {
      // The list's own text can be older than what was typed since.
      const now = (await loadCv(cv.id)) ?? cv;
      await pinVersions([now]);
      if (now.isText) return download(fileNames([now.name], '.txt')[0]!, now.content);
      download(fileNames([now.name], '.typ')[0]!, stamp(now));
    });

  const remove = async (cv: CvDocument) => {
    const yes = await confirm({
      title: `Delete ${cv.name} forever?`,
      action: 'Delete forever',
      body: (
        <>
          <p>Its text, history, comments, files and stored PDFs are all deleted. This can't be undone.</p>
          {cv.sitePath && <p>The site keeps the PDF it has now.</p>}
        </>
      ),
    });
    if (!yes) return;
    await run(async () => {
      await deleteCv(cv.id);
      onGone?.(cv);
    });
  };

  const removeFolder = async (folder: Folder) => {
    const goes = folder.parentId ? pathName(folders, folder.parentId) : null;
    const yes = await confirm({
      title: `Delete the folder ${folder.name}?`,
      action: 'Delete folder',
      body: <p>Only the folder is deleted. What's in it {goes ? `moves to ${goes}` : 'stays in the library, outside of it'}.</p>,
    });
    if (!yes) return;
    await run(async () => {
      await deleteFolder(folder.id);
      onFolderGone?.(folder);
    });
  };

  /** Puts a CV away or takes it back. One that's put away leaves the list, so it offers to undo that. */
  const setStatus = (cv: CvDocument, to: CvDocument['status']) =>
    run(async () => {
      await changeCv(cv.id, { status: to });
      if (to === 'active') return;
      setNotice(
        <>
          {cv.name} is in the {to === 'trashed' ? 'trash' : 'archive'}.{' '}
          <button type="button" className="ghost small" onClick={() => run(() => changeCv(cv.id, { status: cv.status }))}>
            Undo
          </button>
        </>,
      );
    });

  const attached = async (id: string, cv: CvDocument) => {
    const made = await loadCv(id);
    await reload();
    setNotice(
      <>
        {id === cv.id ? cv.name : `A copy of ${cv.name}`} is with the job now.{' '}
        {made?.job && (
          <a className="button small" href={`#${jobPath(made.job)}`}>
            Its job
          </a>
        )}
      </>,
    );
  };
  const takeOff = (cv: CvDocument) =>
    run(async () => {
      await detachDocument(cv.id);
      setNotice(`${cv.name} is off its job. It's still in the library.`);
    });

  const itemsFor = (cv: CvDocument): MenuItem[] => {
    const change = (only: DetailsPart): MenuItem => ({ label: PARTS[only], run: () => setForm({ details: cv, only }) });
    const status = (label: string, to: CvDocument['status'], danger = false): MenuItem => ({ label, danger, run: () => setStatus(cv, to) });
    const trashed = cv.status === 'trashed';
    return [
      { label: 'Open', run: () => open(cv) },
      { label: 'Open in a new tab', run: () => void window.open(`#/cvs/${cv.id}`, '_blank') },
      ...(cv.job
        ? [
            { label: 'Go to its job', run: () => void (window.location.hash = jobPath(cv.job!)) },
            // What was sent with a job stays with it.
            ...(cv.frozenAt ? [] : [{ label: 'Take it off its job', run: () => takeOff(cv) }]),
          ]
        : cv.kind === 'cv' && !trashed
          ? [{ label: 'Attach to a job', run: () => setForm({ attach: cv }) }]
          : []),
      null,
      ...(trashed
        ? []
        : [
            change('name'),
            ...(cv.kind === 'cv' ? [change('folder'), change('category')] : []),
            change('tags'),
            // One that was sent keeps the layout it was sent with.
            ...(cv.kind === 'cv' && !cv.isText && !cv.frozenAt ? [change('layout')] : []),
            null,
            { label: 'Make a copy', run: () => copy(cv) },
            ...(cv.isText && cv.purpose === 'letter' && !cv.frozenAt ? [{ label: 'Turn it into an email', run: () => run(() => letterToEmail(cv.id)) }] : []),
          ]),
      { label: 'Download the text', run: () => downloadText(cv) },
      { label: 'See activity', run: () => seeActivity(cv) },
      null,
      cv.status === 'active' ? status('Archive', 'archived') : status(trashed ? 'Restore' : 'Take out of the archive', 'active'),
      trashed ? { label: 'Delete forever', danger: true, run: () => remove(cv) } : status('Move to the trash', 'trashed', true),
    ];
  };
  const changesTo = (folder: Folder): MenuItem[] => [
    { label: 'Rename folder', run: () => setForm({ folder, only: 'name', parentId: folder.parentId }) },
    { label: 'Move folder', run: () => setForm({ folder, only: 'folder', parentId: folder.parentId }) },
    null,
    { label: 'Delete folder', danger: true, run: () => removeFolder(folder) },
  ];
  const itemsForFolder = (folder: Folder): MenuItem[] => [
    ...(openFolder ? [{ label: 'Open', run: () => openFolder(folder.id) }, null] : []),
    ...(canMake('cv') ? [{ label: 'New CV here', run: () => newOne('cv', folder.id) }] : []),
    { label: 'New cover letter here', run: () => newOne('letter', folder.id) },
    { label: 'New email here', run: () => newOne('email', folder.id) },
    { label: 'New direct message here', run: () => newOne('dm', folder.id) },
    ...(openFolder ? [{ label: 'New folder inside', run: () => newFolder(folder.id) }] : []),
    null,
    ...changesTo(folder),
  ];

  /** The menu for the empty space around a list. What has a menu of its own, or the browser's, keeps it. */
  const menuOfSpace = (folder: string | null, category: string | null, canFolder = false) => (event: MouseEvent) => {
    const on = event.target as Element;
    // React also passes on what happens in a pop-up opened from the list, which isn't inside of it.
    if (event.defaultPrevented || !event.currentTarget.contains(on) || on.closest('a, button, input, select, textarea, label')) return;
    menuFor('The library', () => [
      ...(canMake('cv') ? [{ label: 'New CV', run: () => newOne('cv', folder, category) }] : []),
      { label: 'New cover letter', run: () => newOne('letter', folder, category) },
      { label: 'New email', run: () => newOne('email', folder, category) },
      { label: 'New direct message', run: () => newOne('dm', folder, category) },
      { label: 'New layout', run: () => newOne('layout', null) },
      ...(canFolder ? [{ label: 'New folder', run: () => newFolder(folder) }] : []),
    ])(event);
  };

  /** Asks for a new one, starting in a folder and with a category. */
  const newOne = (list: List, folder: string | null, category: string | null = null) => setForm({ list, newIn: folder, category });
  const newFolder = (parentId: string | null) => setForm({ parentId });
  const close = () => setForm(null);

  return {
    run,
    setNotice,
    confirm,
    newOne,
    newFolder,
    canMake,
    menuOf: (cv: CvDocument) => menuFor(cv.name, () => itemsFor(cv)),
    menuOfFolder: (folder: Folder) => menuFor(folder.name, () => itemsForFolder(folder)),
    menuOfSpace,
    changesTo,
    messages: (
      <>
        {failure && <p className="error">{failure}</p>}
        {notice && <p className="success">{notice}</p>}
      </>
    ),
    /** The menu, the form and the question that are open. */
    dialogs: documents && (
      <>
        {confirmDialog}
        {menu}
        {form && 'newIn' in form && <NewOne list={form.list} documents={documents} folders={folders} categories={categories} openFolder={form.newIn} openCategory={form.category} onCreated={(cv) => (reload(), open(cv))} onClose={close} />}
        {form && 'attach' in form && <AttachToJob cv={form.attach} documents={documents} onAttached={(id) => void attached(id, form.attach)} onClose={close} />}
        {form && 'details' in form && <CvDetails cv={form.details} only={form.only} documents={documents} folders={folders} categories={categories} nameOf={nameOf} onSaved={reload} onClose={close} />}
        {form && 'parentId' in form && <FolderForm folder={form.folder} only={form.only} parentId={form.parentId} folders={folders} onSaved={reload} onClose={close} />}
      </>
    ),
  };
}
