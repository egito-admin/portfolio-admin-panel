/** A person as a small circle, with their color around it: their icon, or the first letter of their name. */
import { NOBODY_COLOR } from '../content/colors.ts';
import { usePeople } from '../people.ts';

interface Props {
  user: string | null | undefined;
  /** What it says to screen readers. Left out where their name is right beside it. */
  label?: string;
  /** Where a review step stands, on the Changes board. */
  tone?: 'ready' | 'approved';
}

export function Avatar({ user, label, tone }: Props) {
  const member = usePeople().find((person) => person.userId === user);
  const name = member?.displayName.trim() || member?.email || '?';
  return (
    <span className={`avatar ${tone ?? ''}`} style={{ borderColor: tone ? undefined : (member?.color ?? NOBODY_COLOR) }} role={label ? 'img' : undefined} aria-label={label} aria-hidden={!label}>
      {member?.icon ? <img src={member.icon} alt="" /> : [...name][0]!.toUpperCase()}
    </span>
  );
}
