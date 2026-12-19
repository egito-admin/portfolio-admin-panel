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
