/**
 * The pure part of the version history (ui/History.tsx): its addresses, which of a commit's
 * files each part of the history shows, and a version's sides as Sources the comparison
 * screen can draw from.
 */
import type { Touched, Version, VersionFile } from '../api.ts';
import { REPO } from '../config.ts';
import type { Source } from '../workspace.tsx';
import { gameOf, isPanelPath } from './paths.ts';

/** What a commit's comparison shows: the site settings, one game's post, or the code. */
export type Part = { kind: 'settings' } | { kind: 'code' } | { kind: 'game'; slug: string };

const ROUTE = /^\/history\/([0-9a-f]{40})\/(settings|code|game\/([a-z0-9]+(?:-[a-z0-9]+)*))$/;

/** A comparison's address, like #/history/<sha>/game/hotel-77, read back. */
export function historyRoute(hash: string): { sha: string; part: Part } | null {
  const match = ROUTE.exec(hash);
  if (!match) return null;
  const part: Part = match[3] ? { kind: 'game', slug: match[3] } : { kind: match[2] as 'settings' | 'code' };
  return { sha: match[1], part };
}

export const historyPath = (sha: string, part: Part) => `/history/${sha}/${part.kind === 'game' ? `game/${part.slug}` : part.kind}`;

const CV_ROUTE = /^\/cvs\/([0-9a-f-]{36})\/history\/([0-9a-f-]{36}|original)$/;

/** The comparison of a CV's version, or of a copy with the CV it came from. */
export function cvHistoryRoute(hash: string): { id: string; which: string } | null {
  const match = CV_ROUTE.exec(hash);
  return match && { id: match[1], which: match[2] };
}

export const cvHistoryPath = (id: string, which: string) => `/cvs/${id}/history/${which}`;

const EDITOR_ROUTE = /^\/cvs\/([0-9a-f-]{36})(?:\/at\/([a-zA-Z][\w-]*(?:\/(?:set|show)-[a-zA-Z][\w-]*)?))?$/;

/** A CV or layout open in the editor, and what to show in it, if anything: a name, or a rule in it like cv/show-heading. */
export function cvRoute(hash: string): { id: string; at: string | null } | null {
  const match = EDITOR_ROUTE.exec(hash);
  return match && { id: match[1], at: match[2] ?? null };
}

export const cvPath = (id: string, at?: string) => `/cvs/${id}${at ? `/at/${at}` : ''}`;

const PAIR_ROUTE = /^\/cvs\/([0-9a-f-]{36})\/compare\/([0-9a-f-]{36})$/;

/** The comparison of two CVs, the first on the left. */
export function cvCompareRoute(hash: string): { id: string; other: string } | null {
  const match = PAIR_ROUTE.exec(hash);
  return match && { id: match[1], other: match[2] };
}

export const cvComparePath = (id: string, other: string) => `/cvs/${id}/compare/${other}`;

export function inPart(path: string, part: Part): boolean {
  if (part.kind === 'game') return gameOf(path) === part.slug;
  if (part.kind === 'settings') return isPanelPath(path) && !gameOf(path);
  return !isPanelPath(path);
}

export const filesOf = (version: Version, part: Part): VersionFile[] => version.files.filter((file) => inPart(file.path, part));

/** The part a version opens on: its settings, else its first game, else its code. */
export function firstPart(touched: Touched | undefined): Part | null {
  if (!touched) return null;
  if (touched.settings) return { kind: 'settings' };
  if (touched.games[0]) return { kind: 'game', slug: touched.games[0] };
  return touched.code ? { kind: 'code' } : null;
}

export const rawUrl = (sha: string, path: string) => `https://raw.githubusercontent.com/${REPO}/${sha}/${path}`;

/**
 * One side of a version, to draw from: the files the commit changed as that side has them,
 * and every other file from `rest`. A file the commit didn't touch can still have changed
 * since, so that's an approximation, and only the touched files are compared.
 */
export function versionSide(version: Version, side: 'before' | 'after', rest: Source): Source {
  const byPath = new Map(version.files.map((file) => [file.path, file]));
  const sha = side === 'before' ? version.base : version.head;
  const exists = (file: VersionFile) => (side === 'before' ? file.status !== 'added' : file.status !== 'removed');
  return {
    textOf: (path) => {
      const file = byPath.get(path);
      return file ? (file[side] ?? undefined) : rest.textOf(path);
    },
    urlOf: async (path) => {
      const file = byPath.get(path);
      if (!file) return rest.urlOf(path);
      return exists(file) && sha ? rawUrl(sha, path) : null;
    },
  };
}
