/**
 * What takes up space, and where: the files in the site's repo on GitHub, and everything
 * kept in Supabase, sorted into what they're for. The Media page's Storage tab shows it.
 */
import type { Member, Stored } from '../api.ts';
import { rawUrl } from './history.ts';
import { folderOf, inGames, SHARED } from './paths.ts';

export interface StoredFile {
  name: string;
  /** What it belongs to, when its name doesn't say. */
  of?: string;
  size: number;
  /** Where it opens, or the page of the panel it's on. */
  href?: string;
}

export interface StoredGroup {
  label: string;
  /** Biggest first. */
  files: StoredFile[];
  size: number;
}

/** The site's own folders, in the order the Media page shows them. */
export const SITE_FOLDERS = [
  { folder: 'src/assets', title: 'Header, link preview and cursors' },
  { folder: 'src/assets/tags', title: 'Tag logos' },
  { folder: 'src/assets/hero', title: 'Hero clips' },
  { folder: 'public', title: 'Browser icons' },
];
export const siteFolder = (path: string) => path.slice(0, path.lastIndexOf('/'));
const nameOf = (path: string) => path.slice(path.lastIndexOf('/') + 1);

export const total = (items: { size: number }[]) => items.reduce((sum, item) => sum + item.size, 0);

/** The files under their labels, biggest first on both levels. */
function grouped(files: (StoredFile & { label: string })[]): StoredGroup[] {
  const byLabel = Map.groupBy(files, (file) => file.label);
  return [...byLabel]
    .map(([label, inside]) => ({ label, size: total(inside), files: inside.map(({ label: _, ...file }) => file).sort((a, b) => b.size - a.size) }))
    .sort((a, b) => b.size - a.size);
}

/** The media committed to the site's repo. `media` can name a file twice, and the first one counts. */
export function onGitHub(sha: string, media: { path: string; size?: number }[], titleOf: (folder: string) => string): StoredGroup[] {
  const once = new Map<string, number>();
  for (const { path, size } of media) if (!once.has(path)) once.set(path, size ?? 0);
  return grouped(
    [...once].map(([path, size]) => {
      const folder = folderOf(path);
      const file = { name: folder ? inGames(path) : nameOf(path), size, href: rawUrl(sha, path) };
      if (folder === SHARED) return { ...file, label: 'Shared pictures and clips' };
      if (folder) return { ...file, label: 'Game posts', of: titleOf(folder) };
      if (path.endsWith('.pdf')) return { ...file, label: 'CVs on the site' };
      return { ...file, label: SITE_FOLDERS.find((item) => item.folder === siteFolder(path))?.title ?? 'Other site files' };
    }),
  );
}

/** Wander shares the Supabase project, and so its space. */
const WANDER = ['alpha', 'patreon'];

/** Everything in Supabase. `cvFiles` gives the CVs' own files their names back, and `waiting` are the uploads a saved change uses. */
export function inSupabase(stored: Stored, people: Member[], cvFiles: { object: string; path: string }[], waiting: ReadonlySet<string>): StoredGroup[] {
  const paths = new Map(cvFiles.map((file) => [file.object, file.path]));
  const cvs = new Map(stored.cvs.map((cv) => [cv.id, cv.name]));
  const files = stored.files.map(({ bucket, name, size }) => {
    if (bucket === 'portfolio-media') return { name: folderOf(name) ? inGames(name) : nameOf(name), size, label: 'Uploads waiting to be committed', ...(waiting.has(name) ? { href: '#/changes' } : { of: 'Left behind, no change uses it' }) };
    if (bucket === 'cv-files') {
      const [id, folder] = name.split('/');
      const file = { size, of: cvs.get(id!) ?? 'A deleted CV', href: cvs.has(id!) ? `#/cvs/${id}` : undefined };
      if (folder === 'files') return { ...file, name: paths.get(name) ?? nameOf(name), label: 'Files the CVs use' };
      if (folder === 'packages') return { ...file, name: nameOf(name), label: 'Typst packages kept with sent CVs' };
      return { ...file, name: folder === 'sent.pdf' ? 'The PDF that was sent' : `The site's PDF, ${folder}`, label: 'PDFs kept of the CVs' };
    }
    return { name, size, of: bucket, label: WANDER.includes(bucket) ? "Wander's content" : 'Other files' };
  });
  return grouped([
    ...files,
    ...stored.cvs.map((cv) => ({ name: cv.name, size: cv.size, href: `#/cvs/${cv.id}`, label: "The CVs' text, history and comments" })),
    ...people.flatMap((person) => (person.icon ? [{ name: person.displayName || person.email || 'Someone', size: person.icon.length, label: "People's icons" }] : [])),
  ]);
}
