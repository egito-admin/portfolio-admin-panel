/** The site's list of CVs (src/config/cvs.json): a general one, and one for each role page. */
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

interface Site {
  schema: Schema | null;
  textOf: (path: string) => string | undefined;
  upload: (path: string, file: Blob, contentType: string) => Promise<void>;
  saveText: (path: string, text: string) => Promise<unknown>;
}

/** Saves a CV's PDF as a change to the site, and lists it if the site didn't have it. */
export async function putCv(site: Site, version: string, pdf: Blob): Promise<void> {
  const cvs = readCvs(site.textOf(CVS_PATH));
  if (!cvs) throw new Error("The site's list of CVs can't be read.");
  const name = cvFile(cvs, version, cvLabel(site.schema, version));
  await site.upload(`public/${name}`, pdf, 'application/pdf');
  if (cvs[version] !== `/${name}`) await site.saveText(CVS_PATH, `${JSON.stringify({ ...cvs, [version]: `/${name}` }, null, 2)}\n`);
}
