/** The forms of the CV library: a CV's details, a new one, a folder, and the words the checks look for. */
import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { changeCv, copyCv, createCv, putFile, saveFolder, saveRules, type Category, type CvDocument, type Folder } from '../cv/api.ts';
import type { Rules } from '../cv/checks.ts';
import { byWhom, pathName, pathOf, readTags } from '../cv/library.ts';
import { BLANK } from '../cv/source.ts';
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

const activeLayouts = (documents: CvDocument[], now?: string | null) => documents.filter((cv) => cv.kind === 'layout' && (cv.status === 'active' || cv.id === now));

function LayoutField({ layouts, value, onChange }: { layouts: CvDocument[]; value: string; onChange: (id: string) => void }) {
  return (
    <label className="field">
      <span>Layout, the look it shares with other CVs</span>
      <select value={value} onChange={(event) => onChange(event.target.value)}>
        {layouts.map((layout) => (
          <option key={layout.id} value={layout.id}>
            {layout.name}
          </option>
        ))}
        <option value="">None, the CV has its own look</option>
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
  const [layoutId, setLayoutId] = useState(cv.layoutId);
  const original = documents.find((other) => other.id === cv.copiedFrom);
  const isCv = cv.kind === 'cv';
  const has = (part: DetailsPart) => (only ? only === part : part === 'folder' || part === 'category' ? isCv : part === 'layout' ? isCv && !cv.frozenAt : true);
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
      {has('layout') && <LayoutField layouts={activeLayouts(documents, cv.layoutId)} value={layoutId ?? ''} onChange={setLayoutId} />}
      {!only && isCv && (
        <label className="check-field">
          <input type="checkbox" checked={template} onChange={(event) => setTemplate(event.target.checked)} />
          Offer it as a template for new CVs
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
  const cv = await createCv({ kind: 'cv', ...kept, content });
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

export function NewCv({ documents, folders, categories, openFolder, openCategory, onCreated, onClose }: { documents: CvDocument[]; folders: Folder[]; categories: Category[]; openFolder: string | null; openCategory: string | null; onCreated: (cv: CvDocument) => void; onClose: () => void }) {
  const layouts = activeLayouts(documents);
  // Templates first.
  const sources = documents.filter((cv) => cv.kind === 'cv' && cv.status === 'active').sort((a, b) => Number(b.isTemplate) - Number(a.isTemplate));
  const [name, setName] = useState('');
  const [folderId, setFolderId] = useState(openFolder);
  // Until one is chosen, it's the category that's open, or else the one of the CV it starts from.
  const [chosen, setChosen] = useState<string | null | undefined>(openCategory ?? undefined);
  const [from, setFrom] = useState(sources.find((cv) => cv.categoryId === openCategory)?.id ?? sources[0]?.id ?? '');
  const [layoutId, setLayoutId] = useState(layouts[0]?.id ?? '');
  const [community, setCommunity] = useState<Template | null>(null);
  const source = sources.find((cv) => cv.id === from);
  const categoryId = chosen === undefined ? (source?.categoryId ?? null) : chosen;
  return (
    <FormModal
      title="New CV"
      action="Create"
      onClose={onClose}
      onSave={async () => {
        if (from === COMMUNITY && !community) throw new Error('Choose a template first.');
        const kept = { name: name.trim(), folderId, categoryId };
        onCreated(
          community
            ? await fromCommunity(community, kept)
            : source
              ? await copyCv(source, kept)
              : await createCv({ kind: 'cv', ...kept, content: layoutId ? BLANK : '', layoutId: layoutId || null }),
        );
      }}
    >
      <label className="field">
        <span>Name</span>
        <input autoFocus value={name} onChange={(event) => setName(event.target.value)} required maxLength={120} placeholder="Only we see it" />
      </label>
      <CategoryField categories={categories} value={categoryId} onChange={setChosen} />
      <FolderField label="Folder" none="No folder" folders={folders} value={folderId} onChange={setFolderId} />
      <label className="field">
        <span>Start from</span>
        <select value={from} onChange={(event) => setFrom(event.target.value)}>
          {sources.map((cv) => (
            <option key={cv.id} value={cv.id}>
              {cv.name}
              {cv.isTemplate ? ' (template)' : cv.folderId ? ` (${pathName(folders, cv.folderId)})` : ''}
            </option>
          ))}
          <option value="">An empty CV</option>
          <option value={COMMUNITY}>A community template…</option>
        </select>
      </label>
      {from === COMMUNITY && <Templates chosen={community} onChoose={setCommunity} />}
      {!source && from !== COMMUNITY && <LayoutField layouts={layouts} value={layoutId} onChange={setLayoutId} />}
    </FormModal>
  );
}

const lines = (text: string) => [...new Set(text.split('\n').map((line) => line.trim()).filter(Boolean))];

export function WordsToAvoid({ rules, onSaved, onClose }: { rules: Rules; onSaved: () => void; onClose: () => void }) {
  const [never, setNever] = useState(rules.never.join('\n'));
  const [studio, setStudio] = useState(rules.studio.join('\n'));
  return (
    <FormModal
      title="Words to avoid"
      action="Save"
      onClose={onClose}
      onSave={async () => {
        await saveRules({ never: lines(never), studio: lines(studio) });
        onSaved();
      }}
    >
      <p>These lists catch a mistake before it reaches an employer. The panel looks for their words in every CV and shows what it finds in the CV's Checks tab.</p>
      <p className="hint">One word or phrase per line. Only the Owner and Admins can see these lists.</p>
      <label className="field">
        <span>Never on any CV</span>
        <small>For names that have to stay private, like a confidential client. A CV with one of these can't be put on the site or marked as sent until it's taken out.</small>
        <textarea rows={6} value={never} onChange={(event) => setNever(event.target.value)} />
      </label>
      <label className="field">
        <span>Not in what a CV says about Ludomancer</span>
        <small>For words the studio's rules leave out. They're only looked for in the entries that mention Ludomancer, and they give a warning that you can go past.</small>
        <textarea rows={6} value={studio} onChange={(event) => setStudio(event.target.value)} />
      </label>
    </FormModal>
  );
}
