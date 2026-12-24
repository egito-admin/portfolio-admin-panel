/**
 * Someone's picture that shows a small card about them while the mouse is over it: a bigger
 * picture, their name and role, and whether they're online. On a touch screen a tap shows it.
 */
import { useEffect, useLayoutEffect, useRef, useState, type MouseEvent, type PointerEvent } from 'react';
import { createPortal } from 'react-dom';
import { presenceOf, type Presence } from '../api.ts';
import { askerOf } from '../content/claude.ts';
import { ROLE_LABEL } from '../content/paths.ts';
import { ago } from '../content/time.ts';
import { useIsOnline, usePeople } from '../people.ts';
import { Avatar } from './Avatar.tsx';
import { useCloseOutside } from './outside.ts';

interface Props {
  user: string | null | undefined;
  /** What they did, or what a click does, when the picture is there to say so. */
  note?: string;
  tone?: 'ready' | 'approved';
}

/** How long the mouse stays before the card shows, so it doesn't flash as the mouse passes by. */
const STILL = 250;
const GAP = 8;

export function Person({ user, note, tone }: Props) {
  const [anchor, setAnchor] = useState<DOMRect | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const show = (of: Element) => setAnchor(of.getBoundingClientRect());
  const hide = () => {
    clearTimeout(timer.current);
    setAnchor(null);
  };
  useEffect(() => () => clearTimeout(timer.current), []);

  const onEnter = (event: PointerEvent) => {
    if (event.pointerType === 'touch') return;
    const picture = event.currentTarget;
    timer.current = setTimeout(() => show(picture), STILL);
  };
  // Inside of a button, a tap does what the button does.
  const onTap = (event: MouseEvent) => (event.nativeEvent as globalThis.PointerEvent).pointerType === 'touch' && !event.currentTarget.closest('button') && show(event.currentTarget);

  return (
    <span className="person-picture" onPointerEnter={onEnter} onPointerLeave={(event) => event.pointerType !== 'touch' && hide()} onClick={onTap}>
      <Avatar user={user} label={note} tone={tone} />
      {anchor && <Card user={user} note={note} anchor={anchor} onClose={hide} />}
    </span>
  );
}

function Card({ user, note, anchor, onClose }: Pick<Props, 'user' | 'note'> & { anchor: DOMRect; onClose: () => void }) {
  const card = useRef<HTMLDivElement>(null);
  const people = usePeople();
  const member = people.find((person) => person.userId === user);
  const asker = askerOf(user);
  const askedBy = people.find((person) => person.userId === asker);
  const [presence, setPresence] = useState<Presence | null>(null);
  const [place, setPlace] = useState<{ left: number; top: number }>();

  const id = member?.userId;
  const isHere = useIsOnline(id);
  // Again when they come or go, for when they last were.
  useEffect(() => {
    if (!id) return;
    let current = true;
    // Without an answer the card only leaves that line empty.
    presenceOf(id).then((found) => current && setPresence(found), () => {});
    return () => {
      current = false;
    };
  }, [id, isHere]);
  const online = isHere ?? presence?.online ?? false;

  // Under the picture, or over it when there's no room, and inside the window.
  useLayoutEffect(() => {
    const { offsetWidth: width, offsetHeight: height } = card.current!;
    const left = Math.max(GAP, Math.min(anchor.left + anchor.width / 2 - width / 2, window.innerWidth - width - GAP));
    const below = anchor.bottom + GAP;
    setPlace({ left, top: below + height <= window.innerHeight - GAP ? below : anchor.top - height - GAP });
  }, [anchor]);

  useCloseOutside(card, onClose);
  useEffect(() => {
    window.addEventListener('scroll', onClose, true);
    return () => window.removeEventListener('scroll', onClose, true);
  }, [onClose]);

  return createPortal(
    <div ref={card} className="person-card" role="tooltip" style={place ?? { visibility: 'hidden' }}>
      <Avatar user={user} />
      <div>
        <strong>{member ? member.displayName || member.email : asker !== undefined ? 'Claude' : 'Someone'}</strong>
        <span>{member ? ROLE_LABEL[member.role] : asker !== undefined ? `For ${askedBy?.displayName || askedBy?.email || 'someone'}` : 'Not in the panel anymore'}</span>
        {/* Its line is there before the answer is, so the card doesn't grow. */}
        {member && <span className={`person-seen${online ? ' online' : ''}`}>{online ? 'Online' : presence ? lastSeen(presence) : '\u00a0'}</span>}
        {note && <small>{note}</small>}
      </div>
    </div>,
    document.body,
  );
}

const lastSeen = ({ seenAt }: Presence) => (seenAt ? `Last online ${ago(seenAt)}` : 'Not online yet');
