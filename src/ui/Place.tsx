/** Where a job is, with the time it is there now. */
import { useEffect, useState } from 'react';
import { timesAt } from '../jobs/places.ts';

/** In a list: pointing at it says the time. It lies over the row's own button, so a click on it opens the row too. */
export function Place({ location, onOpen }: { location: string; onOpen: () => void }) {
  const times = timesAt(location);
  return (
    <small className={`list-place${times.length ? ' has-time' : ''}`} title={[location, ...times].join('\n')} onPointerEnter={(event) => (event.currentTarget.title = [location, ...timesAt(location)].join('\n'))} onClick={onOpen}>
      {location}
    </small>
  );
}

/** One line for each place, kept up to the minute. */
export function LocalTimes({ location }: { location: string }) {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 20_000);
    return () => clearInterval(timer);
  }, []);
  return timesAt(location, now).map((line) => <span key={line}>{line}</span>);
}
