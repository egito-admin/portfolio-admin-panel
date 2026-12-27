/** What's in the way of a job, one tag each, colored by how serious it is. The worst go first. */
import { LEVELS, worstFirst, type Obstacle } from '../jobs/stats.ts';

const LOOK: Record<Obstacle['level'], string> = { high: 'bad', medium: 'warn', low: '' };

export function Obstacles({ all, most = all.length }: { all: Obstacle[]; /** How many to show. */ most?: number }) {
  const rest = worstFirst(all).slice(most);
  return (
    <ul className="job-obstacles">
      {worstFirst(all)
        .slice(0, most)
        .map(({ text, level }) => (
          <li key={text} className={`badge ${LOOK[level]}`} title={LEVELS[level]}>
            {text}
          </li>
        ))}
      {rest.length > 0 && (
        <li>
          <small title={rest.map(({ text }) => text).join('\n')}>and {rest.length} more</small>
        </li>
      )}
    </ul>
  );
}
