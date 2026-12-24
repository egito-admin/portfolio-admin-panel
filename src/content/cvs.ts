/**
 * The site's list of CVs (src/config/cvs.json): a general one, and one for each role page.
 * Each is a PDF in public/, named the same way.
 */
import { CVS_PATH } from './paths.ts';
import type { Schema } from './schema.ts';

export type SiteCvs = Record<string, string>;

export function readCvs(text: string | undefined): SiteCvs | null {
  try {
    return text ? (JSON.parse(text) as SiteCvs) : null;
  } catch {
    return null;
  }
}

/** The CVs the site can list, whether or not it has them yet. */
export const cvVersions = (schema: Schema | null, cvs: SiteCvs | null): string[] => schema?.cvVersions ?? Object.keys(cvs ?? { general: '' });

export const cvLabel = (schema: Schema | null, version: string) =>
  version === 'general' ? 'General' : (schema?.roles.find((role) => role.id === version)?.label ?? `${version[0]!.toUpperCase()}${version.slice(1)}`);

/** The PDF's name on the site. A CV that's already there keeps its name, so its address stays the same. */
export const cvFile = (cvs: SiteCvs, version: string, label: string) => cvs[version]?.replace(/^\//, '') ?? (version === 'general' ? 'Roger_Egito_CV.pdf' : `Roger_Egito_CV_${label}.pdf`);

/** What a PDF of the site is called on the panel: "Designer CV". */
export function cvTitle(path: string): string {
  const name = path.split('/').at(-1)!;
  const role = /^Roger_Egito_CV(?:_(.+))?\.pdf$/.exec(name);
  return role ? `${role[1]?.replace(/_/g, ' ') ?? 'General'} CV` : name;
}

/** The PDFs that `after` lists and `before` doesn't, by path. */
export function newlyListed(before: string | undefined, after: string | undefined): string[] {
  const had = new Set(Object.values(readCvs(before) ?? {}));
  return Object.values(readCvs(after) ?? {}).filter((file) => !had.has(file)).map((file) => `public${file}`);
}

interface Site {
  schema: Schema | null;
  textOf: (path: string) => string | undefined;
  saveText: (path: string, text: string) => Promise<unknown>;
}

/** Puts one of the site's CVs at its path with `put`, and lists it if the site didn't have it. */
export async function putCv(site: Site, version: string, put: (path: string) => Promise<unknown>): Promise<void> {
  const cvs = readCvs(site.textOf(CVS_PATH));
  if (!cvs) throw new Error("The site's list of CVs can't be read.");
  const name = cvFile(cvs, version, cvLabel(site.schema, version));
  await put(`public/${name}`);
  if (cvs[version] !== `/${name}`) await site.saveText(CVS_PATH, `${JSON.stringify({ ...cvs, [version]: `/${name}` }, null, 2)}\n`);
}
