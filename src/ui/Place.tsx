/** Where a job is, with the time it is there now. */
import { useEffect, useState } from 'react';
import { countriesOf, timesAt } from '../jobs/places.ts';

interface CompanyProps {
  name: string;
  location: string;
  /** On-site or remote, when it's known. */
  workplace?: string;
  onOpen: () => void;
}

/**
 * In a list: the company, its country, and where the work is done, each cut to one short line. Pointing at
 * them says the rest, and the time there. They lie over the row's own button, so a click on them opens the row too.
 */
export function Company({ name, location, workplace, onOpen }: CompanyProps) {
  const [country, ...others] = countriesOf(location);
  const all = () => [location, ...timesAt(location)].join('\n');
  return (
    <>
      <span className="list-cut" title={name} onClick={onOpen}>
        {name}
      </span>
      {location && (
        <small className="list-cut has-more" title={all()} onPointerEnter={(event) => (event.currentTarget.title = all())} onClick={onOpen}>
          {country ? `${country}${others.length ? ` and ${others.length} more` : ''}` : location}
        </small>
      )}
      {workplace && workplace !== location && <small>{workplace}</small>}
    </>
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
