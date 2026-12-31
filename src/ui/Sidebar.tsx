/**
 * The list on the left of an open page, to go from one thing to another: the CVs beside a CV
 * (CvSidebar.tsx), the games beside a game (GameSidebar.tsx) and the context's files beside one (ContextSidebar.tsx). It belongs to the panel's
 * frame (App.tsx), so it stays as it is while the page beside it changes. Each list
 * remembers whether it's open, and they all have the same width.
 */
import { createContext, useContext, useState, type CSSProperties, type MouseEventHandler, type ReactNode } from 'react';
import type { IconDefinition } from '@fortawesome/free-solid-svg-icons';
import { faFolderTree } from '@fortawesome/free-solid-svg-icons/faFolderTree';
import { faListUl } from '@fortawesome/free-solid-svg-icons/faListUl';
import { Divider } from './Divider.tsx';
import { useCloseRequest } from './useCloseRequest.ts';
import { useNarrow } from './useNarrow.ts';
import { useStored } from './useStored.ts';

/** In pixels. A phone's is set in the styles. */
const WIDTH = 272;
const widthOf = (pixels: number) => `min(${pixels}px, 45vw)`;

/** `things` is what the list is called, and `hint` what its button is for. */
const LISTS = {
  cvs: { icon: faFolderTree, things: 'CVs', hint: 'to switch or compare' },
  games: { icon: faListUl, things: 'games', hint: 'to switch to another' },
  context: { icon: faFolderTree, things: 'files', hint: 'to switch to another' },
} as const;
type List = keyof typeof LISTS;

interface SidebarState {
  open: boolean;
  setOpen: (open: boolean) => void;
  /** After something is picked. On a phone the list covers the page, so it goes away. */
  picked: () => void;
}

const SidebarContext = createContext<(Record<List, SidebarState> & { width: number; setWidth: (width: number) => void }) | null>(null);

export function SidebarProvider({ children }: { children: ReactNode }) {
  const narrow = useNarrow();
  // A computer has room for it, so there it's still open next time.
  const [cvs, setCvs] = useStored('cv-sidebar', false);
  const [games, setGames] = useStored('game-sidebar', false);
  const [context, setContext] = useStored('context-sidebar', false);
  const [over, setOver] = useState<List | null>(null);
  const [width, setWidth] = useStored('cv-sidebar-width', WIDTH);
  const state = (list: List, beside: boolean, setBeside: (open: boolean) => void): SidebarState => ({
    open: narrow ? over === list : beside,
    setOpen: narrow ? (open) => setOver(open ? list : null) : setBeside,
    picked: () => setOver(null),
  });
  return <SidebarContext.Provider value={{ cvs: state('cvs', cvs, setCvs), games: state('games', games, setGames), context: state('context', context, setContext), width, setWidth }}>{children}</SidebarContext.Provider>;
}

function useSidebars() {
  const state = useContext(SidebarContext);
  if (!state) throw new Error('useSidebar needs a SidebarProvider');
  return state;
}
export const useSidebar = (list: List): SidebarState => useSidebars()[list];

/** The list's width, for the frame that holds it and the page beside it. */
export function useSidebarWidth(): CSSProperties | undefined {
  const { width } = useSidebars();
  return useNarrow() ? undefined : ({ '--sidebar-width': widthOf(width) } as CSSProperties);
}

export function Icon({ of: { icon } }: { of: IconDefinition }) {
  return (
    <svg className="tag-glyph" viewBox={`0 0 ${icon[0]} ${icon[1]}`} aria-hidden="true">
      <path fill="currentColor" d={icon[4] as string} />
    </svg>
  );
}

export function SidebarButton({ list }: { list: List }) {
  const { open, setOpen } = useSidebar(list);
  const { icon, things, hint } = LISTS[list];
  const label = open ? `Hide the list of ${things}` : `Show the list of ${things}, ${hint}`;
  return (
    <button type="button" className={`icon-button sidebar-button${open ? ' on' : ''}`} aria-pressed={open} aria-label={label} title={label} onClick={() => setOpen(!open)}>
      <Icon of={icon} />
    </button>
  );
}

/** The list's box, its heading with what adds to it, and the line that resizes it. */
export function Sidebar({ list, title, action, onContextMenu, children }: { list: List; title: string; action: ReactNode; onContextMenu?: MouseEventHandler; children: ReactNode }) {
  const { width, setWidth } = useSidebars();
  const { setOpen } = useSidebar(list);
  const { things } = LISTS[list];
  const narrow = useNarrow();
  useCloseRequest(() => setOpen(false), narrow);
  return (
    <>
      <aside className="sidebar" aria-label={title} onContextMenu={onContextMenu}>
        <header>
          <strong>{title}</strong>
          {action}
          <button type="button" className="close" aria-label={`Close the list of ${things}`} onClick={() => setOpen(false)}>
            ✕
          </button>
        </header>
        {children}
      </aside>
      {!narrow && <Divider className="sidebar-divider" label={`Between the list of ${things} and the page`} within=".shell" variable="--sidebar-width" value={width} initial={WIDTH} limits={[180, 480]} step={16} sizeAt={(x) => x} css={widthOf} onChange={setWidth} />}
    </>
  );
}
