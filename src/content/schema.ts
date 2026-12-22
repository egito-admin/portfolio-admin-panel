/**
 * What the site says about its own content, from /editor-schema.json (built by the
 * portfolio from its tags, roles and theme, and read by siteAssets.ts). The panel never
 * keeps its own copy. Tags saved in the panel are laid over it (withTags in tags.ts).
 */

export interface Schema {
  version: number;
  /** `icons`: its tags show their icons. `dropsWord`: a card leaves the category's own word out of their names. */
  categories: { id: string; label: string; plural: string; icons?: boolean; dropsWord?: boolean }[];
  /** `locked`: why the site's code needs this tag, for the ones that can't be deleted or moved. */
  tags: { id: string; label: string; category: string; locked?: string[] }[];
  /** Names no tag can have, since the site already has a filter with each. */
  reservedTagIds?: string[];
  /** `tag`: the tag a store takes its name from. */
  stores: { field: string; label: string; tag?: string }[];
  workSections: { id: string; label: string }[];
  /** The role pages. `tags`: a game with any of these is on the page. */
  roles: { id: string; label: string; tags?: string[] }[];
  cvVersions: string[];
  limits: { summary: number };
  site: Record<string, { label: string; help: string }>;
  theme: {
    groups: Record<string, { label: string; help?: string }>;
    colors: Record<string, { group: string; label: string; value: string; help: string }>;
  };
  /** The site's own pictures and clips, outside the games' folder. A draft built before the site listed them has none. */
  media?: SiteFile[];
  /** The Font Awesome icons in use, with their drawings. Missing for the same reason. */
  icons?: SiteIcon[];
}

export interface SiteFile {
  path: string;
  size: number;
  /** The source files, tags or parts of the site that use it. */
  usedBy: string[];
}

export interface SiteIcon {
  name: string;
  viewBox: string;
  d: string;
  usedBy: string[];
}
