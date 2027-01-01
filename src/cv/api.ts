/**
 * The library of CVs and cover letters in the database (egito-backend's cvs migration). Only the Owner and
 * Admins can read or change any of it. The text of a CV goes through cv_push, which puts
 * the edits of everyone typing in it in order (live.ts).
 */
import { ApiError } from '../api.ts';
import type { NoteColor } from '../content/colors.ts';
import { noteOf, notesIn, type Note } from '../notes.ts';
import { supabase } from '../supabase.ts';
import type { Company, Rules } from './checks.ts';
import { filesAt, LARGEST, packagePath, together, type CvFile, type Source } from './files.ts';
import { jobLinkOf } from './jobLinks.ts';
import { LiveText, type Missed, type Transport } from './live.ts';
import type { WordsChange } from './words.ts';

export type Status = 'active' | 'archived' | 'trashed';

/** Where CVs are kept. One without a parent is at the top. */
export interface Folder {
  id: string;
  name: string;
  parentId: string | null;
}

/** The kind of job a CV is for. */
export interface Category {
  id: string;
  name: string;
  /** A Font Awesome icon's name. */
  icon: string;
  /** The site's role page its CVs link to, like developer, or null for the homepage. */
  siteRole: string | null;
}

/** A `dm` is a direct message, for LinkedIn or Reddit. */
export type Purpose = 'cv' | 'letter' | 'email' | 'dm';

export interface CvDocument {
  id: string;
  kind: 'cv' | 'layout';
  /** What it's for, a layout too. A letter only takes a layout made for letters. */
  purpose: Purpose;
  /** Only words: an email, a direct message, or a letter for a form. No Typst code, layout or page. */
  isText: boolean;
  name: string;
  /** Null for one in no folder, like every layout. */
  folderId: string | null;
  /** Null for one in no category, like every layout. */
  categoryId: string | null;
  /** The site's role page its links open, from its category. Null for the homepage. One that was sent keeps the role it had. */
  role: string | null;
  /** The job it was made for. Null for any other. */
  job: string | null;
  tags: string[];
  isTemplate: boolean;
  content: string;
  /** Of a direct message: what was said with that person before it, pasted as one text. */
  conversation: string;
  version: number;
  /** The version that was published last, on the Changes page. */
  approvedVersion: number;
  layoutId: string | null;
  copiedFrom: string | null;
  copiedVersion: number | null;
  status: Status;
  /** The PDF of the site it is, and the versions of its text and its layout that the site has. */
  sitePath: string | null;
  siteVersion: number | null;
  siteLayoutId: string | null;
  siteLayoutVersion: number | null;
  /** When it was sent to an employer. From then on it never changes. */
  frozenAt: string | null;
  /** The layout it was sent with (empty for a CV that uses none), and that layout's version. */
  frozenLayout: string | null;
  frozenLayoutVersion: number | null;
  sentTo: string | null;
  createdBy: string | null;
  createdAt: string;
  updatedBy: string | null;
  updatedAt: string;
}

export interface CvVersion {
  id: string;
  number: number;
  content: string;
  /** Everyone who edited in that session. */
  authors: string[];
  /** Claude edited in it, for them. */
  throughClaude: boolean;
  /** The layout it was drawn with, and that layout's version then. */
  layoutId: string | null;
  layoutVersion: number | null;
  savedAt: string;
  label: string;
  approvedOn: string | null;
}

const FILES = 'cv-files';
const COLUMNS =
  'id, kind, purpose, is_text, name, folder_id, category_id, tags, is_template, content, conversation, version, approved_version, layout_id, copied_from, copied_version, status, site_path, site_version, site_layout_id, site_layout_version, frozen_at, frozen_layout, frozen_layout_version, frozen_role, sent_to, created_by, created_at, updated_by, updated_at';

const fail = (what: string, error: { message: string } | null) => {
  if (error) throw new ApiError(`${what}: ${error.message}`);
};

/** What a document is with, by its own ID. */
interface Around {
  categories: Category[];
  jobs: Map<string, string>;
}
const loadAround = async (): Promise<Around> => {
  const [categories, { data, error }] = await Promise.all([loadCategories(), supabase.from('job_documents').select('document_id, job_id')]);
  fail('Reading the jobs of the CVs', error);
  return { categories, jobs: new Map((data ?? []).map((row) => [row.document_id, row.job_id])) };
};

const asDocument = (row: Record<string, unknown>, { categories, jobs }: Around) =>
  ({
    id: row.id,
    kind: row.kind,
    purpose: row.purpose,
    isText: row.is_text,
    name: row.name,
    folderId: row.folder_id,
    categoryId: row.category_id,
    role: row.frozen_at ? row.frozen_role : (categories.find((category) => category.id === row.category_id)?.siteRole ?? null),
    job: jobs.get(row.id as string) ?? null,
    tags: row.tags,
    isTemplate: row.is_template,
    content: row.content,
    conversation: row.conversation ?? '',
    version: row.version,
    approvedVersion: row.approved_version,
    layoutId: row.layout_id,
    copiedFrom: row.copied_from,
    copiedVersion: row.copied_version,
    status: row.status,
    sitePath: row.site_path,
    siteVersion: row.site_version,
    siteLayoutId: row.site_layout_id,
    siteLayoutVersion: row.site_layout_version,
    frozenAt: row.frozen_at,
    frozenLayout: row.frozen_layout,
    frozenLayoutVersion: row.frozen_layout_version,
    sentTo: row.sent_to,
    createdBy: row.created_by,
    createdAt: row.created_at,
    updatedBy: row.updated_by,
    updatedAt: row.updated_at,
  }) as CvDocument;

/** Every CV and layout, the last edited first. */
export async function loadCvs(): Promise<CvDocument[]> {
  const [{ data, error }, around] = await Promise.all([supabase.from('cv_documents').select(COLUMNS).order('updated_at', { ascending: false }), loadAround()]);
  fail('Reading the CVs', error);
  return (data ?? []).map((row) => asDocument(row, around));
}

/** One CV or layout as the database has it now, or null when it's gone. */
export async function loadCv(id: string): Promise<CvDocument | null> {
  const [{ data, error }, around] = await Promise.all([supabase.from('cv_documents').select(COLUMNS).eq('id', id).maybeSingle(), loadAround()]);
  fail('Reading the CV', error);
  return data ? asDocument(data, around) : null;
}

export interface NewCv {
  kind: 'cv' | 'layout';
  purpose: Purpose;
  isText?: boolean;
  name: string;
  content: string;
  folderId?: string | null;
  categoryId?: string | null;
  tags?: string[];
  layoutId?: string | null;
  copiedFrom?: string | null;
  copiedVersion?: number | null;
  conversation?: string;
}

export async function createCv(cv: NewCv): Promise<CvDocument> {
  const { data, error } = await supabase
    .from('cv_documents')
    .insert({ kind: cv.kind, purpose: cv.purpose, is_text: cv.isText ?? false, name: cv.name, content: cv.content, ...(cv.conversation && { conversation: cv.conversation }), folder_id: cv.folderId ?? null, category_id: cv.categoryId ?? null, tags: cv.tags ?? [], layout_id: cv.layoutId ?? null, copied_from: cv.copiedFrom ?? null, copied_version: cv.copiedVersion ?? null })
    .select(COLUMNS)
    .single();
  fail(`Adding ${cv.name}`, error);
  return asDocument(data!, await loadAround());
}

export type Details = Partial<Pick<CvDocument, 'name' | 'folderId' | 'categoryId' | 'tags' | 'isTemplate' | 'purpose' | 'layoutId' | 'status'>>;

/** Changes anything about a CV except its text. */
export async function changeCv(id: string, details: Details): Promise<void> {
  const names = { name: 'name', folderId: 'folder_id', categoryId: 'category_id', tags: 'tags', isTemplate: 'is_template', purpose: 'purpose', layoutId: 'layout_id', status: 'status' } as const;
  const row = Object.fromEntries(Object.entries(details).map(([key, value]) => [names[key as keyof Details], value]));
  const { error } = await supabase.from('cv_documents').update(row).eq('id', id);
  fail('Changing the CV', error);
}

/** Turns a letter that's only words into an email, with lines on top for who it's to and its subject. */
export async function letterToEmail(id: string): Promise<void> {
  const { error } = await supabase.rpc('cv_to_email', { doc: id });
  fail('Turning it into an email', error);
}

/** Writes down what was said with someone. `was` is what it said when they started, so nobody saves over someone else's words. */
export async function saveConversation(id: string, words: string, was: string): Promise<void> {
  const { error } = await supabase.rpc('cv_set_conversation', { doc: id, words, was });
  if (error) throw new ApiError(error.message);
}

/** Copies a CV or a layout as it is now, with its files. */
export async function copyCv({ id }: CvDocument, change: Partial<NewCv>): Promise<CvDocument> {
  const from = await loadCv(id);
  if (!from) throw new ApiError("It doesn't exist anymore, so there's nothing to copy.");
  const made = await createCv({ kind: from.kind, purpose: from.purpose, isText: from.isText, name: from.name, content: from.content, folderId: from.folderId, categoryId: from.categoryId, tags: from.tags, layoutId: from.layoutId, copiedFrom: from.id, copiedVersion: from.version, ...change });
  for (const file of filesAt(await loadFiles(from.id))) {
    const object = newObject(made.id);
    fail(`Copying ${file.path}`, (await supabase.storage.from(FILES).copy(file.object, object)).error);
    await setFile(made.id, file.path, object, file.size);
  }
  return made;
}

/** Deletes a CV for good, with its history, comments, files and stored PDFs. It has to be in the trash. */
export async function deleteCv(id: string): Promise<void> {
  const files = supabase.storage.from(FILES);
  const names = (await Promise.all([id, `${id}/files`, `${id}/packages`].map(namesIn))).flat();
  // The files first: the rule that lets them go looks at the CV they belong to.
  if (names.length) fail('Deleting its files', (await files.remove(names)).error);
  const { error } = await supabase.from('cv_documents').delete().eq('id', id);
  if (error && /foreign key/i.test(error.message)) throw new ApiError('A CV still uses this layout, the trash included.');
  fail('Deleting the CV', error);
}

export async function loadFolders(): Promise<Folder[]> {
  const { data, error } = await supabase.from('cv_folders').select('id, name, parent_id').order('name');
  fail('Reading the folders', error);
  return (data ?? []).map((row) => ({ id: row.id, name: row.name, parentId: row.parent_id }));
}

const failFolder = (what: string, error: { message: string } | null) => {
  if (error?.message.includes('cv_folders_name')) throw new ApiError('Two folders in the same place would have the same name. Rename one of them first.');
  fail(what, error);
};

/** Adds a folder, or renames and moves the one with this id. */
export async function saveFolder({ id, name, parentId }: Omit<Folder, 'id'> & { id?: string }): Promise<void> {
  const folders = supabase.from('cv_folders');
  const row = { name, parent_id: parentId };
  failFolder('Saving the folder', (await (id ? folders.update(row).eq('id', id) : folders.insert(row))).error);
}

/** Deletes a folder alone: the database moves what's in it to the folder it was in. */
export async function deleteFolder(id: string): Promise<void> {
  failFolder('Deleting the folder', (await supabase.from('cv_folders').delete().eq('id', id)).error);
}

export async function loadCategories(): Promise<Category[]> {
  const { data, error } = await supabase.from('cv_categories').select('id, name, icon, site_role').order('name');
  fail('Reading the categories', error);
  return (data ?? []).map(({ site_role, ...category }) => ({ ...category, siteRole: site_role }));
}

/** Adds a category, or changes the one with this id. */
export async function saveCategory({ id, name, icon, siteRole }: Omit<Category, 'id'> & { id?: string }): Promise<void> {
  const row = { name, icon, site_role: siteRole };
  const categories = supabase.from('cv_categories');
  const { error } = await (id ? categories.update(row).eq('id', id) : categories.insert(row));
  if (error?.message.includes('cv_categories_name')) throw new ApiError(`There's already a category called ${row.name}.`);
  fail('Saving the category', error);
}

/** Deletes a category alone: its CVs stay, in none. */
export async function deleteCategory(id: string): Promise<void> {
  fail('Deleting the category', (await supabase.from('cv_categories').delete().eq('id', id)).error);
}

/** Sends edits made on version `base`, with the text they lead to. */
export async function pushCv(id: string, ...[base, updates, body, client, fresh]: Parameters<Transport['push']>): ReturnType<Transport['push']> {
  const { data, error } = await supabase.rpc('cv_push', { doc: id, base, updates, body, client, fresh });
  fail('Saving', error);
  return data;
}

/** What someone at version `base` hasn't seen. */
export async function pullCv(id: string, base: number): Promise<Missed> {
  const { data, error } = await supabase.rpc('cv_pull', { doc: id, base });
  fail('Checking for edits', error);
  if (!data) throw new ApiError("This CV doesn't exist anymore.");
  return data;
}

// ── files ────────────────────────────────────────────────────────────────────────────

/** The files one document has or ever had, or everyone's. */
export async function loadFiles(id?: string): Promise<CvFile[]> {
  const all = supabase.from('cv_files').select('id, document_id, path, object, size, added_in, added_by, added_at, removed_in').order('path');
  const { data, error } = await (id ? all.eq('document_id', id) : all);
  fail('Reading the files', error);
  return (data ?? []).map((row) => ({ id: row.id, documentId: row.document_id, path: row.path, object: row.object, size: row.size, addedIn: row.added_in, addedBy: row.added_by, addedAt: row.added_at, removedIn: row.removed_in }));
}

const newObject = (id: string) => `${id}/files/${crypto.randomUUID()}`;

/** Gives a document a file that's in storage already. */
export async function setFile(id: string, path: string, object: string, size: number, replaces?: string): Promise<void> {
  const { error } = await supabase.rpc('cv_put_file', { doc: id, path, object, size, replaces: replaces ?? null });
  fail(`Adding ${path}`, error);
}

/** Adds a file, in the place of `replaces` when it's a new version of one. */
export async function putFile(id: string, path: string, content: Blob, replaces?: string): Promise<void> {
  if (content.size > LARGEST) throw new ApiError(`${path} is over 5 MB, the most a file here can have.`);
  const object = newObject(id);
  const { error } = await supabase.storage.from(FILES).upload(object, content, { contentType: content.type || 'application/octet-stream' });
  fail(`Uploading ${path}`, error);
  await setFile(id, path, object, content.size, replaces);
}

export const renameFile = (file: CvFile, path: string) => setFile(file.documentId, path, file.object, file.size, file.id);

export async function removeFile(file: CvFile): Promise<void> {
  const { error } = await supabase.rpc('cv_remove_file', { file: file.id });
  fail(`Removing ${file.path}`, error);
}

/** What's in a stored file. */
export async function readObject(object: string): Promise<Uint8Array<ArrayBuffer>> {
  const { data, error } = await supabase.storage.from(FILES).download(object);
  fail('Reading a file of the CV', error);
  return new Uint8Array(await data!.arrayBuffer());
}

/** The stored files right inside a folder. */
async function namesIn(folder: string): Promise<string[]> {
  const { data } = await supabase.storage.from(FILES).list(folder, { limit: 1000 });
  // A folder inside comes without an id.
  return (data ?? []).filter((file) => file.id).map((file) => `${folder}/${file.name}`);
}

/** What a sent CV was built from: its text, and the layout, files and packages as they were then. */
export async function sentSource(cv: CvDocument): Promise<Source> {
  const [own, layouts, packages] = await Promise.all([loadFiles(cv.id), cv.layoutId ? loadFiles(cv.layoutId) : [], namesIn(`${cv.id}/packages`)]);
  const kept = packages.map((object) => ({ path: packagePath(object.split('/').at(-1)!.replace(/\.tar\.gz$/, '')), object }));
  return { content: cv.content, layout: cv.frozenLayout || null, role: cv.role, job: jobLinkOf(cv), files: [...together(filesAt(own), filesAt(layouts, cv.frozenLayoutVersion ?? 0)), ...kept] };
}

// ── history and comments ────────────────────────────────────────────────────────────────

export async function loadVersions(id: string): Promise<CvVersion[]> {
  const { data, error } = await supabase.from('cv_versions').select('id, number, content, authors, through_claude, layout_id, layout_version, saved_at, label, approved_on').eq('document_id', id).order('saved_at', { ascending: false });
  fail('Reading the history', error);
  return (data ?? []).map((row) => ({ id: row.id, number: row.number, content: row.content, authors: row.authors, throughClaude: row.through_claude, layoutId: row.layout_id, layoutVersion: row.layout_version, savedAt: row.saved_at, label: row.label, approvedOn: row.approved_on }));
}

export async function labelVersion(id: string, change: { label?: string; approvedOn?: string | null }): Promise<void> {
  const { error } = await supabase
    .from('cv_versions')
    .update({ ...(change.label !== undefined && { label: change.label }), ...(change.approvedOn !== undefined && { approved_on: change.approvedOn }) })
    .eq('id', id);
  fail('Naming the version', error);
}

/** Keeps these versions in the history as they are, since a file with that text is somewhere on a computer. */
export async function pinVersions(cvs: { id: string; version: number }[]): Promise<void> {
  for (let from = 0; from < cvs.length; from += 40) {
    const some = cvs.slice(from, from + 40).map((cv) => `and(document_id.eq.${cv.id},number.eq.${cv.version})`);
    const { error } = await supabase.from('cv_versions').update({ pinned: true }).or(some.join(','));
    fail('Keeping the version that was downloaded', error);
  }
}

/** Every comment, with the version of the text their places are for. */
export async function loadNotes(id: string): Promise<{ version: number; notes: Note[] }> {
  const { data, error } = await supabase.rpc('cv_read_notes', { doc: id });
  fail('Reading the comments', error);
  return { version: data?.version ?? 0, notes: ((data?.notes ?? []) as Record<string, unknown>[]).map(noteOf) };
}

/** How many open comments each CV that has any has, by its id. */
export async function loadNoteCounts(): Promise<Record<string, number>> {
  const { data, error } = await supabase.rpc('cv_note_counts');
  fail('Counting the comments', error);
  return data ?? {};
}

/** Words of version `version` of the text that a comment is about. */
export interface Place {
  version: number;
  from: number;
  to: number;
  quote: string;
}

export async function addNote(id: string, body: string, about: { replyTo?: string; place?: Place; color?: NoteColor | null } = {}): Promise<void> {
  const { replyTo = null, place, color = null } = about;
  const { error } = await supabase.rpc('cv_add_note', { doc: id, body, reply_to: replyTo, color, ...(place && { base: place.version, from_pos: place.from, to_pos: place.to, quote: place.quote }) });
  fail('Adding the comment', error);
}

export const cvNotes = notesIn('cv_notes');

/**
 * What an old version was drawn from. The history keeps a layout's text once per editing
 * session, so the layout is the one its session at the time ended with. It doesn't keep the
 * role, so the links are the ones it would have now.
 */
export async function pastSource({ id, role, ...cv }: Pick<CvDocument, 'id' | 'role' | 'job' | 'purpose'>, version: Pick<CvVersion, 'content' | 'number' | 'layoutId' | 'layoutVersion'>): Promise<Source> {
  const { layoutId } = version;
  const then = version.layoutVersion ?? 0;
  const [own, layouts, sessions] = await Promise.all([loadFiles(id), layoutId ? loadFiles(layoutId) : [], layoutId ? loadVersions(layoutId) : []]);
  const layout = sessions.filter((session) => session.number >= then).sort((a, b) => a.number - b.number)[0];
  return { content: version.content, layout: layout?.content ?? null, role, job: jobLinkOf(cv), files: together(filesAt(own, version.number), filesAt(layouts, then)) };
}

/** What a CV is drawn from now. One that was sent is drawn as it was then. */
export async function presentSource(cv: CvDocument, layout: CvDocument | undefined): Promise<Source> {
  if (cv.frozenAt) return sentSource(cv);
  const [own, theirs] = await Promise.all([loadFiles(cv.id), layout ? loadFiles(layout.id) : []]);
  return { content: cv.content, layout: layout?.content ?? null, role: cv.role, job: jobLinkOf(cv), files: together(filesAt(own), filesAt(theirs)) };
}

/** The text of a CV that isn't open in this window, to change it as one edit among everyone's. */
export async function openText(cv: CvDocument): Promise<LiveText> {
  const text = new LiveText({ content: cv.content, version: cv.version, transport: { push: (...edit) => pushCv(cv.id, ...edit), pull: (from) => pullCv(cv.id, from) } });
  await text.pull();
  return text;
}

// ── the checks' words ────────────────────────────────────────────────────────────────

const COMPANY = 'id, name, aliases, words, approves';
const failCompany = (what: string, error: { message: string } | null) => {
  if (error?.message.includes('portfolio_companies_name')) throw new ApiError("There's already a company with that name");
  fail(what, error);
};

export async function loadRules(): Promise<Rules> {
  const [names, companies] = await Promise.all([
    supabase.from('cv_rules').select('words').eq('kind', 'never').single(),
    supabase.from('portfolio_companies').select(COMPANY).order('created_at'),
  ]);
  fail('Reading the private names', names.error);
  fail("Reading the companies' words", companies.error);
  return { never: names.data!.words as string[], companies: companies.data as Company[] };
}

/** Changes the private names as they are now, which may have some someone else just added. */
export async function changeNames(change: WordsChange): Promise<void> {
  const { data, error } = await supabase.from('cv_rules').select('words').eq('kind', 'never').single();
  fail('Reading the private names', error);
  fail('Saving the private names', (await supabase.from('cv_rules').update({ words: change(data!.words as string[]) }).eq('kind', 'never')).error);
}

export async function addCompany(name: string, aliases: string[]): Promise<Company> {
  const { data, error } = await supabase.from('portfolio_companies').insert({ name, aliases }).select(COMPANY).single();
  failCompany('Adding the company', error);
  return data as Company;
}

/** Changes a company as it is now, like changeNames. */
export async function changeCompany(id: string, change: CompanyChange): Promise<void> {
  const { data, error } = await supabase.from('portfolio_companies').select(COMPANY).eq('id', id).maybeSingle();
  fail('Reading the company', error);
  if (!data) throw new ApiError('Someone else removed this company');
  failCompany('Saving the company', (await supabase.from('portfolio_companies').update(change(data as Company)).eq('id', id)).error);
}
export type CompanyChange = (company: Company) => Partial<Omit<Company, 'id'>>;

export async function removeCompany(id: string): Promise<void> {
  fail('Removing the company', (await supabase.from('portfolio_companies').delete().eq('id', id)).error);
}

/** What a CV's PDF was made from. */
export interface PdfOf {
  id: string;
  version: number;
  layoutVersion: number | null;
}

/** Asks for the PDF just uploaded at `path` to replace the site's one there, which puts it in review. */
export async function putOnSite(path: string, { id, version, layoutVersion }: PdfOf, baseSha: string | null): Promise<void> {
  const { error } = await supabase.rpc('cv_put_on_site', { doc: id, path, version, layout_version: layoutVersion, base: baseSha });
  fail('Putting it on the site', error);
}

// ── PDFs that went somewhere ─────────────────────────────────────────────────────────

/** Locks a CV as sent: from here on its text and its layout stay as they are now. */
export async function freezeCv(id: string, version: number, recipient: string): Promise<void> {
  const { error } = await supabase.rpc('cv_freeze', { doc: id, expected: version, recipient });
  fail('Locking it as sent', error);
}

/** Keeps a PDF beside its CV. One already kept under this name stays as it is. */
export async function keepPdf(id: string, name: string, pdf: Blob): Promise<void> {
  const { error } = await supabase.storage.from(FILES).upload(`${id}/${name}.pdf`, pdf, { contentType: 'application/pdf' });
  if (error && !/exists|duplicate/i.test(error.message)) fail('Keeping the PDF', error);
}

/** Keeps a package beside the CV it will be sent with, in case it ever leaves Typst's server. */
export async function keepPackage(id: string, name: string, bytes: Uint8Array<ArrayBuffer>): Promise<void> {
  const { error } = await supabase.storage.from(FILES).upload(`${id}/packages/${name}.tar.gz`, new Blob([bytes], { type: 'application/gzip' }));
  if (error && !/exists|duplicate/i.test(error.message)) fail(`Keeping the package ${name}`, error);
}

/** A kept PDF, or null when there's none. */
export async function keptPdf(id: string, name: string): Promise<Blob | null> {
  const { data } = await supabase.storage.from(FILES).download(`${id}/${name}.pdf`);
  return data;
}
