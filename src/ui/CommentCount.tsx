/** How many open comments a CV has, beside its name in the lists. Nothing when it has none. */
import { faComment } from '@fortawesome/free-solid-svg-icons/faComment';

export function CommentCount({ count = 0 }: { count?: number }) {
  if (!count) return null;
  const label = `${count} open ${count === 1 ? 'comment' : 'comments'}`;
  const [width, height, , , path] = faComment.icon;
  return (
    <span className="comment-count" role="img" aria-label={label} title={label}>
      <svg viewBox={`0 0 ${width} ${height}`} aria-hidden="true">
        <path fill="currentColor" d={path as string} />
      </svg>
      {count}
    </span>
  );
}
