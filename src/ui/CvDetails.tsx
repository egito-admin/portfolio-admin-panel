/** The forms of the library: the details of a CV, a letter or a layout, a new one, and a folder. */
import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { changeCv, copyCv, createCv, presentSource, putFile, saveFolder, type Category, type CvDocument, type Folder, type Purpose } from '../cv/api.ts';
import { BLANK_EMAIL, BLANK_MESSAGE } from '../cv/email.ts';
import { byWhom, listOf, pathName, pathOf, readTags, type List } from '../cv/library.ts';
import { asTypst } from '../cv/plainText.ts';
import { blankFor, PLAIN_LETTER_LAYOUT } from '../cv/source.ts';
import { wordsOf } from '../cv/typst.ts';
import { loadTemplates, openTemplate, type Template } from '../cv/universe.ts';
import { madeOn } from '../content/time.ts';
import { Modal } from './Modal.tsx';

/** A form in a pop-up: one main button that waits for the save, and says why it failed. */
export function FormModal({ title, action, onSave, onClose, children }: { title: string; action: string; onSave: () => Promise<void>; onClose: () => void; children: ReactNode }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    try {
      await onSave();
      onClose();
    } catch (failure) {
      setError((failure as Error).message);
      setBusy(false);
    }
  };
  return (
    <Modal title={title} onClose={onClose}>
      <form onSubmit={submit}>
        {children}
        {error && <p className="error">{error}</p>}
        <div className="row modal-actions">
          <button type="button" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="primary" disabled={busy}>
            {action}
          </button>
        </div>
      </form>
    </Modal>
  );
}

/** The layouts a CV or a letter can have, and the one it has now even if that was put away. */
export const activeLayouts = (documents: CvDocument[], purpose: Purpose, now?: string | null) => documents.filter((cv) => cv.kind === 'layout' && cv.purpose === purpose && (cv.status === 'active' || cv.id === now));

/** The layout field's choice of one that's made along with the letter. */
const NEW_LAYOUT = 'new';

function LayoutField({ layouts, purpose, canAdd, value, onChange }: { layouts: CvDocument[]; purpose: Purpose; canAdd?: boolean; value: string; onChange: (id: string) => void }) {
  return (
    <label className="field">
      <span>Layout, the look it shares with other {purpose === 'cv' ? 'CVs' : 'letters'}</span>
      <select value={value} onChange={(event) => onChange(event.target.value)}>
        {layouts.map((layout) => (
          <option key={layout.id} value={layout.id}>
            {layout.name}
          </option>
        ))}
        {canAdd && <option value={NEW_LAYOUT}>A new plain one, to change later</option>}
        <option value="">None, the {purpose === 'cv' ? 'CV' : 'letter'} has its own look</option>
      </select>
    </label>
  );
}

function PurposeField({ value, onChange, disabled, title }: { value: Purpose; onChange: (purpose: Purpose) => void; disabled?: boolean; title?: string }) {
  return (
    <label className="field">
      <span>What it's for</span>
      <select value={value} disabled={disabled} title={title} onChange={(event) => onChange(event.target.value as Purpose)}>
        <option value="cv">CVs</option>
        <option value="letter">Cover letters</option>
      </select>
    </label>
  );
}

function FolderField({ label, none, folders, value, onChange }: { label: string; none: string; folders: Folder[]; value: string | null; onChange: (id: string | null) => void }) {
  const choices = folders.map(({ id }) => ({ id, name: pathName(folders, id) })).sort((a, b) => a.name.localeCompare(b.name));
  return (
    <label className="field">
      <span>{label}</span>
      <select value={value ?? ''} onChange={(event) => onChange(event.target.value || null)}>
        <option value="">{none}</option>
        {choices.map(({ id, name }) => (
          <option key={id} value={id}>
            {name}
          </option>
        ))}
      </select>
    </label>
  );
}

function CategoryField({ categories, value, onChange }: { categories: Category[]; value: string | null; onChange: (id: string | null) => void }) {
  return (
    <label className="field">
      <span>Category, the kind of job it's for</span>
      <select value={value ?? ''} onChange={(event) => onChange(event.target.value || null)}>
        {categories.map((category) => (
          <option key={category.id} value={category.id}>
            {category.name}
          </option>
        ))}
        <option value="">No category</option>
      </select>
    </label>
  );
}

/** Adds a folder in `parentId`, or changes one part of `folder`. */
export function FolderForm({ folder, only, parentId, folders, onSaved, onClose }: { folder?: Folder; only?: 'name' | 'folder'; parentId: string | null; folders: Folder[]; onSaved: () => void; onClose: () => void }) {
  const [name, setName] = useState(folder?.name ?? '');
  const [inside, setInside] = useState(parentId);
  return (
    <FormModal
      title={only === 'name' ? 'Rename folder' : only === 'folder' ? `Move ${folder?.name}` : 'New folder'}
      action={folder ? 'Save' : 'Create'}
      onClose={onClose}
      onSave={async () => {
        await saveFolder({ id: folder?.id, name: name.trim(), parentId: inside });
        onSaved();
      }}
    >
      {only !== 'folder' && (
        <label className="field">
          <span>Name</span>
          <input autoFocus value={name} onChange={(event) => setName(event.target.value)} required maxLength={60} />
        </label>
      )}
      {only !== 'name' && <FolderField label="Inside" none="No other folder" folders={folders.filter(({ id }) => !folder || !pathOf(folders, id).includes(folder))} value={inside} onChange={setInside} />}
    </FormModal>
  );
}

/** The parts of a CV's details, each with the title of the form that changes only that one. */
export const PARTS = { name: 'Rename file', folder: 'Move', category: 'Change category', tags: 'Change tags', layout: 'Change layout' } as const;
export type DetailsPart = keyof typeof PARTS;

/** A CV's details, or `only` one part of them. */
export function CvDetails({ cv, only, documents, folders, categories, nameOf, onSaved, onClose }: { cv: CvDocument; only?: DetailsPart; documents: CvDocument[]; folders: Folder[]; categories: Category[]; nameOf: (user: string | null) => string; onSaved: () => void; onClose: () => void }) {
  const [name, setName] = useState(cv.name);
  const [folderId, setFolderId] = useState(cv.folderId);
  const [categoryId, setCategoryId] = useState(cv.categoryId);
  const [tags, setTags] = useState(cv.tags.join(', '));
  const [template, setTemplate] = useState(cv.isTemplate);
  const [purpose, setPurpose] = useState(cv.purpose);
  const [layoutId, setLayoutId] = useState(cv.layoutId);
  const usePurpose = (next: Purpose) => {
    setPurpose(next);
    // A layout is for one or the other, so the one it had can't stay.
    if (isCv) setLayoutId(next === cv.purpose ? cv.layoutId : (activeLayouts(documents, next)[0]?.id ?? null));
  };
  const isUsed = documents.some((other) => other.layoutId === cv.id);
  const original = documents.find((other) => other.id === cv.copiedFrom);
  const isCv = cv.kind === 'cv';
  const has = (part: DetailsPart) => (only ? only === part : part === 'folder' || part === 'category' ? isCv : part === 'layout' ? isCv && !cv.isText && !cv.frozenAt : true);
  const hasPurpose = !only && !cv.isText && !cv.frozenAt && !cv.sitePath;
  return (
    <FormModal
      title={only ? `${PARTS[only]}: ${cv.name}` : 'Details'}
      action="Save"
      onClose={onClose}
      onSave={async () => {
        await changeCv(cv.id, {
          ...(has('name') && { name: name.trim() }),
          ...(has('folder') && { folderId }),
          ...(has('category') && { categoryId }),
          ...(has('tags') && { tags: readTags(tags) }),
          ...(has('layout') && { layoutId: layoutId || null }),
          ...(hasPurpose && purpose !== cv.purpose && { purpose }),
          ...(!only && isCv && { isTemplate: template }),
        });
        onSaved();
      }}
    >
      {has('name') && (
        <label className="field">
          <span>Name</span>
          <input autoFocus={only === 'name'} value={name} onChange={(event) => setName(event.target.value)} required maxLength={120} />
        </label>
      )}
      {has('category') && <CategoryField categories={categories} value={categoryId} onChange={setCategoryId} />}
      {has('folder') && <FolderField label="Folder" none="No folder" folders={folders} value={folderId} onChange={setFolderId} />}
      {has('tags') && (
        <label className="field">
          <span>Tags, separated by commas</span>
          <input autoFocus={only === 'tags'} value={tags} onChange={(event) => setTags(event.target.value)} placeholder="unity, remote" />
        </label>
      )}
      {hasPurpose && <PurposeField value={purpose} onChange={usePurpose} disabled={isUsed} title={isUsed ? 'What uses this layout would lose it. Copy it, and change the copy.' : undefined} />}
      {has('layout') && <LayoutField purpose={purpose} layouts={activeLayouts(documents, purpose, cv.layoutId)} value={layoutId ?? ''} onChange={setLayoutId} />}
      {!only && isCv && (
        <label className="check-field">
          <input type="checkbox" checked={template} onChange={(event) => setTemplate(event.target.checked)} />
          Offer it as a template for new {{ cv: 'CVs', letter: 'letters', email: 'emails', dm: 'direct messages' }[cv.purpose]}
        </label>
      )}
      {!only && (
        <p className="hint">
          Created {madeOn(cv.createdAt)} by {byWhom(nameOf(cv.createdBy))}
          {original && (
            <>
              , as a copy of <a href={`#/cvs/${original.id}`}>{original.name}</a>
            </>
          )}
          .
        </p>
      )}
    </FormModal>
  );
}

const COMMUNITY = 'community';

/** A new CV with a template's text and files. It has no layout of ours: the template's package draws it. */
async function fromCommunity(template: Template, kept: { name: string; folderId: string | null; categoryId: string | null }): Promise<CvDocument> {
  const { content, files } = await openTemplate(template);
  const cv = await createCv({ kind: 'cv', purpose: 'cv', ...kept, content });
  for (const file of files) await putFile(cv.id, file.path, new Blob([file.bytes]));
  return cv;
}

function Templates({ chosen, onChoose }: { chosen: Template | null; onChoose: (template: Template | null) => void }) {
  const [templates, setTemplates] = useState<Template[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  useEffect(() => {
    loadTemplates().then(setTemplates, (failure: Error) => setError(failure.message));
    return () => onChoose(null);
    // Only when it opens and closes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  if (error) return <p className="error">Typst's list could not be read: {error}</p>;
  if (!templates) return <p className="hint">Reading Typst's list…</p>;
  const words = search.toLowerCase().split(/\s+/);
  const shown = templates.filter((item) => words.every((word) => `${item.name} ${item.description}`.toLowerCase().includes(word)));
  return (
    <>
      <input type="search" aria-label="Search the templates" placeholder={`Search ${templates.length} templates`} value={search} onChange={(event) => setSearch(event.target.value)} />
      <ul className="cv-templates">
        {shown.map((item) => (
          <li key={item.name}>
            <button type="button" aria-pressed={chosen?.name === item.name} className={chosen?.name === item.name ? 'on' : ''} title={item.description} onClick={() => onChoose(item)}>
              <img src={item.thumbnail} alt="" loading="lazy" />
              {item.name}
            </button>
          </li>
        ))}
      </ul>
      {chosen && (
        <p className="hint">
          {chosen.description} License: {chosen.license}.{' '}
          <a href={`https://typst.app/universe/package/${chosen.name}`} target="_blank" rel="noreferrer">
            About it
          </a>
          . If it asks for a font, upload that font in the CV's Files.
        </p>
      )}
    </>
  );
}

interface NewProps {
  /** Which list it's for. */
  list: List;
  documents: CvDocument[];
  folders: Folder[];
  categories: Category[];
  openFolder: string | null;
  openCategory: string | null;
  onCreated: (cv: CvDocument) => void;
  onClose: () => void;
}

export const NewOne = (props: NewProps) => (props.list === 'layout' ? <NewLayout {...props} /> : props.list === 'email' || props.list === 'dm' ? <NewMessage {...props} list={props.list} /> : <NewCv {...props} purpose={props.list} />);

/** A new layout, from one there is or a plain one for letters. */
function NewLayout({ documents, onCreated, onClose }: NewProps) {
  const layouts = documents.filter((cv) => cv.kind === 'layout' && cv.status === 'active');
  const [name, setName] = useState('');
  const [purpose, setPurpose] = useState<Purpose>('letter');
  const startsOf = (next: Purpose) => layouts.filter((cv) => cv.purpose === next);
  const [from, setFrom] = useState(startsOf('letter')[0]?.id ?? '');
  const source = layouts.find((cv) => cv.id === from);
  return (
    <FormModal
      title="New layout"
      action="Create"
      onClose={onClose}
      onSave={async () => {
        if (!source && purpose === 'cv') throw new Error('Choose a layout to start from. A first one for CVs is uploaded.');
        onCreated(source ? await copyCv(source, { name: name.trim(), purpose }) : await createCv({ kind: 'layout', purpose, name: name.trim(), content: PLAIN_LETTER_LAYOUT }));
      }}
    >
      <label className="field">
        <span>Name</span>
        <input autoFocus value={name} onChange={(event) => setName(event.target.value)} required maxLength={120} placeholder="Only we see it" />
      </label>
      <PurposeField value={purpose} onChange={(next) => (setPurpose(next), setFrom(startsOf(next)[0]?.id ?? ''))} />
      <label className="field">
        <span>Start from</span>
        <select value={from} onChange={(event) => setFrom(event.target.value)}>
          {layouts.map((cv) => (
            <option key={cv.id} value={cv.id}>
              {cv.name} (for {cv.purpose === 'cv' ? 'CVs' : 'letters'})
            </option>
          ))}
          {(purpose === 'letter' || !source) && <option value="">{purpose === 'letter' ? 'A plain one' : 'Choose one'}</option>}
        </select>
      </label>
    </FormModal>
  );
}

/** What a letter says, as the other form needs it: only words, or Typst code. */
async function lettersWords(letter: CvDocument, documents: CvDocument[], isText: boolean): Promise<string> {
  if (letter.isText === isText) return letter.content;
  return isText ? wordsOf(await presentSource(letter, documents.find((cv) => cv.id === letter.layoutId))) : asTypst(letter.content);
}

/** Makes a letter that's only the words of one with a page. */
export const makeTextVersion = (letter: CvDocument, words: string) =>
  createCv({ kind: 'cv', purpose: 'letter', isText: true, name: `${letter.name.slice(0, 113)} (text)`, content: words, folderId: letter.folderId, categoryId: letter.categoryId, tags: letter.tags, copiedFrom: letter.id, copiedVersion: letter.version });

/** A new email or direct message, from one there is or from an empty one. */
function NewMessage({ list, documents, folders, categories, openFolder, openCategory, onCreated, onClose }: NewProps & { list: 'email' | 'dm' }) {
  const noun = list === 'email' ? 'email' : 'direct message';
  const sources = documents.filter((cv) => listOf(cv) === list && cv.status === 'active').sort((a, b) => Number(b.isTemplate) - Number(a.isTemplate));
  const [name, setName] = useState('');
  const [folderId, setFolderId] = useState(openFolder);
  const [categoryId, setCategoryId] = useState(openCategory);
  const [from, setFrom] = useState(sources.find((cv) => cv.isTemplate)?.id ?? '');
  const source = sources.find((cv) => cv.id === from);
  return (
    <FormModal
      title={`New ${noun}`}
      action="Create"
      onClose={onClose}
      onSave={async () => {
        const kept = { name: name.trim(), folderId, categoryId };
        onCreated(source ? await copyCv(source, kept) : await createCv({ kind: 'cv', purpose: list, isText: true, ...kept, content: list === 'email' ? BLANK_EMAIL : BLANK_MESSAGE }));
      }}
    >
      <label className="field">
        <span>Name</span>
        <input autoFocus value={name} onChange={(event) => setName(event.target.value)} required maxLength={120} placeholder="Only we see it" />
      </label>
      <CategoryField categories={categories} value={categoryId} onChange={setCategoryId} />
      <FolderField label="Folder" none="No folder" folders={folders} value={folderId} onChange={setFolderId} />
      {sources.length > 0 && (
        <label className="field">
          <span>Start from</span>
          <select value={from} onChange={(event) => setFrom(event.target.value)}>
            {sources.map((cv) => (
              <option key={cv.id} value={cv.id}>
                {cv.name}
                {cv.isTemplate ? ' (template)' : ''}
              </option>
            ))}
            <option value="">An empty {noun}</option>
          </select>
        </label>
      )}
    </FormModal>
  );
}

function NewCv({ purpose, documents, folders, categories, openFolder, openCategory, onCreated, onClose }: NewProps & { purpose: Purpose }) {
  const isLetter = purpose === 'letter';
  const layouts = activeLayouts(documents, purpose);
  // Templates first.
  const sources = documents.filter((cv) => listOf(cv) === purpose && cv.status === 'active').sort((a, b) => Number(b.isTemplate) - Number(a.isTemplate));
  const [name, setName] = useState('');
  const [folderId, setFolderId] = useState(openFolder);
  // Until one is chosen, it's the category that's open, or else the one of the CV it starts from.
  const [chosen, setChosen] = useState<string | null | undefined>(openCategory ?? undefined);
  const [from, setFrom] = useState(sources.find((cv) => cv.categoryId === openCategory)?.id ?? sources[0]?.id ?? '');
  const [layoutId, setLayoutId] = useState(layouts[0]?.id ?? (isLetter ? NEW_LAYOUT : ''));
  const [isText, setIsText] = useState(false);
  const [community, setCommunity] = useState<Template | null>(null);
  const source = sources.find((cv) => cv.id === from);
  const categoryId = chosen === undefined ? (source?.categoryId ?? null) : chosen;
  /** The layout chosen, made now if it's a new one. */
  const layoutFor = async () => (layoutId === NEW_LAYOUT ? createCv({ kind: 'layout', purpose, name: 'Cover letter layout', content: PLAIN_LETTER_LAYOUT }) : (layouts.find((layout) => layout.id === layoutId) ?? null));
  /** A letter in the form that was chosen, which can be another than its source's. */
  const newLetter = async (kept: { name: string; folderId: string | null; categoryId: string | null }) => {
    const from = source && { copiedFrom: source.id, copiedVersion: source.version, tags: source.tags };
    const said = source && (await lettersWords(source, documents, isText));
    if (isText) return createCv({ kind: 'cv', purpose, isText, ...kept, ...from, content: said ?? 'Hi team,\n\n\n\nBest,\nRoger Egito\n' });
    const layout = await layoutFor();
    const blank = blankFor(purpose, layout?.content ?? null);
    return createCv({ kind: 'cv', purpose, ...kept, ...from, content: said === undefined ? blank : blank.replace(/Hi team,[^]*$/, '') + said, layoutId: layout?.id ?? null });
  };
  return (
    <FormModal
      title={isLetter ? 'New cover letter' : 'New CV'}
      action="Create"
      onClose={onClose}
      onSave={async () => {
        if (from === COMMUNITY && !community) throw new Error('Choose a template first.');
        const kept = { name: name.trim(), folderId, categoryId };
        onCreated(
          community
            ? await fromCommunity(community, kept)
            : source && source.isText === isText
              ? await copyCv(source, kept)
              : isLetter
                ? await newLetter(kept)
                : await createCv({ kind: 'cv', purpose, ...kept, content: blankFor(purpose, layouts.find((layout) => layout.id === layoutId)?.content ?? null), layoutId: layoutId || null }),
        );
      }}
    >
      <label className="field">
        <span>Name</span>
        <input autoFocus value={name} onChange={(event) => setName(event.target.value)} required maxLength={120} placeholder="Only we see it" />
      </label>
      {isLetter && (
        <label className="field">
          <span>How it's sent</span>
          <select value={isText ? 'text' : 'page'} onChange={(event) => setIsText(event.target.value === 'text')}>
            <option value="page">With a page, as a PDF</option>
            <option value="text">Only text, for a form</option>
          </select>
        </label>
      )}
      <CategoryField categories={categories} value={categoryId} onChange={setChosen} />
      <FolderField label="Folder" none="No folder" folders={folders} value={folderId} onChange={setFolderId} />
      <label className="field">
        <span>Start from</span>
        <select value={from} onChange={(event) => setFrom(event.target.value)}>
          {sources.map((cv) => (
            <option key={cv.id} value={cv.id}>
              {cv.name}
              {cv.isText ? ', only text' : ''}
              {cv.isTemplate ? ' (template)' : cv.folderId ? ` (${pathName(folders, cv.folderId)})` : ''}
            </option>
          ))}
          <option value="">An empty {isLetter ? 'letter' : 'CV'}</option>
          {!isLetter && <option value={COMMUNITY}>A community template…</option>}
        </select>
      </label>
      {from === COMMUNITY && <Templates chosen={community} onChoose={setCommunity} />}
      {/* A copy keeps its source's layout, unless the source is only text. */}
      {!isText && (!source || source.isText) && from !== COMMUNITY && <LayoutField purpose={purpose} layouts={layouts} canAdd={isLetter} value={layoutId} onChange={setLayoutId} />}
    </FormModal>
  );
}
