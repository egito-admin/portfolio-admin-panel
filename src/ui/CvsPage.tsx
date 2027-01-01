/**
 * The library: every CV, cover letter, email and direct message as text, in folders, to open, copy, tag, archive,
 * delete and download. The layouts, the look they share, have a list of their own. Only the
 * Owner and Admins get here. A CV opens in its editor (CvEditor.tsx).
 */
import { useMemo, useRef, useState, type DragEvent } from 'react';
import { faFolder } from '@fortawesome/free-solid-svg-icons/faFolder';
import { changeCv, createCv, loadFiles, loadVersions, openText, pinVersions, readObject, saveFolder, type Category, type CvDocument, type Folder, type Purpose } from '../cv/api.ts';
import { download } from '../cv/download.ts';
import { emailOf, withHead } from '../cv/email.ts';
import { categoryOfFile, isIn, libraryFiles, listOf, matches, nameOfFile, pathName, pathOf, type List, type Place, type Sort, type SortBy } from '../cv/library.ts';
import { merge } from '../cv/live.ts';
import { isLayoutText, readStamp, saysLetter } from '../cv/source.ts';
import { useLibrary } from '../cv/useLibrary.ts';
import { useStored } from './useStored.ts';
import { zip } from '../cv/zip.ts';
import { AnswerSheets, useSheets } from './AnswerSheets.tsx';
import { CategoriesForm } from './CvCategories.tsx';
import { CvList, CategoryIcon, sortBy, sortsOf } from './CvList.tsx';
import { useHistory } from './History.tsx';
import { ListTools } from './ListTools.tsx';
import { Icon } from './Sidebar.tsx';
import { BarActions } from './TopBar.tsx';
import { useCvMenu } from './useCvMenu.tsx';
import { useNarrow } from './useNarrow.ts';
import { WordsToAvoid } from './WordsToAvoid.tsx';

const LISTS: Record<List, string> = { cv: 'CVs', letter: 'Cover letters', email: 'Emails', dm: 'Direct messages', layout: 'Layouts' };
const TABS: (List | 'answers')[] = ['cv', 'letter', 'email', 'dm', 'answers', 'layout'];
const NEW: Record<List, string> = { cv: 'New CV', letter: 'New cover letter', email: 'New email', dm: 'New message', layout: 'New layout' };
const ABOUT: Record<List, string> = {
  cv: 'Every CV, saved as text you can edit. Only the Owner and Admins see this page.',
  letter: 'Every cover letter: with a page that becomes a PDF, or as only text for a form.',
  email: 'Every email to a company, as it will look in Outlook, with its subject and what to attach.',
  dm: 'Every message for LinkedIn or Reddit, as only text, with what was said before it.',
  layout: "A layout is the look that CVs or cover letters share: their fonts, spacing and headings. Changing one changes everything that uses it, except what was already sent.",
};

/** The places that aren't a folder. */
const PLACES: Record<string, string> = { none: 'No folder', archived: 'Archived', trashed: 'Trash' };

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
  const library = useLibrary();
  const { documents, folders, categories, rules, noteCounts, error, reload, nameOf } = library;
  const history = useHistory();
  // Kept, so coming back from a CV shows the folder it was opened from.
  const [tab, setTab] = useStored<(typeof TABS)[number]>('cv-library-kind', 'cv');
  const sheets = useSheets();
  const list = tab === 'answers' ? 'cv' : tab;
  const inFolders = list !== 'layout';
  const [kept, setPlace] = useStored<Place>('cv-library-place', 'all');
  const [search, setSearch] = useState('');
  const [tag, setTag] = useState<string | null>(null);
  // A category's id, or 'none' for the CVs without one.
  const [chosen, setCategory] = useState<string | null>(null);
  const [sort, setSort] = useStored<Sort>('cv-library-sort', { by: 'edited', down: true });
  const [form, setForm] = useState<'words' | 'categories' | null>(null);
  const narrow = useNarrow();
  // What's being dragged, and the folder it's over (null when that's outside of any).
  const [dragged, setDragged] = useState<{ cv: CvDocument } | { folder: Folder } | null>(null);
  const [over, setOver] = useState<string | null | undefined>();
  const actions = useCvMenu({
    library,
    open: (cv) => (window.location.hash = `/cvs/${cv.id}`),
    seeActivity: (cv) => history.showCv(cv.id),
    openFolder: setPlace,
    onFolderGone: (folder) => setPlace(folder.parentId ?? 'all'),
  });
  const { run, setNotice, menuOf, menuOfFolder } = actions;
  const upload = useRef<HTMLInputElement>(null);

  const found = useMemo(() => (documents ?? []).filter((cv) => matches(cv, search, categories.find((item) => item.id === cv.categoryId)?.name)), [documents, categories, search]);
  // Someone else may have deleted the category or the folder that was open.
  const category = chosen === 'none' || categories.some((item) => item.id === chosen) ? chosen : null;
  const openCategory = categories.find((item) => item.id === category);
  const openFolder = inFolders ? (folders.find((folder) => folder.id === kept) ?? null) : null;
  const place: Place = openFolder || kept === 'archived' || kept === 'trashed' || (kept === 'none' && inFolders) ? kept : 'all';
  const looking = search.trim() !== '' || tag !== null || category !== null;
  const inKind = found.filter((cv) => listOf(cv) === list);
  const count = (at: Place) => inKind.filter((cv) => isIn(cv, at, folders, true)).length;
  const shown = inKind.filter((cv) => isIn(cv, place, folders, looking) && (!tag || cv.tags.includes(tag)) && (!category || (cv.categoryId ?? 'none') === category));
  const inside = (parentId: string | null) => folders.filter((folder) => folder.parentId === parentId);
  const foldersShown = openFolder && !looking ? inside(openFolder.id) : [];
  const tags = [...new Set((documents ?? []).filter((cv) => listOf(cv) === list && cv.status === 'active').flatMap((cv) => cv.tags))].sort();

  const downloadAll = () =>
    run(async () => {
      const exported = libraryFiles(documents!, await loadFiles());
      await pinVersions(documents!.filter((cv) => cv.status !== 'trashed'));
      const read = await Promise.all(exported.map(async (file) => ('data' in file ? file : { name: file.name, data: await readObject(file.object) })));
      download('CVs and letters.zip', zip(read), 'application/zip');
    });

  /** A file from a computer: an edit of the CV it was downloaded from, or a new one. */
  const add = (files: File[]) =>
    run(async () => {
      const done: string[] = [];
      // A new one gets the layout for its kind that's uploaded with it, or else the first one there is.
      const firstFor = (purpose: Purpose) => documents!.find((cv) => cv.kind === 'layout' && cv.purpose === purpose && cv.status === 'active')?.id;
      const layoutIds: Record<Purpose, string | undefined> = { cv: firstFor('cv'), letter: firstFor('letter'), email: undefined, dm: undefined };
      for (const file of files) {
        const { content, id, version } = readStamp(await file.text());
        const known = documents!.find((cv) => cv.id === id);
        if (known && content === known.content) {
          done.push(`${known.name} already had this text.`);
        } else if (known) {
          await takeIn(known, content, version!);
          done.push(known.version === version ? `${known.name} updated.` : `${known.name} updated. It had changed since you downloaded it, so both edits are in it now. Give it a read.`);
        } else {
          const isText = /\.txt$/i.test(file.name);
          const isEmail = isText && (list === 'email' || (list !== 'dm' && emailOf(content) !== null));
          const kind = !isText && isLayoutText(content) ? 'layout' : 'cv';
          // A file that doesn't say what it's for is for the list that's open.
          const purpose: Purpose = isEmail ? 'email' : isText && list === 'dm' ? 'dm' : isText || saysLetter(content) || list === 'letter' ? 'letter' : 'cv';
          const layoutId = kind === 'layout' || isText ? null : layoutIds[purpose];
          if (layoutId === undefined) throw new Error(`${file.name} needs a layout for ${purpose === 'cv' ? 'CVs' : 'cover letters'}. Upload one first.`);
          const name = nameOfFile(file.name);
          const said = categoryOfFile(file.name, categories)?.id ?? null;
          const made = await createCv({ kind, purpose, isText, name, content: isEmail ? withHead(content) : content, folderId: kind === 'cv' ? (openFolder?.id ?? null) : null, categoryId: kind === 'cv' ? (openCategory?.id ?? said) : null, layoutId });
          if (kind === 'layout') layoutIds[purpose] = made.id;
          done.push(`${name} added${kind === 'layout' ? ` to the layouts, for ${purpose === 'cv' ? 'CVs' : 'cover letters'}` : purpose === 'letter' ? ' to the cover letters' : isEmail ? ' to the emails' : purpose === 'dm' ? ' to the direct messages' : ''}.`);
        }
      }
      setNotice(done.join(' '));
    });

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
  if (!documents) return <p className="empty">Reading the library…</p>;

  /** `props` are what a folder's button also has: its menu, and being dragged and dropped on. */
  const placeButton = (id: Place, label: string, on = place === id, props: React.ComponentProps<'button'> = {}) => (
    <button key={id} type="button" {...props} className={`${on ? 'on' : ''}${props.className ?? ''}`} aria-pressed={on} onClick={() => setPlace(id)}>
      {label} <small>{count(id)}</small>
    </button>
  );
  const path = pathOf(folders, openFolder?.id ?? null);
  const countOfCategory = (id: string) => inKind.filter((cv) => isIn(cv, place, folders, true) && (cv.categoryId ?? 'none') === id).length;
  const hasUncategorized = category === 'none' || inKind.some((cv) => cv.categoryId === null && cv.status !== 'trashed');
  const categoryChip = (id: string, label: string, icon: Category | undefined) => (
    <button key={id} type="button" className={`chip${category === id ? ' on' : ''}`} aria-pressed={category === id} onClick={() => setCategory(category === id ? null : id)}>
      <CategoryIcon category={icon} /> {label} <small>{countOfCategory(id)}</small>
    </button>
  );
  const pickFiles = () => upload.current!.click();
  const withFolder = !openFolder || looking;

  const onPhone = narrow && (
    <ListTools
      label={`Search the ${LISTS[list]}`}
      text={search}
      onText={setSearch}
      groups={[
        {
          label: inFolders ? 'Folder' : 'Show',
          chosen: place,
          usual: 'all',
          onChoose: setPlace,
          options: [
            { id: 'all', label: 'All' },
            ...(inFolders ? folders.map(({ id }) => ({ id, label: pathName(folders, id), icon: <Icon of={faFolder} /> })).sort((a, b) => a.label.localeCompare(b.label)) : []),
            ...(inFolders && folders.length ? [{ id: 'none', label: 'No folder' }] : []),
            { id: 'archived', label: 'Archived' },
            { id: 'trashed', label: 'Trash' },
          ].map((option) => ({ ...option, count: count(option.id) })),
        },
        ...(inFolders && (categories.length || hasUncategorized)
          ? [
              {
                label: 'Category',
                chosen: category,
                usual: null,
                onChoose: setCategory,
                options: [...categories.map((item) => ({ id: item.id, label: item.name, icon: <CategoryIcon category={item} /> })), ...(hasUncategorized ? [{ id: 'none', label: 'No category' }] : [])].map((option) => ({ ...option, count: countOfCategory(option.id) })),
              },
            ]
          : []),
        ...(tags.length ? [{ label: 'Tag', chosen: tag, usual: null, onChoose: setTag, options: tags.map((id) => ({ id, label: id })) }] : []),
        { label: 'Sort by', chosen: sort.by, onChoose: (id: SortBy) => setSort(sortBy(id)), options: sortsOf(list, withFolder) },
      ]}
      more={[
        { label: 'Upload', run: pickFiles },
        ...(documents.length ? [{ label: 'Download all', run: downloadAll }] : []),
        ...(inFolders ? [{ label: openFolder ? 'New folder inside' : 'New folder', run: () => actions.newFolder(openFolder?.id ?? null) }, { label: 'Edit categories', run: () => setForm('categories') }] : []),
        { label: 'Words to avoid', run: () => setForm('words') },
        ...(openFolder ? [null, ...actions.changesTo(openFolder)] : []),
      ]}
    />
  );

  const head = (
    <div className="page-head">
      <h1>Documents</h1>
      <div className="mode-switch view-switch" role="group" aria-label="What to show">
        {TABS.map((id) =>
          id === 'answers' ? (
            <button key={id} type="button" className={tab === id ? 'on' : ''} aria-pressed={tab === id} onClick={() => setTab(id)}>
              Form answers <small>{sheets.sheets?.filter(({ isSent }) => !isSent).length ?? ''}</small>
            </button>
          ) : (
            <button key={id} type="button" className={tab === id ? 'on' : ''} aria-pressed={tab === id} onClick={() => (setTab(id), setPlace('all'), setTag(null), setCategory(null))}>
              {LISTS[id]} <small>{documents.filter((cv) => listOf(cv) === id && cv.status === 'active').length}</small>
            </button>
          ),
        )}
      </div>
      <p>{tab === 'answers' ? "What was written for each job's form, one question at a time. Claude looks at these when it answers a new form." : ABOUT[list]}</p>
    </div>
  );
  if (tab === 'answers') {
    return (
      <div className="page list-page">
        {head}
        <AnswerSheets {...sheets} />
      </div>
    );
  }

  return (
    <div className="cvs-space" onContextMenu={actions.menuOfSpace(openFolder?.id ?? null, openCategory?.id ?? null, inFolders)}>
      <div className="page list-page">
        <BarActions>
          <button type="button" className="primary" disabled={!actions.canMake(list)} onClick={() => actions.newOne(list, openFolder?.id ?? null, openCategory?.id ?? null)}>
            {NEW[list]}
          </button>
        </BarActions>
        {head}
        {error && <p className="error">{error}</p>}
        {actions.messages}

        <input
          ref={upload}
          type="file"
          accept=".typ,.txt"
          multiple
          hidden
          onChange={(event) => {
            const files = [...event.target.files!];
            event.target.value = '';
            // Layouts first, since what comes with them needs one.
            Promise.all(files.map(async (file) => ({ file, layout: isLayoutText(readStamp(await file.text()).content) }))).then((read) => add(read.sort((a, b) => Number(b.layout) - Number(a.layout)).map(({ file }) => file)));
          }}
        />
        {onPhone || (
          <>
            <div className="list-tools">
              <input type="search" aria-label={`Search the ${LISTS[list]}`} placeholder={`Search names, ${inFolders ? 'categories, ' : ''}tags and text`} value={search} onChange={(event) => setSearch(event.target.value)} />
              <button type="button" onClick={pickFiles} title="Typst files (.typ), or a letter, an email or a direct message as text (.txt). New ones go in the folder and the category that are open.">
                Upload
              </button>
              <button type="button" disabled={!documents.length} onClick={downloadAll}>
                Download all
              </button>
              <button type="button" onClick={() => setForm('words')} title="The names and words the panel looks for in games, settings and CVs">
                Words to avoid
              </button>
            </div>
            <div className="media-filter" role="group" aria-label={`Which ${LISTS[list]}`}>
              {placeButton('all', 'All')}
              {inFolders && (
                <>
                  {inside(null).map((folder) => placeButton(folder.id, folder.name, path[0] === folder, { ...drag({ folder }), ...drop(folder.id), className: dropLook(folder.id), onContextMenu: menuOfFolder(folder) }))}
                  {folders.length > 0 && placeButton('none', 'No folder', undefined, { ...drop(null), className: dropLook(null) })}
                  <button type="button" className="ghost" onClick={() => actions.newFolder(openFolder?.id ?? null)}>
                    + New folder
                  </button>
                </>
              )}
              <span className="list-asides">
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
                <button type="button" className="icon-button" aria-haspopup="menu" aria-label={`Actions for the folder ${openFolder.name}`} onClick={menuOfFolder(openFolder)}>
                  ⋯
                </button>
              </div>
            )}
            {inFolders && (
              <div className="chips list-chips" role="group" aria-label="Categories">
                {categories.map((item) => categoryChip(item.id, item.name, item))}
                {hasUncategorized && categoryChip('none', 'No category', undefined)}
                <button type="button" className="chip ghost" onClick={() => setForm('categories')}>
                  Edit categories
                </button>
              </div>
            )}
            {tags.length > 0 && (
              <div className="chips list-chips" role="group" aria-label="Tags">
                {tags.map((item) => (
                  <button key={item} type="button" className={`chip${tag === item ? ' on' : ''}`} aria-pressed={tag === item} onClick={() => setTag(tag === item ? null : item)}>
                    {item}
                  </button>
                ))}
              </div>
            )}
          </>
        )}

        {shown.length || foldersShown.length ? (
          <CvList
            list={list}
            shown={shown}
            foldersShown={foldersShown}
            documents={documents}
            noteCounts={noteCounts}
            folders={folders}
            categories={categories}
            withFolder={withFolder}
            nameOf={nameOf}
            countIn={count}
            sort={sort}
            onSort={setSort}
            isSortedElsewhere={narrow}
            onOpenFolder={setPlace}
            rowOf={(cv) => ({
              ...(cv.kind === 'cv' && cv.status === 'active' && drag({ cv })),
              className: dragged && 'cv' in dragged && dragged.cv.id === cv.id ? 'dragging' : '',
            })}
            rowOfFolder={(folder) => ({ ...drag({ folder }), ...drop(folder.id), className: dropLook(folder.id) })}
            menuOf={menuOf}
            menuOfFolder={menuOfFolder}
          />
        ) : (
          <p className="empty">{!documents.length ? 'No CVs yet. Upload a layout and its CVs to start.' : looking ? 'Nothing here matches.' : openFolder ? "This folder is empty. What you make or upload while it's open goes in it." : list === 'letter' && place === 'all' ? 'No cover letters yet. "New cover letter" starts one.' : list === 'email' && place === 'all' ? 'No emails yet. "New email" starts one, and a job that only asks for an email gets one from Claude.' : list === 'dm' && place === 'all' ? 'No direct messages yet. "New message" starts one, and so does "Attach a document" in a job.' : 'Nothing here.'}</p>
        )}

        {actions.dialogs}
        {form === 'categories' && <CategoriesForm categories={categories} documents={documents} onSaved={reload} onClose={() => setForm(null)} />}
        {form === 'words' && <WordsToAvoid rules={rules} onSaved={reload} onClose={() => setForm(null)} />}
      </div>
    </div>
  );
}
