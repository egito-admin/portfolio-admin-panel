/** A circle for each person who has the same text open. A click goes to where they are in it. */
import { Person } from './Person.tsx';

export interface Peer {
  tab: string;
  user: string;
  name: string;
  color: string;
}

/** The others, by tab, with what to call each one. */
export const peersOf = (tabs: Map<string, string>, { me, nameOf, colorOf }: { me: string | undefined; nameOf: (user: string | null) => string; colorOf: (user: string | null) => string }): Peer[] =>
  [...tabs].map(([tab, user]) => ({ tab, user, name: user === me ? 'You, in another tab' : nameOf(user), color: colorOf(user) }));

export function Peers({ peers, onPick }: { peers: Peer[]; onPick: (peer: Peer) => void }) {
  if (!peers.length) return null;
  return (
    <span className="peers">
      {peers.map((peer) => (
        <button key={peer.tab} type="button" aria-label={`${peer.name} is here. Go to where they are.`} onClick={() => onPick(peer)}>
          <Person user={peer.user} note="Click to go to where they are" />
        </button>
      ))}
    </span>
  );
}
