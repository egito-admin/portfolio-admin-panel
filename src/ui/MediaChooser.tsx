/**
 * Picks files the portfolio already has, to send Claude a reference to them (ClaudeButton.tsx).
 * It shows one folder at a time, starting with the open game's, and a search looks in all of
 * them. A press on a chosen file takes it back.
 */
import { useMemo, useState } from 'react';
import { isClip, mediaLibrary } from '../content/media.ts';
import { inGames, SHARED } from '../content/paths.ts';
import { useWorkspace } from '../workspace.tsx';
import { useFolderTitle } from './useFolderTitle.ts';
import { useMediaUrl } from './useMediaUrl.ts';
import { useNarrow } from './useNarrow.ts';

interface Props {
  /** The open game, whose files come first. */
  game?: string;
  /** Paths as a <Media> tag has them, like "snake/board.webp". */
  chosen: string[];
  /** Nothing else can be chosen for now. */
  isFull: boolean;
  /** `path` is the one in the repo. */
  onToggle: (path: string) => void;
}

export function MediaChooser({ game, chosen, isFull, onToggle }: Props) {
  const { content, changes, order } = useWorkspace();
  const titleOf = useFolderTitle();
  const narrow = useNarrow();
  const [search, setSearch] = useState('');
  const library = useMemo(() => (content ? mediaLibrary(content, changes).filter((file) => file.waiting !== 'deleted') : []), [content, changes]);
  const places = [...(game ? [game] : []), SHARED, ...order()];
  const placeOf = (folder: string) => (places.includes(folder) ? places.indexOf(folder) : places.length);
  const folders = [...new Set(library.map((file) => file.folder))].sort((a, b) => placeOf(a) - placeOf(b));
  const [picked, setPicked] = useState<string | null>(null);
  const folder = picked ?? folders[0];
  const wanted = search.trim().toLowerCase();
  const files = library.filter((file) => (wanted ? [inGames(file.path), titleOf(file.folder)].some((name) => name.toLowerCase().includes(wanted)) : file.folder === folder));

  return (
    <div className="media-chooser">
      <div className="row">
        <select aria-label="Folder" value={wanted ? '' : folder} disabled={wanted !== ''} onChange={(event) => setPicked(event.target.value)}>
          {wanted && <option value="">All folders</option>}
          {folders.map((name) => (
            <option key={name} value={name}>
              {titleOf(name)}
            </option>
          ))}
        </select>
        {/* On a phone the keyboard would cover the pictures. */}
        <input autoFocus={!narrow} type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search all of them" aria-label="Search the portfolio's media" />
      </div>
      {files.length === 0 ? (
        <p className="empty">{wanted ? `Nothing matches "${search.trim()}".` : 'No pictures or clips yet.'}</p>
      ) : (
        <ul>
          {files.map(({ path, folder }) => {
            const isChosen = chosen.includes(inGames(path));
            return (
              <li key={path}>
                <button type="button" className={isChosen ? 'on' : ''} aria-pressed={isChosen} disabled={isFull && !isChosen} title={inGames(path)} onClick={() => onToggle(path)}>
                  <View path={path} />
                  <span>{path.split('/').pop()}</span>
                  {wanted && <small>{titleOf(folder)}</small>}
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

function View({ path }: { path: string }) {
  const url = useMediaUrl(path);
  if (!url) return <span className="media-view" />;
  return isClip(path) ? <video className="media-view" src={url} muted playsInline preload="metadata" /> : <img className="media-view" src={url} alt="" loading="lazy" />;
}
