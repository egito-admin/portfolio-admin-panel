/**
 * The panel's one bar, after the way editors like Decap CMS lay theirs out: the pages on
 * the left, then whatever the current page adds (its own buttons go here, in the same
 * row, instead of a second bar under this one), and on the right a link to the live site,
 * the Changes button with how many are waiting, and the account menu. A game's editor
 * swaps this bar for its own (EditorBar), the way an editor's toolbar replaces the
 * site-wide one.
 */
import { createContext, useContext, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useAuth } from '../auth.tsx';
import { SITE_ORIGIN } from '../config.ts';
import { atLeast } from '../content/paths.ts';
import { usePeople } from '../people.ts';
import { useWorkspace } from '../workspace.tsx';
import { useWaiting } from './ClaudeCards.tsx';
import { Avatar } from './Avatar.tsx';
import { ClaudeConnection, ConnectDialog } from './ClaudeButton.tsx';
import { HistoryButton } from './History.tsx';
import { IconDialog } from './IconDialog.tsx';
import { navTabs } from './navTabs.ts';
import { Person } from './Person.tsx';
import { Popover } from './Popover.tsx';
import { PersonColors } from './Swatches.tsx';

/** Where a page's own buttons go in the bar. */
const SlotContext = createContext<HTMLElement | null>(null);

export function TopBar({ hash, children }: { hash: string; children: ReactNode }) {
  const { role } = useAuth();
  const ws = useWorkspace();
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  const pages = navTabs(role, 0).filter((tab) => tab.path !== '/changes');
  const waiting = useWaiting();
  return (
    <SlotContext.Provider value={slot}>
      <header className="topbar">
        <strong className="brand">Portfolio admin</strong>
        <nav aria-label="Pages">
          {pages.map((tab) => (
            <a key={tab.path} href={`#${tab.path}`} aria-current={hash.split('?')[0] === tab.path ? 'page' : undefined} className={hash.split('?')[0] === tab.path ? 'active' : ''}>
              {tab.label}
            </a>
          ))}
        </nav>
        <span ref={setSlot} className="bar-actions" />
        <span className="bar-end">
          <a className="bar-link" href={`${SITE_ORIGIN}/`} target="_blank" rel="noreferrer">
            View site ↗
          </a>
          <a href="#/changes" className={`changes-button${waiting ? ' waiting' : ''}${hash === '/changes' ? ' active' : ''}`} title="Saved changes waiting to be committed">
            Changes{waiting > 0 && <span className="count">{waiting}</span>}
          </a>
          <HistoryButton />
          <AccountMenu />
        </span>
      </header>
      {children}
    </SlotContext.Provider>
  );
}

/** A page's own buttons, put in the bar beside the pages. */
export function BarActions({ children }: { children: ReactNode }) {
  const slot = useContext(SlotContext);
  return slot ? createPortal(children, slot) : null;
}

/** The round account button: who's signed in, their role, the branch, and signing out. */
export function AccountMenu() {
  const { session, role, signOut } = useAuth();
  const ws = useWorkspace();
  const button = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState<DOMRect | null>(null);
  const [choosing, setChoosing] = useState(false);
  const [connecting, setConnecting] = useState(false);
  const people = usePeople();
  const member = people.find((item) => item.userId === session?.user.id);
  const email = session?.user.email ?? '';
  const name = (session?.user.user_metadata?.full_name as string | undefined) || email;
  return (
    <>
      <button ref={button} type="button" className="account-button" aria-label="Account" onClick={() => setOpen(button.current!.getBoundingClientRect())}>
        <Person user={session?.user.id} />
      </button>
      {open && (
        <Popover title="Account" anchor={open} onClose={() => setOpen(null)}>
          <p className="account-name">{name}</p>
          <p className="hint">
            {email}
            <br />
            {role}, editing the {ws.content?.branch ?? 'draft'} branch
          </p>
          {member && (
            <>
              <div className="field">
                <span>Your icon</span>
                <div className="icon-now">
                  <Avatar user={member.userId} />
                  <button type="button" onClick={() => (setOpen(null), setChoosing(true))}>
                    {member.icon ? 'Change it' : 'Choose a picture'}
                  </button>
                </div>
              </div>
              <div className="field">
                <span>Your color</span>
                <small>On your comments, and on your cursor when others see it.</small>
                <PersonColors member={member} people={people} />
              </div>
            </>
          )}
          {atLeast(role, 'admin') && <ClaudeConnection onConnect={() => (setOpen(null), setConnecting(true))} />}
          <button type="button" onClick={signOut}>
            Sign out
          </button>
        </Popover>
      )}
      {connecting && <ConnectDialog onClose={() => setConnecting(false)} />}
      {choosing && member && <IconDialog user={member.userId} onClose={() => setChoosing(false)} />}
    </>
  );
}
