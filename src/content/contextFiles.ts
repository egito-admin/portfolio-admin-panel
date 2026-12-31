/** The context's files in their folders. A folder is only the start of a file's path, so one exists while a file is in it. */

/** The folder a file or a folder is in, or '' for none. */
export const folderOf = (path: string) => path.slice(0, Math.max(0, path.lastIndexOf('/')));
export const nameOf = (path: string) => path.slice(path.lastIndexOf('/') + 1);
/** A file's name as it's shown. They're all Markdown. */
export const titleOf = (path: string) => nameOf(path).replace(/\.md$/, '');

export const isInside = (path: string, folder: string) => folder === '' || path.startsWith(`${folder}/`);
export const filesIn = (paths: string[], folder: string) => paths.filter((path) => folderOf(path) === folder);

/** The folders right inside one. */
export function foldersIn(paths: string[], folder: string): string[] {
  const start = folder ? folder.length + 1 : 0;
  const names = paths.filter((path) => isInside(path, folder) && path.indexOf('/', start) >= 0).map((path) => path.slice(0, path.indexOf('/', start)));
  return [...new Set(names)].sort((a, b) => a.localeCompare(b));
}

/** The folder everything is in, which the list starts from, so nobody has to open it each time. */
export function topFolder(paths: string[]): string {
  let folder = '';
  for (;;) {
    const [only, ...others] = foldersIn(paths, folder);
    if (only === undefined || others.length || filesIn(paths, folder).length) return folder;
    folder = only;
  }
}

/** The folders from the top one down to this one. */
export function trailTo(folder: string, top: string): string[] {
  const trail = [folder];
  while (trail[0] !== top && trail[0] !== '') trail.unshift(folderOf(trail[0]!));
  return trail;
}

/** What a path can have, as the database takes it (context_path_ok). */
const PATH = /^[A-Za-z0-9_][A-Za-z0-9_.-]*(\/[A-Za-z0-9_][A-Za-z0-9_.-]*)*\.md$/;

/** The path of a new file from what someone typed as its name, which can have folders of its own. Null when it can't be one. */
export function newPath(folder: string, name: string): string | null {
  const typed = name.trim().replace(/\s+/g, '-').replace(/^\/+/, '');
  const path = `${folder ? `${folder}/` : ''}${typed.endsWith('.md') ? typed : `${typed}.md`}`;
  return typed && PATH.test(path) && path.length <= 200 ? path : null;
}
