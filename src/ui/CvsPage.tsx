/**
 * The CV library: every CV as Typst text, in folders, to open, copy, tag, archive, delete
 * and download. The layouts, the look the CVs share, have a list of their own. Only the
 * Owner and Admins get here. A CV opens in its editor (CvEditor.tsx).
 */
import { useCallback, useEffect, useMemo, useRef, useState, type DragEvent, type ReactNode } from 'react';
import { changeCv, copyCv, createCv, deleteCv, deleteFolder, loadFiles, loadVersions, openText, pinVersions, readObject, saveFolder, type Category, type CvDocument, type Folder } from '../cv/api.ts';
import { download } from '../cv/download.ts';
import { categoryOfFile, isIn, libraryFiles, matches, nameOfFile, pathName, pathOf, type Place, type Sort } from '../cv/library.ts';
import { merge } from '../cv/live.ts';
import { isLayoutText, readStamp, stamp } from '../cv/source.ts';
import { useLibrary } from '../cv/useLibrary.ts';
import { useStored } from '../cv/useStored.ts';
import { fileNames, zip } from '../cv/zip.ts';
import { useConfirm } from './Confirm.tsx';
import { CategoriesForm } from './CvCategories.tsx';
import { CvDetails, FolderForm, NewCv, PARTS, type DetailsPart } from './CvDetails.tsx';
import { CvList, CategoryIcon } from './CvList.tsx';
import { useHistory } from './History.tsx';
import { Menu, pointOf, type MenuItem, type Point } from './Menu.tsx';
import { BarActions } from './TopBar.tsx';
import { WordsToAvoid } from './WordsToAvoid.tsx';

const KINDS = { cv: 'CVs', layout: 'Layouts' } as const;

/**
 * Puts a file's text in a CV that may have changed since the file was downloaded. Both stay:
 * the file's edits are redone on the text as it is now, like those of someone typing in it.
 */
async function takeIn(cv: CvDocument, content: string, version: number): Promise<void> {
  const base = version === cv.version ? cv : (await loadVersions(cv.id)).find((item) => item.number === version);
  if (!base) throw new Error(`The version of ${cv.name} this file was downloaded from (${version}) isn't in the history anymore, so its edits can't be told apart. Nothing was changed. Download the CV again and redo the edit there, or delete the file's first line to add it as a new CV.`);
  const text = await openText(cv);
  await text.replace(merge(base.content, content, text.text));
}

export function CvsPage() {
  const { documents, folders, categories, rules, error, reload, nameOf } = useLibrary();
  const history = useHistory();
  // Kept, so coming back from a CV shows the folder it was opened from.
  const [kind, setKind] = useStored<CvDocument['kind']>('library-kind', 'cv');
  const [kept, setPlace] = useStored<Place>('library-place', 'all');
  const [search, setSearch] = useState('');
  const [tag, setTag] = useState<string | null>(null);
  // A category's id, or 'none' for the CVs without one.
  const [chosen, setCategory] = useState<string | null>(null);
  const [sort, setSort] = useStored<Sort>('library-sort', { by: 'edited', down: true });
  const [form, setForm] = useState<'new' | 'words' | 'categories' | { details: CvDocument; only: DetailsPart } | { folder?: Folder; only?: 'name' | 'folder'; parentId: string | null } | null>(null);
  const [menu, setMenu] = useState<{ label: string; at: Point; items: MenuItem[] } | null>(null);
  const closeMenu = useCallback(() => setMenu(null), []);
  // What's being dragged, and the folder it's over (null when that's outside of any).
  const [dragged, setDragged] = useState<{ cv: CvDocument } | { folder: Folder } | null>(null);
  const [over, setOver] = useState<string | null | undefined>();
  const [failure, setFailure] = useState<string | null>(null);
  const [notice, setNotice] = useState<ReactNode>(null);
  const [confirmDialog, confirm] = useConfirm();
  const upload = useRef<HTMLInputElement>(null);

  const found = useMemo(() => (documents ?? []).filter((cv) => matches(cv, search, categories.find((item) => item.id === cv.categoryId)?.name)), [documents, categories, search]);
  // Someone else may have deleted the category or the folder that was open.
  const category = chosen === 'none' || categories.some((item) => item.id === chosen) ? chosen : null;
  const openCategory = categories.find((item) => item.id === category);
  const openFolder = kind === 'cv' ? (folders.find((folder) => folder.id === kept) ?? null) : null;
  const place: Place = openFolder || kept === 'archived' || kept === 'trashed' || (kept === 'none' && kind === 'cv') ? kept : 'all';
  const looking = search.trim() !== '' || tag !== null || category !== null;
  const inKind = found.filter((cv) => cv.kind === kind);
  const count = (at: Place) => inKind.filter((cv) => isIn(cv, at, folders, true)).length;
  const shown = inKind.filter((cv) => isIn(cv, place, folders, looking) && (!tag || cv.tags.includes(tag)) && (!category || (cv.categoryId ?? 'none') === category));
  const inside = (parentId: string | null) => folders.filter((folder) => folder.parentId === parentId);
  const foldersShown = openFolder && !looking ? inside(openFolder.id) : [];
  const tags = [...new Set((documents ?? []).filter((cv) => cv.kind === kind && cv.status === 'active').flatMap((cv) => cv.tags))].sort();

  /** Runs a change, then reads the library again. A failure is shown at the top of the page. */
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

  const open = (cv: CvDocument) => (window.location.hash = `/cvs/${cv.id}`);

  const copy = (cv: CvDocument) =>
    run(async () => {
      open(await copyCv(cv, { name: `${cv.name} copy`.slice(0, 120) }));
    });

  const downloadText = (cv: CvDocument) =>
    run(async () => {
      await pinVersions([cv]);
      download(fileNames([cv.name], '.typ')[0]!, stamp(cv));
    });

  const downloadAll = () =>
    run(async () => {
      const exported = libraryFiles(documents!, await loadFiles());
      await pinVersions(documents!.filter((cv) => cv.status !== 'trashed'));
      const read = await Promise.all(exported.map(async (file) => ('data' in file ? file : { name: file.name, data: await readObject(file.object) })));
      download('CVs.zip', zip(read), 'application/zip');
    });

  const remove = async (cv: CvDocument) => {
    const yes = await confirm({
      title: `Delete ${cv.name} forever?`,
      action: 'Delete forever',
      body: (
        <>
          <p>Its text, history, comments, files and stored PDFs are all deleted. This can't be undone.</p>
          {cv.siteRole && <p>The site keeps the PDF it has now.</p>}
        </>
      ),
    });
    if (yes) await run(() => deleteCv(cv.id));
  };

  const removeFolder = async (folder: Folder) => {
    const goes = folder.parentId ? pathName(folders, folder.parentId) : null;
    const yes = await confirm({
      title: `Delete the folder ${folder.name}?`,
      action: 'Delete folder',
      body: <p>Only the folder is deleted. The CVs and folders in it {goes ? `move to ${goes}` : 'stay in the library, outside of it'}.</p>,
    });
    if (!yes) return;
    await run(async () => {
      await deleteFolder(folder.id);
      setPlace(folder.parentId ?? 'all');
    });
  };

  /** A file from a computer: an edit of the CV it was downloaded from, or a new one. */
  const add = (files: File[]) =>
    run(async () => {
      const done: string[] = [];
      // A new CV gets the layout uploaded with it, or else the first one there is.
      let layoutId = documents!.find((cv) => cv.kind === 'layout' && cv.status === 'active')?.id;
      for (const file of files) {
        const { content, id, version } = readStamp(await file.text());
        const known = documents!.find((cv) => cv.id === id);
        if (known && content === known.content) {
          done.push(`${known.name} already had this text.`);
        } else if (known) {
          await takeIn(known, content, version!);
          done.push(known.version === version ? `${known.name} updated.` : `${known.name} updated. It had changed since you downloaded it, so both edits are in it now. Give it a read.`);
        } else {
          const kind = isLayoutText(content) ? 'layout' : 'cv';
          if (kind === 'cv' && !layoutId) throw new Error(`${file.name} needs a layout. Upload a layout first.`);
          const name = nameOfFile(file.name);
          const said = categoryOfFile(file.name, categories)?.id ?? null;
          const made = await createCv({ kind, name, content, folderId: kind === 'cv' ? (openFolder?.id ?? null) : null, categoryId: kind === 'cv' ? (openCategory?.id ?? said) : null, layoutId: kind === 'cv' ? layoutId : null });
          if (kind === 'layout') layoutId = made.id;
          done.push(`${name} added${kind === 'layout' ? ' to the layouts' : ''}.`);
        }
      }
      setNotice(done.join(' '));
    });

  const itemsFor = (cv: CvDocument): MenuItem[] => {
    const change = (only: DetailsPart): MenuItem => ({ label: PARTS[only], run: () => setForm({ details: cv, only }) });
    const status = (label: string, to: CvDocument['status'], danger = false): MenuItem => ({ label, danger, run: () => run(() => changeCv(cv.id, { status: to })) });
    const trashed = cv.status === 'trashed';
    return [
      { label: 'Open', run: () => open(cv) },
      { label: 'Open in a new tab', run: () => void window.open(`#/cvs/${cv.id}`, '_blank') },
      null,
      ...(trashed
        ? []
        : [
            change('name'),
            ...(cv.kind === 'cv' ? [change('folder'), change('category')] : []),
            change('tags'),
            // One that was sent keeps the layout it was sent with.
            ...(cv.kind === 'cv' && !cv.frozenAt ? [change('layout')] : []),
            null,
            { label: 'Make a copy', run: () => copy(cv) },
          ]),
      { label: 'Download the text', run: () => downloadText(cv) },
      { label: 'See activity', run: () => history.showCv(cv.id) },
      null,
      cv.status === 'active' ? status('Archive', 'archived') : status(trashed ? 'Restore' : 'Take out of the archive', 'active'),
      trashed ? { label: 'Delete forever', danger: true, run: () => remove(cv) } : status('Move to the trash', 'trashed', true),
    ];
  };
  const itemsForFolder = (folder: Folder): MenuItem[] => [
    { label: 'Open', run: () => setPlace(folder.id) },
    null,
    { label: 'Rename folder', run: () => setForm({ folder, only: 'name', parentId: folder.parentId }) },
    { label: 'Move', run: () => setForm({ folder, only: 'folder', parentId: folder.parentId }) },
    { label: 'New folder inside', run: () => setForm({ parentId: folder.id }) },
    null,
    { label: 'Delete folder', danger: true, run: () => removeFolder(folder) },
  ];
  const menuFor = (label: string, items: () => MenuItem[]) => (event: React.MouseEvent) => {
    event.preventDefault();
    setMenu({ label, at: pointOf(event), items: items() });
  };

  // ── dragging into a folder ──
  const drag = (what: { cv: CvDocument } | { folder: Folder }) => ({
    draggable: true,
    onDragStart: (event: DragEvent) => {
      event.dataTransfer.effectAllowed = 'move';
      setDragged(what);
    },
    onDragEnd: () => (setDragged(null), setOver(undefined)),
  });
  /** Whether what's being dragged isn't there yet, and can be. */
  const fits = (to: string | null) => dragged !== null && ('cv' in dragged ? dragged.cv.folderId !== to : dragged.folder.parentId !== to && !pathOf(folders, to).includes(dragged.folder));
  const accept = (to: string | null) => (event: DragEvent) => {
    if (!fits(to)) return;
    event.preventDefault();
    setOver(to);
  };
  const drop = (to: string | null) => ({
    // Both ask whether it can be dropped here, and a quick drop only gets to the first.
    onDragEnter: accept(to),
    onDragOver: accept(to),
    onDragLeave: () => setOver(undefined),
    onDrop: (event: DragEvent) => {
      event.preventDefault();
      const what = dragged!;
      setDragged(null);
      setOver(undefined);
      run(() => ('cv' in what ? changeCv(what.cv.id, { folderId: to }) : saveFolder({ ...what.folder, parentId: to })));
    },
  });
  const dropLook = (to: string | null) => (fits(to) ? (over === to ? ' drop over' : ' drop') : '');

  if (error && !documents) return <p className="error">{error}</p>;
  if (!documents) return <p className="empty">Reading the CVs…</p>;

  /** `props` are what a folder's button also has: its menu, and being dragged and dropped on. */
  const placeButton = (id: Place, label: string, on = place === id, props: React.ComponentProps<'button'> = {}) => (
    <button key={id} type="button" {...props} className={`${on ? 'on' : ''}${props.className ?? ''}`} aria-pressed={on} onClick={() => setPlace(id)}>
      {label} <small>{count(id)}</small>
    </button>
  );
  const path = pathOf(folders, openFolder?.id ?? null);
  const categoryChip = (id: string, label: string, icon: Category | undefined) => (
    <button key={id} type="button" className={`chip${category === id ? ' on' : ''}`} aria-pressed={category === id} onClick={() => setCategory(category === id ? null : id)}>
      <CategoryIcon category={icon} /> {label} <small>{inKind.filter((cv) => isIn(cv, place, folders, true) && (cv.categoryId ?? 'none') === id).length}</small>
    </button>
  );

  return (
    <div className="page cvs-page">
      {confirmDialog}
      <BarActions>
        <button type="button" className="primary" disabled={!documents.some((cv) => cv.kind === 'layout')} onClick={() => setForm('new')}>
          New CV
        </button>
      </BarActions>
      <div className="page-head">
        <h1>CVs</h1>
        <div className="mode-switch cv-kinds" role="group" aria-label="What to show">
          {(Object.keys(KINDS) as CvDocument['kind'][]).map((id) => (
            <button key={id} type="button" className={kind === id ? 'on' : ''} aria-pressed={kind === id} onClick={() => (setKind(id), setPlace('all'), setTag(null), setCategory(null))}>
              {KINDS[id]} <small>{documents.filter((cv) => cv.kind === id && cv.status === 'active').length}</small>
            </button>
          ))}
        </div>
        <p>
          {kind === 'cv'
            ? 'Every CV, saved as text you can edit. Only the Owner and Admins see this page.'
            : "A layout is the look that CVs share: their fonts, spacing and headings. It isn't a CV itself. Changing one changes every CV that uses it, except the ones already sent. To start a new one, copy one from its ⋯ menu."}
        </p>
      </div>
      {(failure ?? error) && <p className="error">{failure ?? error}</p>}
      {notice && <p className="success">{notice}</p>}

      <div className="cv-tools">
        <input type="search" aria-label={`Search the ${KINDS[kind]}`} placeholder={`Search names, ${kind === 'cv' ? 'categories, ' : ''}tags and text`} value={search} onChange={(event) => setSearch(event.target.value)} />
        <button type="button" onClick={() => upload.current!.click()} title="Typst files (.typ). New CVs go in the folder and the category that are open.">
          Upload
        </button>
        <input
          ref={upload}
          type="file"
          accept=".typ"
          multiple
          hidden
          onChange={(event) => {
            const files = [...event.target.files!];
            event.target.value = '';
            // Layouts first, since the CVs beside them need one.
            Promise.all(files.map(async (file) => ({ file, layout: isLayoutText(readStamp(await file.text()).content) }))).then((read) => add(read.sort((a, b) => Number(b.layout) - Number(a.layout)).map(({ file }) => file)));
          }}
        />
        <button type="button" disabled={!documents.length} onClick={downloadAll}>
          Download all
        </button>
        <button type="button" onClick={() => setForm('words')} title="Names and words the panel looks for in every CV, so they never go out by mistake">
          Words to avoid
        </button>
      </div>

      <div className="media-filter" role="group" aria-label={`Which ${KINDS[kind]}`}>
        {placeButton('all', 'All')}
        {kind === 'cv' && (
          <>
            {inside(null).map((folder) => placeButton(folder.id, folder.name, path[0] === folder, { ...drag({ folder }), ...drop(folder.id), className: dropLook(folder.id), onContextMenu: menuFor(folder.name, () => itemsForFolder(folder)) }))}
            {folders.length > 0 && placeButton('none', 'No folder', undefined, { ...drop(null), className: dropLook(null) })}
            <button type="button" className="ghost" onClick={() => setForm({ parentId: openFolder?.id ?? null })}>
              + New folder
            </button>
          </>
        )}
        <span className="cv-put-away">
          {placeButton('archived', 'Archived')}
          {placeButton('trashed', 'Trash')}
        </span>
      </div>
      {openFolder && (
        <div className="cv-folder-bar">
          <nav aria-label="Folder">
            {path.map((folder) =>
              folder === openFolder ? (
                <strong key={folder.id}>{folder.name}</strong>
              ) : (
                <span key={folder.id}>
                  <button type="button" {...drop(folder.id)} className={`ghost small${dropLook(folder.id)}`} onClick={() => setPlace(folder.id)}>
                    {folder.name}
                  </button>{' '}
                  /{' '}
                </span>
              ),
            )}
          </nav>
          <button type="button" className="icon-button" aria-haspopup="menu" aria-label={`Actions for the folder ${openFolder.name}`} onClick={menuFor(openFolder.name, () => itemsForFolder(openFolder))}>
            ⋯
          </button>
        </div>
      )}
      {kind === 'cv' && (
        <div className="chips cv-tags" role="group" aria-label="Categories">
          {categories.map((item) => categoryChip(item.id, item.name, item))}
          {(category === 'none' || inKind.some((cv) => cv.categoryId === null && cv.status !== 'trashed')) && categoryChip('none', 'No category', undefined)}
          <button type="button" className="chip ghost" onClick={() => setForm('categories')}>
            Edit categories
          </button>
        </div>
      )}
      {tags.length > 0 && (
        <div className="chips cv-tags" role="group" aria-label="Tags">
          {tags.map((item) => (
            <button key={item} type="button" className={`chip${tag === item ? ' on' : ''}`} aria-pressed={tag === item} onClick={() => setTag(tag === item ? null : item)}>
              {item}
            </button>
          ))}
        </div>
      )}

      {shown.length || foldersShown.length ? (
        <CvList
          kind={kind}
          shown={shown}
          foldersShown={foldersShown}
          documents={documents}
          folders={folders}
          categories={categories}
          withFolder={!openFolder || looking}
          nameOf={nameOf}
          countIn={count}
          sort={sort}
          onSort={setSort}
          onOpenFolder={setPlace}
          rowOf={(cv) => ({
            ...(cv.kind === 'cv' && cv.status === 'active' && drag({ cv })),
            className: dragged && 'cv' in dragged && dragged.cv.id === cv.id ? 'dragging' : '',
            onContextMenu: menuFor(cv.name, () => itemsFor(cv)),
          })}
          rowOfFolder={(folder) => ({ ...drag({ folder }), ...drop(folder.id), className: dropLook(folder.id), onContextMenu: menuFor(folder.name, () => itemsForFolder(folder)) })}
          menuOf={(cv) => menuFor(cv.name, () => itemsFor(cv))}
          menuOfFolder={(folder) => menuFor(folder.name, () => itemsForFolder(folder))}
        />
      ) : (
        <p className="empty">{!documents.length ? 'No CVs yet. Upload a layout and its CVs to start.' : looking ? 'Nothing here matches.' : openFolder ? "This folder is empty. A CV you make or upload while it's open goes in it." : 'Nothing here.'}</p>
      )}

      {menu && <Menu {...menu} onClose={closeMenu} />}
      {form === 'new' && <NewCv documents={documents} folders={folders} categories={categories} openFolder={openFolder?.id ?? null} openCategory={openCategory?.id ?? null} onCreated={open} onClose={() => setForm(null)} />}
      {form === 'categories' && <CategoriesForm categories={categories} documents={documents} onSaved={reload} onClose={() => setForm(null)} />}
      {form === 'words' && <WordsToAvoid rules={rules} onSaved={reload} onClose={() => setForm(null)} />}
      {form && typeof form === 'object' && 'details' in form && <CvDetails cv={form.details} only={form.only} documents={documents} folders={folders} categories={categories} nameOf={nameOf} onSaved={reload} onClose={() => setForm(null)} />}
      {form && typeof form === 'object' && 'parentId' in form && <FolderForm folder={form.folder} only={form.only} parentId={form.parentId} folders={folders} onSaved={reload} onClose={() => setForm(null)} />}
    </div>
  );
}
