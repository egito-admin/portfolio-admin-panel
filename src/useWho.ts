/** Who's who for the person signed in: their own id, and anyone's name and color. */
import { useCallback } from 'react';
import { useAuth } from './auth.tsx';
import { NOBODY_COLOR } from './content/colors.ts';
import { usePeople } from './people.ts';

export function useWho() {
  const { session } = useAuth();
  const people = usePeople();
  const me = session?.user.id;
  const nameOf = useCallback(
    (user: string | null) => {
      const member = people.find((item) => item.userId === user);
      return user !== null && user === me ? 'You' : member?.displayName || member?.email || 'Someone';
    },
    [people, me],
  );
  const colorOf = useCallback((user: string | null) => people.find((item) => item.userId === user)?.color ?? NOBODY_COLOR, [people]);
  return { me, nameOf, colorOf };
}
