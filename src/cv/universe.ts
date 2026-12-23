/**
 * Typst Universe, the community's packages and templates. They come straight from Typst's
 * own server, which only learns which package was asked for.
 */
const SERVER = 'https://packages.typst.org/preview/';

export interface Template {
  name: string;
  version: string;
  description: string;
  license: string;
  thumbnail: string;
  /** The folder of the package a new document starts from, and its main file. */
  path: string;
  entrypoint: string;
}

interface Listed {
  name: string;
  version: string;
  description?: string;
  license?: string;
  categories?: string[];
  template?: { path: string; entrypoint: string; thumbnail?: string };
}

const newer = (a: string, b: string) => a.localeCompare(b, 'en', { numeric: true }) > 0;

/** The latest version of every CV template on the list, by name. */
export function cvTemplates(list: Listed[]): Template[] {
  const latest = new Map<string, Listed>();
  for (const item of list) {
    if (!item.template || !item.categories?.includes('cv')) continue;
    const known = latest.get(item.name);
    if (!known || newer(item.version, known.version)) latest.set(item.name, item);
  }
  return [...latest.values()]
    .sort((a, b) => a.name.localeCompare(b.name))
    .map(({ name, version, description = '', license = 'No license given', template }) => ({
      name,
      version,
      description,
      license,
      thumbnail: `${SERVER}thumbnails/${name}-${version}-small.webp`,
      path: template!.path,
      entrypoint: template!.entrypoint,
    }));
}

let templates: Promise<Template[]> | null = null;
export function loadTemplates(): Promise<Template[]> {
  templates ??= fetch(`${SERVER}index.json`)
    .then((response) => (response.ok ? response.json() : Promise.reject(new Error(`Typst's server answered ${response.status}`))))
    .then(cvTemplates);
  templates.catch(() => (templates = null));
  return templates;
}

/** The files in a .tar, by path. Folders and links are left out. */
export function untar(bytes: Uint8Array): Map<string, Uint8Array<ArrayBuffer>> {
  const text = (from: number, length: number) => new TextDecoder().decode(bytes.subarray(from, from + length)).replace(/\0.*$/s, '');
  const files = new Map<string, Uint8Array<ArrayBuffer>>();
  let longName = '';
  for (let at = 0; at + 512 <= bytes.length && bytes[at] !== 0; ) {
    const size = parseInt(text(at + 124, 12), 8) || 0;
    const type = text(at + 156, 1) || '0';
    const start = at + 512;
    if (type === 'x') longName = /(?:^|\n)\d+ path=([^\n]*)/.exec(text(start, size))?.[1] ?? '';
    else if (type === 'L') longName = text(start, size);
    else {
      const prefix = text(at + 257, 5) === 'ustar' ? text(at + 345, 155) : '';
      const name = (longName || (prefix ? `${prefix}/` : '') + text(at, 100)).replace(/^\.\//, '');
      longName = '';
      if (type === '0') files.set(name, bytes.slice(start, start + size) as Uint8Array<ArrayBuffer>);
    }
    at = start + Math.ceil(size / 512) * 512;
  }
  return files;
}

/** What a new CV gets from a template: its text, and its files. */
export async function openTemplate({ name, version, path, entrypoint }: Template): Promise<{ content: string; files: { path: string; bytes: Uint8Array<ArrayBuffer> }[] }> {
  const response = await fetch(`${SERVER}${name}-${version}.tar.gz`);
  if (!response.ok || !response.body) throw new Error(`Typst's server answered ${response.status}`);
  const files = untar(new Uint8Array(await new Response(response.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()));
  return startFrom(files, path, entrypoint);
}

export function startFrom(files: Map<string, Uint8Array<ArrayBuffer>>, path: string, entrypoint: string) {
  const folder = `${path.replace(/^\.\/|\/$/g, '')}/`;
  const own = [...files].filter(([file]) => file.startsWith(folder)).map(([file, bytes]) => ({ path: file.slice(folder.length), bytes }));
  const main = own.find((file) => file.path === entrypoint);
  if (!main) throw new Error("This template's main file is missing.");
  return { content: new TextDecoder().decode(main.bytes).replace(/\r\n?/g, '\n'), files: own.filter((file) => file !== main) };
}
