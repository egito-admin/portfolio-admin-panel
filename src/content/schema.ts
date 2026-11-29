/**
 * What the site says about its own content, from /editor-schema.json (built by the
 * portfolio from its tags, roles and theme). The panel never keeps its own copy, so a tag
 * added to the site shows up here on the next load.
 */
import { SITE_URL } from '../config.ts';

export interface Schema {
  version: number;
  categories: { id: string; label: string; plural: string }[];
  tags: { id: string; label: string; category: string }[];
  stores: { field: string; label: string }[];
  workSections: { id: string; label: string }[];
  roles: { id: string; label: string }[];
  cvVersions: string[];
  limits: { summary: number };
  site: Record<string, { label: string; help: string }>;
  theme: {
    groups: Record<string, { label: string; help?: string }>;
    colors: Record<string, { group: string; label: string; value: string; help: string }>;
  };
}

export async function loadSchema(): Promise<Schema> {
  let response: Response;
  try {
    response = await fetch(`${SITE_URL}/editor-schema.json`, { cache: 'no-store' });
  } catch {
    throw new Error(`Couldn't reach ${SITE_URL}. Locally, start the portfolio with npm run dev on the draft branch.`);
  }
  if (!response.ok) throw new Error(`${SITE_URL}/editor-schema.json answered ${response.status}.`);
  return (await response.json()) as Schema;
}

/** The roles a game's tags give it, which decide the Work sections it needs. */
export const roleTagIds = (schema: Schema) => new Set(schema.tags.filter((tag) => tag.category === 'role').map((tag) => tag.id));
