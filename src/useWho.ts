/** Who's who for the person signed in: their own id, and the name and color of anyone, or of Claude working for them. */
import { useCallback } from 'react';
import type { Member } from './api.ts';
import { useAuth } from './auth.tsx';
import { askerOf } from './content/claude.ts';
import { CLAUDE_COLOR, NOBODY_COLOR } from './content/colors.ts';
import { usePeople } from './people.ts';

const nameIn = (people: Member[], user: string | null) => {
  const member = people.find((item) => item.userId === user);
  return member?.displayName || member?.email || 'Someone';
};

export function useWho() {
  const { session } = useAuth();
  const people = usePeople();
  const me = session?.user.id;
  const nameOf = useCallback(
    (user: string | null): string => {
      const asker = askerOf(user);
      if (asker === null) return 'Claude';
      if (asker !== undefined) return `Claude, for ${asker === me ? 'you' : nameIn(people, asker)}`;
      return user !== null && user === me ? 'You' : nameIn(people, user);
    },
    [people, me],
  );
  const colorOf = useCallback((user: string | null) => (askerOf(user) !== undefined ? CLAUDE_COLOR : (people.find((item) => item.userId === user)?.color ?? NOBODY_COLOR)), [people]);
  return { me, nameOf, colorOf };
}
