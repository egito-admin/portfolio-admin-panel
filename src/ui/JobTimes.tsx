/** The fields for when a source is read, their window, and the quiet time when none is. */
import { useState } from 'react';
import { sourceName } from '../jobs/stats.ts';
import { hoursOf, inTheWay, isDaily, lastRuns, timesProblem, windowsOf, type Quiet, type Times } from '../jobs/times.ts';
import { Modal } from './Modal.tsx';

export interface Runs {
  first_run: string | null;
  last_run: string | null;
}
type Every = Pick<Times, 'every_minutes' | 'window_minutes'>;

export function TimeFields({ times: { every_minutes: every, window_minutes }, quiet, runs: { first_run, last_run }, onChange }: { times: Every; quiet: Quiet | null; runs: Runs; onChange: (runs: Runs) => void }) {
  const isOnceOrTwice = isDaily({ window_minutes });
  // The ones with a random minute only pick the hour.
  const isByHour = window_minutes !== null;
  const hours = hoursOf(quiet).filter((time) => !isOnceOrTwice || time <= '12:00');
  const lasts = first_run ? lastRuns(first_run, every, quiet) : [];
  // A last run that isn't one of the new ones moves to the latest there is.
  const start = (time: string) => {
    const now = time ? lastRuns(time, every, quiet) : [];
    onChange({ first_run: time || null, last_run: isOnceOrTwice || !time ? null : last_run && now.includes(last_run) ? last_run : (now.at(-1) ?? null) });
  };
  const problem = timesProblem({ every_minutes: every, first_run, last_run, window_minutes }, quiet);
  return (
    <>
      <div className="row time-fields">
        <label className="field">
          <span>{isOnceOrTwice ? 'Not before' : 'First run'}</span>
          {isByHour ? (
            <select value={first_run ?? ''} onChange={(event) => start(event.target.value)}>
              {!isOnceOrTwice && <option value="">All day</option>}
              {first_run && !hours.includes(first_run) && <option value={first_run}>{first_run}</option>}
              {hours.map((time) => (
                <option key={time} value={time}>
                  {time}
                </option>
              ))}
            </select>
          ) : (
            <input type="time" value={first_run ?? ''} onChange={(event) => start(event.target.value)} />
          )}
        </label>
        {!isOnceOrTwice && (
          <label className="field">
            <span>Last run</span>
            {isByHour ? (
              <select disabled={!lasts.length} value={last_run ?? ''} onChange={(event) => onChange({ first_run, last_run: event.target.value })}>
                {!last_run && <option value="">{first_run ? 'None that day' : 'All day'}</option>}
                {lasts.map((time) => (
                  <option key={time} value={time}>
                    {time}
                  </option>
                ))}
              </select>
            ) : (
              <input type="time" disabled={!first_run} value={last_run ?? ''} onChange={(event) => onChange({ first_run, last_run: event.target.value || null })} />
            )}
          </label>
        )}
      </div>
      <small className={problem ? 'error' : 'hint'}>
        {problem ??
          (isOnceOrTwice
            ? `It's read at a random time from ${windowsOf({ every_minutes: every, window_minutes }, first_run!).join(', and again from ')}, in Brazil's time. All that's read once or twice a day starts together, so this changes it for the others too.`
            : `In Brazil's time.${isByHour ? ' Each run is at a random minute of its hour, the same for all the sources, and the ones read as often as this one share these times.' : first_run ? ' Clear the first run to read it all day.' : ' With no first run, it runs all day.'}`)}{' '}
        A change doesn't start a run.
      </small>
    </>
  );
}

/** The times of a source that has no other settings. */
export function TimesForm({ title, times, quiet, onSave, onClose }: { title: string; times: Times; quiet: Quiet | null; onSave: (runs: Runs) => void; onClose: () => void }) {
  const [runs, setRuns] = useState<Runs>({ first_run: times.first_run, last_run: times.last_run });
  return (
    <Modal title={title} onClose={onClose}>
      <form onSubmit={(event) => (event.preventDefault(), onSave(runs), onClose())}>
        {!isDaily(times) && <p className="hint">About every {times.every_minutes} minutes between these times, a little more or less each time.</p>}
        <TimeFields times={times} quiet={quiet} runs={runs} onChange={setRuns} />
        <div className="row modal-actions">
          <button type="button" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="primary" disabled={!!timesProblem({ ...times, ...runs }, quiet)}>
            Save
          </button>
        </div>
      </form>
    </Modal>
  );
}

export function JobQuiet({ quiet, times, onSave }: { quiet: Quiet | null; times: Times[]; onSave: (quiet: Quiet | null) => void }) {
  const [from, setFrom] = useState(quiet?.from ?? '');
  const [to, setTo] = useState(quiet?.to ?? '');
  const isWhole = !!from && !!to && from !== to;
  const blocked = isWhole ? inTheWay({ from, to }, times) : [];
  const isSaved = from === (quiet?.from ?? '') && to === (quiet?.to ?? '');
  return (
    <section className="panel words">
      <h2>{quiet ? `Quiet from ${quiet.from} to ${quiet.to}` : 'No quiet time'}</h2>
      <p className="hint">In Brazil's time. It can go past midnight. A search you start yourself still runs, and so do the emails about its jobs.</p>
      <form onSubmit={(event) => (event.preventDefault(), onSave({ from, to }))}>
        <div className="row time-fields">
          <label className="field">
            <span>From</span>
            <input type="time" required value={from} onChange={(event) => setFrom(event.target.value)} />
          </label>
          <label className="field">
            <span>To</span>
            <input type="time" required value={to} onChange={(event) => setTo(event.target.value)} />
          </label>
        </div>
        {from && from === to && <p className="error">It has to end at another time.</p>}
        {blocked.length > 0 && (
          <div className="error">
            Runs in that time have to move first:
            <ul className="blocked">
              {blocked.map(({ via, first_run, last_run }) => (
                <li key={via}>
                  {sourceName(via)}, {last_run ? `from ${first_run} to ${last_run}` : `from ${first_run}`}
                </li>
              ))}
            </ul>
          </div>
        )}
        <div className="row">
          <button type="submit" className="primary" disabled={!isWhole || isSaved || blocked.length > 0}>
            Save
          </button>
          {quiet && (
            <button type="button" onClick={() => (setFrom(''), setTo(''), onSave(null))}>
              Remove
            </button>
          )}
        </div>
      </form>
    </section>
  );
}
