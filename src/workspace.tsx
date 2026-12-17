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
  setReady,
  saveUpload,
  uploadUrl,
  type Change,
  type Content,
} from './api.ts';
import { LOCAL_SITE_URL, REPO } from './config.ts';
import { GAMES_DIR, ORDER_PATH, gameOf, pagePath } from './content/paths.ts';
import { useAuth } from './auth.tsx';
import { checkBody, type Problem } from './content/body.ts';
import type { Schema } from './content/schema.ts';
import { loadSiteAssets } from './content/siteAssets.ts';

interface Workspace {
  loading: boolean;
  error: string | null;
  content: Content | null;
  changes: Change[];
  schema: Schema | null;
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
  /** Marks saved changes ready for an Admin to review and commit, or takes the mark off. */
  markReady: (paths: string[], ready: boolean) => Promise<void>;
  /** Throws away every saved change to one game: its page, cover, clip and pictures. */
  revertGame: (slug: string) => Promise<void>;
  /** Deletes a game (its page, cover, clip and pictures) and takes it out of the order, as saved changes. */
  deleteGame: (slug: string) => Promise<void>;
  /** Saves the games' order, top first. */
  saveOrder: (list: string[]) => Promise<void>;
  /** The games in their order, as the site will list them. */
  order: () => string[];
  /** Pictures and clips in a game's folder, as paths relative to src/content/games/. */
  mediaIn: (slug: string) => string[];
  /** A URL that shows a picture or clip, committed or still waiting in the bucket. */
  urlOf: (path: string) => Promise<string | null>;
  /**
   * The tag problems in a write-up (a page's body, as the editor shows it), checked
   * against the site's sections and the files that exist with saved changes applied.
   */
  checkWriteUp: (body: string) => Problem[];
}

/** How long the panel keeps looking for a commit's build before it says the build may have failed. */
export const BUILD_WAIT = 3 * 60 * 1000;

const WorkspaceContext = createContext<Workspace | null>(null);

export function WorkspaceProvider({ children }: { children: ReactNode }) {
  const { session } = useAuth();
  const userId = session?.user.id ?? null;
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [content, setContent] = useState<Content | null>(null);
  const [changes, setChanges] = useState<Change[]>([]);
  const [schema, setSchema] = useState<Schema | null>(null);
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

  const exists = useCallback(
    (path: string) => {
      const change = byPath.get(path);
      if (change) return change.kind !== 'delete';
      return files.has(path) || media.has(path);
    },
    [byPath, files, media],
  );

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
      putLocal(path, { path, kind: 'text', content: text, baseSha: base, updatedBy: userId, updatedAt: new Date().toISOString(), readyAt: null, readyBy: null });
      await saveChange(path, 'text', text, base);
    },
    [byPath, files, baseOf, userId],
  );

  const upload = useCallback(
    async (path: string, file: Blob, contentType: string) => {
      const base = baseOf(path);
      await saveUpload(path, file, contentType, base);
      signed.current.delete(path);
      putLocal(path, { path, kind: 'file', content: null, baseSha: base, updatedBy: userId, updatedAt: new Date().toISOString(), readyAt: null, readyBy: null });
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
        putLocal(path, { path, kind: 'delete', content: null, baseSha: base, updatedBy: userId, updatedAt: new Date().toISOString(), readyAt: null, readyBy: null });
        await saveChange(path, 'delete', null, base);
      }
    },
    [byPath, shaOf, baseOf, userId],
  );

  const discard = useCallback(async (change: Change) => {
    putLocal(change.path, null);
    await discardChange(change);
  }, []);

  const markReady = useCallback(
    async (paths: string[], ready: boolean) => {
      await setReady(paths, ready);
      const readyAt = ready ? new Date().toISOString() : null;
      setChanges((list) => list.map((change) => (paths.includes(change.path) ? { ...change, readyAt, readyBy: ready ? userId : null } : change)));
    },
    [userId],
  );

  const order = useCallback(() => {
    const text = textOf(ORDER_PATH);
    let list: string[] = [];
    try {
      list = text ? (JSON.parse(text) as string[]) : [];
    } catch {
      list = [];
    }
    return list.filter((slug) => exists(pagePath(slug)));
  }, [textOf, exists]);

  const mediaIn = useCallback(
    (slug: string) => {
      const prefix = `${GAMES_DIR}/${slug}/`;
      const paths = new Set([...media.keys()].filter((path) => path.startsWith(prefix)));
      for (const change of changes) {
        if (!change.path.startsWith(prefix)) continue;
        if (change.kind === 'file') paths.add(change.path);
        if (change.kind === 'delete') paths.delete(change.path);
      }
      return [...paths].filter((path) => gameOf(path) === slug).map((path) => path.slice(GAMES_DIR.length + 1)).sort();
    },
    [media, changes],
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
      if (!content || !shaOf(path)) return null;
      // By commit, not branch: GitHub caches a branch's files for 5 minutes, so a picture
      // replaced by the last commit would still show the old one.
      return `https://raw.githubusercontent.com/${REPO}/${content.sha}/${path}`;
    },
    [byPath, content, shaOf],
  );

  const branchText = useCallback((path: string) => files.get(path)?.content, [files]);

  const saveOrder = useCallback((list: string[]) => saveText(ORDER_PATH, `${JSON.stringify(list, null, 2)}\n`), [saveText]);

  const revertGame = useCallback(
    async (slug: string) => {
      // A game that only exists as saved changes goes away with them, so it leaves the
      // order list too, or the site would list a game with no page.
      if (!files.has(pagePath(slug))) {
        const list = JSON.parse(textOf(ORDER_PATH) ?? '[]') as string[];
        if (list.includes(slug)) await saveOrder(list.filter((item) => item !== slug));
      }
      for (const change of changes.filter((item) => gameOf(item.path) === slug)) await discard(change);
    },
    [files, textOf, saveOrder, changes, discard],
  );

  const deleteGame = useCallback(
    async (slug: string) => {
      // Every file of the game: its page, cover and clip, and its folder of pictures.
      const prefix = `${GAMES_DIR}/${slug}`;
      const paths = [...new Set([...(content?.files ?? []), ...(content?.media ?? []), ...changes].map((file) => file.path))].filter(
        (path) => gameOf(path) === slug && (path.startsWith(`${prefix}.`) || path.startsWith(`${prefix}/`)),
      );
      const list = JSON.parse(textOf(ORDER_PATH) ?? '[]') as string[];
      await saveOrder(list.filter((item) => item !== slug));
      await remove(paths);
    },
    [content, changes, textOf, saveOrder, remove],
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
    () => ({ loading, error, content, changes, schema, schemaError, articleCss, buildingSince, reload, textOf, branchText, exists, changeOf, saveText, upload, remove, discard, markReady, revertGame, deleteGame, saveOrder, order, mediaIn, urlOf, checkWriteUp }),
    [loading, error, content, changes, schema, schemaError, articleCss, buildingSince, reload, textOf, branchText, exists, changeOf, saveText, upload, remove, discard, markReady, revertGame, deleteGame, saveOrder, order, mediaIn, urlOf, checkWriteUp],
  );
  return <WorkspaceContext.Provider value={value}>{children}</WorkspaceContext.Provider>;
}

export function useWorkspace() {
  const state = useContext(WorkspaceContext);
  if (!state) throw new Error('useWorkspace needs a <WorkspaceProvider> above it');
  return state;
}
