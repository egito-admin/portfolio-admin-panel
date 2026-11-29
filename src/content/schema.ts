/**
 * What the site says about its own content, from /editor-schema.json (built by the
 * portfolio from its tags, roles and theme, and read by siteAssets.ts). The panel never
 * keeps its own copy, so a tag added to the site shows up here on the next load.
 */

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

/** The roles a game's tags give it, which decide the Work sections it needs. */
export const roleTagIds = (schema: Schema) => new Set(schema.tags.filter((tag) => tag.category === 'role').map((tag) => tag.id));
