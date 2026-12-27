/** Who helped with the applications and whether they were paid. The Owner sees everyone and marks it. A helper sees their own. */
import { useState } from 'react';
import { madeOn } from '../content/time.ts';
import { didWhat, setPaid, type Payment } from '../jobs/tracker.ts';
import { useWho } from '../useWho.ts';
import { When } from './JobPiles.tsx';
import { Choices } from './Choices.tsx';
import type { Act } from './JobTracker.tsx';
import { Person } from './Person.tsx';

const keyOf = ({ job_id, user_id }: Payment) => `${job_id} ${user_id}`;

export function JobPay({ payments, words, isOwner, onAct, onOpen }: { payments: Payment[]; /** What's searched for. */ words: string; isOwner: boolean; onAct: Act; onOpen: (job: string) => void }) {
  const { nameOf } = useWho();
  const did = isOwner ? 'What they did' : 'What you did';
  const [isPaid, setIsPaid] = useState(false);
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  const found = payments.filter(({ title, company }) => `${title} ${company}`.toLowerCase().includes(words));
  const list = found.filter(({ is_owed }) => is_owed !== isPaid);
  const chosen = list.filter((one) => picked.has(keyOf(one)));
  const isAll = list.length > 0 && chosen.length === list.length;
  const pick = (one: Payment, isOn: boolean) => setPicked(new Set(isOn ? [...picked, keyOf(one)] : [...picked].filter((key) => key !== keyOf(one))));
  const mark = async () => {
    const byPerson = [...Map.groupBy(chosen, ({ user_id }) => user_id)];
    const save = (paid: boolean) => async () => {
      for (const [person, rows] of byPerson) await setPaid(rows.map(({ job_id }) => job_id), person, paid);
    };
    const isDone = await onAct(save(!isPaid), { words: `${chosen.length} marked as ${isPaid ? 'not paid' : 'paid'}`, undo: save(isPaid) });
    if (isDone) setPicked(new Set());
  };
  const tick = (label: string, isOn: boolean, onChange: (isOn: boolean) => void) => (
    <label className="list-pick" title={label}>
      <input type="checkbox" className="tick" aria-label={label} checked={isOn} onChange={(event) => onChange(event.target.checked)} />
    </label>
  );
  return (
    <>
      <Choices
        isSmall
        label="Payments"
        chosen={isPaid ? 'paid' : 'owed'}
        onChoose={(id) => (setIsPaid(id === 'paid'), setPicked(new Set()))}
        options={[
          { id: 'owed', label: 'Not paid', count: found.filter(({ is_owed }) => is_owed).length },
          { id: 'paid', label: 'Paid', count: found.filter(({ is_owed }) => !is_owed).length },
        ]}
      />
      {list.length === 0 ? (
        <p className="empty">{words ? 'Nothing here matches.' : isPaid ? 'Nothing was paid yet.' : 'Everything is paid.'}</p>
      ) : (
        <table className="list-table">
          <thead>
            <tr>
              <th>
                {isOwner && tick('Pick all of them', isAll, (isOn) => setPicked(new Set(isOn ? list.map(keyOf) : [])))}
                <span>Job</span>
              </th>
              {[...(isOwner ? ['Who helped'] : []), did, 'Sent', 'Paid'].map((label) => (
                <th key={label}>
                  <span>{label}</span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {list.map((one) => (
              <tr key={keyOf(one)} className={picked.has(keyOf(one)) ? 'picked' : undefined}>
                <td className="list-name">
                  <div>
                    {isOwner && tick(`Pick ${one.title} at ${one.company}`, picked.has(keyOf(one)), (isOn) => pick(one, isOn))}
                    <span>
                      <button type="button" className="list-open" onClick={() => onOpen(one.job_id)}>
                        {one.title}
                      </button>
                      <small>{one.company}</small>
                    </span>
                  </div>
                </td>
                {isOwner && (
                  <td data-label="Who helped">
                    <span className="helper">
                      <Person user={one.user_id} /> {nameOf(one.user_id)}
                    </span>
                  </td>
                )}
                <td data-label={did}>{didWhat(one)}</td>
                <td data-label="Sent">
                  <When at={one.applied_at} />
                </td>
                <td data-label="Paid">{one.paid_at ? madeOn(one.paid_at) : <span className="none">Not yet</span>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {chosen.length > 0 && (
        <div className="list-bar" role="status">
          <strong>{chosen.length} picked</strong>
          <button type="button" className={isPaid ? '' : 'primary'} onClick={() => void mark()}>
            {isPaid ? 'Mark as not paid' : 'Mark as paid'}
          </button>
          <button type="button" className="ghost" onClick={() => setPicked(new Set())}>
            Clear
          </button>
        </div>
      )}
    </>
  );
}
