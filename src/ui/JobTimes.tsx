/** The fields for when a source is read, their window, and the quiet time when none is. */
import { useState } from 'react';
import { sourceName } from '../jobs/stats.ts';
import { inTheWay, lastRuns, timesProblem, type Quiet, type Times } from '../jobs/times.ts';
import { Modal } from './Modal.tsx';

export interface Runs {
  first_run: string | null;
  last_run: string | null;
}
const ONCE_A_DAY = 24 * 60;
/** From here on there are few enough runs in a day to list them. */
const LISTED = 60;

export function TimeFields({ every, window = null, quiet, runs: { first_run, last_run }, onChange }: { every: number; window?: number | null; quiet: Quiet | null; runs: Runs; onChange: (runs: Runs) => void }) {
  const isOnce = every === ONCE_A_DAY;
  const lasts = first_run ? lastRuns(first_run, every, quiet) : [];
  // A last run that isn't one of the new ones moves to the latest there is.
  const start = (time: string) => {
    const now = time ? lastRuns(time, every, quiet) : [];
    onChange({ first_run: time || null, last_run: isOnce || !time ? null : last_run && now.includes(last_run) ? last_run : (now.at(-1) ?? null) });
  };
  const problem = timesProblem({ every_minutes: every, first_run, last_run, window_minutes: window }, quiet);
  return (
    <>
      <div className="row time-fields">
        <label className="field">
          <span>{window ? 'Runs every day from' : isOnce ? 'Runs every day at' : 'First run'}</span>
          <input type="time" required={isOnce} value={first_run ?? ''} onChange={(event) => start(event.target.value)} />
        </label>
        {!isOnce && (
          <label className="field">
            <span>Last run</span>
            {every >= LISTED ? (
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
        {problem ?? `In Brazil's time.${window ? ` It runs once, at a random time in the ${window / 60} hours after that.` : isOnce ? '' : first_run ? ' Clear the first run to read it all day.' : ' With no first run, it runs all day.'} A change doesn't start a run.`}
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
        <p className="hint">Every {times.every_minutes} minutes between these times.</p>
        <TimeFields every={times.every_minutes} quiet={quiet} runs={runs} onChange={setRuns} />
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
                  {sourceName(via)}, {last_run ? `from ${first_run} to ${last_run}` : `at ${first_run}`}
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
