/**
 * The site as the panel edits it: the files on the working branch (draft, once it
 * exists), with everyone's saved changes laid over them. Every screen reads files through
 * here, so a change saved on one shows on the others, and a file saved back to exactly
 * what the branch has stops counting as a change.
 */
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  discardChange,
  loadChanges,
  loadContent,
  saveChange,
  sendBack,
  setApproved,
  setReady,
  saveUpload,
  uploadUrl,
  type Change,
  type Content,
} from './api.ts';
import { LOCAL_SITE_URL, REPO } from './config.ts';
import { GAMES_DIR, GAME_PAGE, HERO_PATH, ORDER_PATH, TAGS_PATH, folderOf, gameOf, pagePath } from './content/paths.ts';
import { useAuth } from './auth.tsx';
import { checkBody, type Problem } from './content/body.ts';
import { gameOfCard, heroWithoutChanges, orderWithoutMoves, putBack } from './content/discard.ts';
import type { Group } from './content/groups.ts';
import type { Schema } from './content/schema.ts';
import { loadSiteAssets } from './content/siteAssets.ts';
import { readTags, withTags, writeTags, type Tags } from './content/tags.ts';

/**
 * One version of the site's files to draw from: what's saved (the workspace itself), what
 * the draft branch has (`branch`), or later a past commit. The comparison screen draws a
 * page from two of these.
 */
export interface Source {
  textOf: (path: string) => string | undefined;
  urlOf: (path: string) => Promise<string | null>;
}

interface Workspace {
  loading: boolean;
  error: string | null;
  content: Content | null;
  changes: Change[];
  /** What the site says about its content, with the saved tags in place of the built ones. */
  schema: Schema | null;
  /** The site's tags with saved changes applied. Null when the branch keeps them in its code. */
  tags: Tags | null;
  saveTags: (tags: Tags) => Promise<void>;
  /** Every game's page by its address, with saved changes applied. */
  pages: ReadonlyMap<string, string>;
  schemaError: string | null;
  /** The site's built write-up stylesheet, for the preview. */
  articleCss: string | null;
  /**
   * When the panel first saw the draft's newest commit still building: the schema and
   * styles in use came from an earlier commit until it's done. Null when they're current.
   */
  buildingSince: number | null;
  reload: () => Promise<void>;
  /** The file's text with saved changes applied: undefined when it doesn't exist. */
  textOf: (path: string) => string | undefined;
  /** The file's text on the branch, before any saved change: undefined when it isn't there. */
  branchText: (path: string) => string | undefined;
  /** True when the path exists, as a file on the branch or a saved upload, and isn't deleted. */
  exists: (path: string) => boolean;
  changeOf: (path: string) => Change | undefined;
  saveText: (path: string, text: string) => Promise<void>;
  upload: (path: string, file: Blob, contentType: string) => Promise<void>;
  remove: (paths: string[]) => Promise<void>;
  discard: (change: Change) => Promise<void>;
  /** Marks saved changes ready for an Admin to review, or takes the mark off. */
  markReady: (paths: string[], ready: boolean) => Promise<void>;
  /** Approves saved changes for the Owner to publish, or takes the approval back. */
  approve: (paths: string[], approved: boolean) => Promise<void>;
  /** Gives saved changes back to their author, with an optional note. */
  sendBack: (paths: string[], note: string) => Promise<void>;
  /** Throws away every saved change to one game: its page, cover, clip and pictures. A deleted one comes back to the order and the hero. */
  revertGame: (slug: string) => Promise<void>;
  /** Throws away one board card's changes. */
  revertCard: (group: Group) => Promise<void>;
  /** The game order or the hero's games as discarding their card would leave them, or null for any other card. */
  listAfterRevert: (group: Group) => string[] | null;
  /** Deletes a game (its page, cover, clip and pictures) and takes it out of the order and the hero, as saved changes. */
  deleteGame: (slug: string) => Promise<void>;
  /** Saves the games' order, top first. */
  saveOrder: (list: string[]) => Promise<void>;
  /** The games in their order, as the site will list them. */
  order: () => string[];
  /** The games whose clips play behind the hero. */
  hero: () => string[];
  /** Saves which games play behind the hero. */
  saveHero: (list: string[]) => Promise<void>;
  /** The games with encoded hero clips, the only ones the hero can play. */
  heroReady: string[];
  /** Pictures and clips in a game's folder, or in the shared one, as paths relative to src/content/games/. */
  mediaIn: (folder: string) => string[];
  /** A URL that shows a picture or clip, committed or still waiting in the bucket. */
  urlOf: (path: string) => Promise<string | null>;
  /** The draft branch's files, without the saved changes. */
  branch: Source;
  /**
   * The tag problems in a write-up (a page's body, as the editor shows it), checked
   * against the site's sections and the files that exist with saved changes applied.
   */
  checkWriteUp: (body: string) => Problem[];
}

/** How long the panel keeps looking for a commit's build before it says the build may have failed. */
export const BUILD_WAIT = 3 * 60 * 1000;

const slugsIn = (text: string | undefined): string[] => {
  try {
    const list = JSON.parse(text ?? '[]') as unknown;
    return Array.isArray(list) ? list.filter((slug): slug is string => typeof slug === 'string') : [];
  } catch {
    return [];
  }
};

const WorkspaceContext = createContext<Workspace | null>(null);

export function WorkspaceProvider({ children }: { children: ReactNode }) {
  const { session } = useAuth();
  const userId = session?.user.id ?? null;
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [content, setContent] = useState<Content | null>(null);
  const [changes, setChanges] = useState<Change[]>([]);
  const [builtSchema, setSchema] = useState<Schema | null>(null);
  const [schemaError, setSchemaError] = useState<string | null>(null);
  const [articleCss, setArticleCss] = useState<string | null>(null);
  /** The draft commit still building, and when the panel first saw it. */
  const [building, setBuilding] = useState<{ sha: string; since: number } | null>(null);
  const signed = useRef(new Map<string, string>());

  /** Waiting for a commit to build, or not: a new commit starts the wait over. */
  const waitFor = (sha: string | null) => setBuilding((current) => (sha === null ? null : current?.sha === sha ? current : { sha, since: Date.now() }));

  const reload = useCallback(async () => {
    setLoading(true);
    let nextContent: Content;
    try {
      const [loaded, nextChanges] = await Promise.all([loadContent(), loadChanges()]);
      nextContent = loaded;
      setContent(loaded);
      setChanges(nextChanges);
      setError(null);
    } catch (failure) {
      setError((failure as Error).message);
      return;
    } finally {
      setLoading(false);
    }
    try {
      const assets = await loadSiteAssets(nextContent);
      setSchema(assets.schema);
      setArticleCss(assets.articleCss);
      setSchemaError(null);
      waitFor(assets.builtFrom !== null && assets.builtFrom !== nextContent.sha ? nextContent.sha : null);
    } catch (failure) {
      setSchemaError((failure as Error).message);
      waitFor(LOCAL_SITE_URL ? null : nextContent.sha);
    }
  }, []);

  useEffect(() => {
    reload();
  }, [reload]);

  // While the draft's newest commit builds, look again every 20 seconds, so its tags and
  // styles come in by themselves once the build is done (it takes under a minute). Only
  // for BUILD_WAIT, though: each look reads every editable file from GitHub, and a build
  // that failed would otherwise keep a forgotten tab spending the token's hourly limit.
  useEffect(() => {
    if (building === null) return;
    const timer = setInterval(() => {
      if (Date.now() - building.since > BUILD_WAIT) clearInterval(timer);
      else reload();
    }, 20000);
    return () => clearInterval(timer);
  }, [building, reload]);
  const buildingSince = building?.since ?? null;

  const files = useMemo(() => new Map((content?.files ?? []).map((file) => [file.path, file])), [content]);
  const media = useMemo(() => new Map((content?.media ?? []).map((file) => [file.path, file])), [content]);
  const byPath = useMemo(() => new Map(changes.map((change) => [change.path, change])), [changes]);

  const changeOf = useCallback((path: string) => byPath.get(path), [byPath]);
  const shaOf = useCallback((path: string) => files.get(path)?.sha ?? media.get(path)?.sha ?? null, [files, media]);

  const textOf = useCallback(
    (path: string) => {
      const change = byPath.get(path);
      if (change?.kind === 'delete') return undefined;
      if (change?.kind === 'text') return change.content ?? '';
      return files.get(path)?.content;
    },
    [byPath, files],
  );

  const tagsText = textOf(TAGS_PATH);
  const tags = useMemo(() => readTags(tagsText), [tagsText]);
  const schema = useMemo(() => (builtSchema && tags ? withTags(builtSchema, tags) : builtSchema), [builtSchema, tags]);
  const pages = useMemo(() => {
    const paths = new Set([...files.keys(), ...byPath.keys()].filter((path) => GAME_PAGE.test(path)));
    return new Map([...paths].flatMap((path) => (textOf(path) === undefined ? [] : [[gameOf(path)!, textOf(path)!]])));
  }, [files, byPath, textOf]);

  const exists = useCallback(
    (path: string) => {
      const change = byPath.get(path);
      if (change) return change.kind !== 'delete';
      return files.has(path) || media.has(path);
    },
    [byPath, files, media],
  );

  /**
   * A change as an edit leaves it, ahead of the database answering: saved by you now, with
   * ready and approval cleared and a send-back note kept, as the stamp trigger does.
   */
  const edited = (path: string, kind: Change['kind'], content: string | null, baseSha: string | null): Change => {
    const existing = byPath.get(path);
    return {
      path, kind, content, baseSha,
      updatedBy: userId, updatedAt: new Date().toISOString(),
      readyAt: null, readyBy: null, approvedAt: null, approvedBy: null,
      reviewNote: existing?.reviewNote ?? null, notedBy: existing?.notedBy ?? null, notedAt: existing?.notedAt ?? null,
    };
  };

  /** Puts a change in the local list right away, ahead of the database answering. */
  const putLocal = (path: string, change: Change | null) =>
    setChanges((list) => {
      const rest = list.filter((item) => item.path !== path);
      return change ? [...rest, change] : rest;
    });

  const baseOf = useCallback((path: string) => (byPath.has(path) ? byPath.get(path)!.baseSha : shaOf(path)), [byPath, shaOf]);

  const saveText = useCallback(
    async (path: string, text: string) => {
      const existing = byPath.get(path);
      // Already saved like this. Saving it again would change nothing, ready mark included.
      if (existing?.kind === 'text' && existing.content === text) return;
      // Back to exactly what the branch has: no longer a change.
      if (files.get(path)?.content === text) {
        if (existing) {
          putLocal(path, null);
          await discardChange(existing);
        }
        return;
      }
      const base = baseOf(path);
      putLocal(path, edited(path, 'text', text, base));
      await saveChange(path, 'text', text, base);
    },
    [byPath, files, baseOf, userId],
  );

  const upload = useCallback(
    async (path: string, file: Blob, contentType: string) => {
      const base = baseOf(path);
      await saveUpload(path, file, contentType, base);
      signed.current.delete(path);
      putLocal(path, edited(path, 'file', null, base));
    },
    [baseOf, userId],
  );

  const remove = useCallback(
    async (paths: string[]) => {
      for (const path of paths) {
        const existing = byPath.get(path);
        if (existing?.kind === 'delete') continue;
        if (!shaOf(path)) {
          // Never committed: dropping the saved change is the whole deletion.
          if (existing) {
            putLocal(path, null);
            await discardChange(existing);
          }
          continue;
        }
        const base = baseOf(path);
        putLocal(path, edited(path, 'delete', null, base));
        await saveChange(path, 'delete', null, base);
      }
    },
    [byPath, shaOf, baseOf, userId],
  );

  const discard = useCallback(async (change: Change) => {
    putLocal(change.path, null);
    await discardChange(change);
  }, []);

  // A review step changes only the review columns, by rules the database keeps (the
  // board migration), so the changes are read back rather than worked out here.
  const markReady = useCallback(async (paths: string[], ready: boolean) => {
    await setReady(paths, ready);
    setChanges(await loadChanges());
  }, []);
  const approve = useCallback(async (paths: string[], approved: boolean) => {
    await setApproved(paths, approved);
    setChanges(await loadChanges());
  }, []);
  const sendBackChanges = useCallback(async (paths: string[], note: string) => {
    await sendBack(paths, note);
    setChanges(await loadChanges());
  }, []);

  /** A list of slugs saved as JSON, like the order and the hero's games. */
  const listOf = useCallback((path: string) => slugsIn(textOf(path)), [textOf]);
  const branchListOf = useCallback((path: string) => slugsIn(files.get(path)?.content), [files]);

  const order = useCallback(() => listOf(ORDER_PATH).filter((slug) => exists(pagePath(slug))), [listOf, exists]);
  const hero = useCallback(() => listOf(HERO_PATH), [listOf]);
  const heroReady = useMemo(() => content?.heroReady ?? [], [content]);

  const mediaIn = useCallback(
    (folder: string) => {
      const prefix = `${GAMES_DIR}/${folder}/`;
      const paths = new Set([...media.keys()].filter((path) => path.startsWith(prefix)));
      for (const change of changes) {
        if (!change.path.startsWith(prefix)) continue;
        if (change.kind === 'file') paths.add(change.path);
        if (change.kind === 'delete') paths.delete(change.path);
      }
      return [...paths].filter((path) => folderOf(path) === folder).map((path) => path.slice(GAMES_DIR.length + 1)).sort();
    },
    [media, changes],
  );

  // By commit, not branch: GitHub caches a branch's files for 5 minutes, so a picture
  // replaced by the last commit would still show the old one.
  const branchUrlOf = useCallback(
    (path: string) => (content && shaOf(path) ? `https://raw.githubusercontent.com/${REPO}/${content.sha}/${path}` : null),
    [content, shaOf],
  );

  const urlOf = useCallback(
    async (path: string) => {
      if (byPath.get(path)?.kind === 'file') {
        const cached = signed.current.get(path);
        if (cached) return cached;
        const url = await uploadUrl(path);
        if (url) signed.current.set(path, url);
        return url;
      }
      return branchUrlOf(path);
    },
    [byPath, branchUrlOf],
  );

  const branch = useMemo<Source>(() => ({ textOf: (path) => files.get(path)?.content, urlOf: async (path) => branchUrlOf(path) }), [files, branchUrlOf]);

  const branchText = useCallback((path: string) => files.get(path)?.content, [files]);

  const saveOrder = useCallback((list: string[]) => saveText(ORDER_PATH, `${JSON.stringify(list, null, 2)}\n`), [saveText]);
  const saveTags = useCallback((next: Tags) => saveText(TAGS_PATH, writeTags(next)), [saveText]);
  const saveHero = useCallback((list: string[]) => saveText(HERO_PATH, `${JSON.stringify(list, null, 2)}\n`), [saveText]);

  const revertGame = useCallback(
    async (slug: string) => {
      // A game that only exists as saved changes goes away with them, so it leaves both
      // lists too. One being deleted comes back, so it goes back in the ones it was in.
      const isNew = !files.has(pagePath(slug));
      const deleted = byPath.get(pagePath(slug))?.kind === 'delete';
      if (isNew || deleted) {
        for (const [path, save] of [[ORDER_PATH, saveOrder], [HERO_PATH, saveHero]] as const) {
          const list = listOf(path);
          const next = isNew ? list.filter((item) => item !== slug) : putBack(list, branchListOf(path), slug);
          if (next.join() !== list.join()) await save(next);
        }
      }
      for (const change of changes.filter((item) => gameOf(item.path) === slug)) await discard(change);
    },
    [files, byPath, listOf, branchListOf, saveOrder, saveHero, changes, discard],
  );

  const listAfterRevert = useCallback(
    (group: Group) => {
      if (group.id === `file:${ORDER_PATH}`) return orderWithoutMoves(listOf(ORDER_PATH), branchListOf(ORDER_PATH));
      if (group.id === `file:${HERO_PATH}`) return heroWithoutChanges(branchListOf(HERO_PATH), (slug) => exists(pagePath(slug)));
      return null;
    },
    [listOf, branchListOf, exists],
  );

  const revertCard = useCallback(
    async (group: Group) => {
      const slug = gameOfCard(group);
      const list = listAfterRevert(group);
      if (slug) await revertGame(slug);
      else if (list) await (group.id === `file:${ORDER_PATH}` ? saveOrder : saveHero)(list);
      else for (const change of group.changes) await discard(change);
    },
    [revertGame, listAfterRevert, saveOrder, saveHero, discard],
  );

  const deleteGame = useCallback(
    async (slug: string) => {
      // Every file of the game: its page, cover and clip, and its folder of pictures.
      const prefix = `${GAMES_DIR}/${slug}`;
      const paths = [...new Set([...(content?.files ?? []), ...(content?.media ?? []), ...changes].map((file) => file.path))].filter(
        (path) => gameOf(path) === slug && (path.startsWith(`${prefix}.`) || path.startsWith(`${prefix}/`)),
      );
      await saveOrder(listOf(ORDER_PATH).filter((item) => item !== slug));
      // The site's build stops on a hero game with no page.
      if (listOf(HERO_PATH).includes(slug)) await saveHero(listOf(HERO_PATH).filter((item) => item !== slug));
      await remove(paths);
    },
    [content, changes, listOf, saveOrder, saveHero, remove],
  );

  const checkWriteUp = useCallback(
    (body: string) =>
      checkBody(body, {
        // Without the site's schema, any section passes, and the build check catches the rest.
        sections: schema?.workSections.map((section) => section.id),
        mediaExists: (media) => exists(`${GAMES_DIR}/${media}`),
      }),
    [schema, exists],
  );

  const value = useMemo(
    () => ({ loading, error, content, changes, schema, tags, saveTags, pages, schemaError, articleCss, buildingSince, reload, textOf, branchText, exists, changeOf, saveText, upload, remove, discard, markReady, approve, sendBack: sendBackChanges, revertGame, revertCard, listAfterRevert, deleteGame, saveOrder, order, hero, saveHero, heroReady, mediaIn, urlOf, branch, checkWriteUp }),
    [loading, error, content, changes, schema, tags, saveTags, pages, schemaError, articleCss, buildingSince, reload, textOf, branchText, exists, changeOf, saveText, upload, remove, discard, markReady, approve, sendBackChanges, revertGame, revertCard, listAfterRevert, deleteGame, saveOrder, order, hero, saveHero, heroReady, mediaIn, urlOf, branch, checkWriteUp],
  );
  return <WorkspaceContext.Provider value={value}>{children}</WorkspaceContext.Provider>;
}

export function useWorkspace() {
  const state = useContext(WorkspaceContext);
  if (!state) throw new Error('useWorkspace needs a <WorkspaceProvider> above it');
  return state;
}
