/**
 * Short times for the board's cards, like Trello's: "just now", "5 min. ago", "yesterday",
 * then the date once it's over a week old. The full time goes in the card's tooltip.
 */
const relative = new Intl.RelativeTimeFormat('en', { numeric: 'auto', style: 'short' });
const date = new Intl.DateTimeFormat('en', { month: 'short', day: 'numeric' });

const STEPS: [Intl.RelativeTimeFormatUnit, number][] = [
  ['minute', 60],
  ['hour', 60 * 60],
  ['day', 24 * 60 * 60],
];

export function ago(iso: string, now = Date.now()): string {
  const seconds = Math.round((now - new Date(iso).getTime()) / 1000);
  if (seconds < 60) return 'just now';
  if (seconds >= 7 * 24 * 60 * 60) return date.format(new Date(iso));
  const [unit, size] = [...STEPS].reverse().find(([, length]) => seconds >= length)!;
  return relative.format(-Math.floor(seconds / size), unit);
}

/**
 * A day without a time is saved as its midnight in UTC, which west of there is still the day before.
 * This gives that day's midnight here, and leaves a real moment as it is.
 */
export function dayHere(iso: string): string {
  const at = new Date(iso);
  return at.getTime() % (24 * 60 * 60 * 1000) === 0 ? new Date(at.getUTCFullYear(), at.getUTCMonth(), at.getUTCDate()).toISOString() : iso;
}

/** The day something was made, always with its year: "Dec 23, 2026". */
export const madeOn = (iso: string) => new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });

/**
 * Times for the version history, like Google Docs': each version named by its date and
 * time ("December 1, 1:18 AM", with the year when it isn't this one), under a heading for
 * its month ("This month", "November"). Both in the reader's own time zone.
 */
export function versionTime(iso: string, now = Date.now()): string {
  const when = new Date(iso);
  const sameYear = when.getFullYear() === new Date(now).getFullYear();
  // Formatted in two halves: together, browsers join them with "at" or a comma, depending on their version.
  const day = when.toLocaleDateString('en-US', { month: 'long', day: 'numeric', ...(sameYear ? {} : { year: 'numeric' }) });
  return `${day}, ${when.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}`;
}

export function versionMonth(iso: string, now = Date.now()): string {
  const [when, today] = [new Date(iso), new Date(now)];
  if (when.getFullYear() === today.getFullYear() && when.getMonth() === today.getMonth()) return 'This month';
  return when.toLocaleString('en-US', { month: 'long', ...(when.getFullYear() === today.getFullYear() ? {} : { year: 'numeric' }) });
}

/** Commits in order, under their month's heading. */
export function byMonth<T extends { date: string }>(entries: T[], now = Date.now()): { month: string; entries: T[] }[] {
  const groups: { month: string; entries: T[] }[] = [];
  for (const entry of entries) {
    const month = versionMonth(entry.date, now);
    if (groups.at(-1)?.month === month) groups.at(-1)!.entries.push(entry);
    else groups.push({ month, entries: [entry] });
  }
  return groups;
}
