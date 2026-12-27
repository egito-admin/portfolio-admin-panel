/** Who to write to at a company, what to tell them, and whether someone did. Nothing is sent from here. */
import { useState, type FormEvent } from 'react';
import type { ShownJob } from '../jobs/proposals.ts';
import type { Look } from '../jobs/stages.ts';
import type { Contact } from '../jobs/stats.ts';
import { dayOf, shortDay } from '../jobs/track.ts';
import { addContact, changeContact, removeContact } from '../jobs/tracker.ts';
import { recruitersAt } from './JobDetails.tsx';
import type { Act } from './JobTracker.tsx';
import { useMenu } from './Menu.tsx';
import { MessageBox } from './MessageBox.tsx';
import { lookOf, Pill } from './Stage.tsx';

const STATES: Record<Contact['state'], { label: string; look: Look }> = { todo: { label: 'To write', look: 'prep' }, written: { label: 'Written', look: 'waiting' }, answered: { label: 'Answered', look: 'talking' } };
/** What LinkedIn takes in an invitation from a free account. */
const INVITE = 200;

interface Props {
  job: ShownJob;
  onAct: Act;
  onWrite: (to: Contact) => void;
  hold: (what: string, isUnsaved: boolean) => void;
}

export function Contacts({ job, onAct, onWrite, hold }: Props) {
  const [menu, menuOf] = useMenu();
  /** Who's being changed, or someone new. */
  const [editing, setEditing] = useState<Contact | 'new' | null>(null);
  const today = dayOf(new Date());
  const undoable = (person: Contact, change: Parameters<typeof changeContact>[1], words: string) =>
    onAct(() => changeContact(person, change), { words, undo: () => changeContact({ ...person, version: person.version + 1 }, Object.fromEntries(Object.keys(change).map((key) => [key, person[key as keyof Contact]]))) });
  const save = async (fields: Pick<Contact, 'name' | 'role' | 'url'>) => {
    if (await onAct(() => (editing === 'new' ? addContact(job, fields) : changeContact(editing!, fields)), { words: `${fields.name} is saved` })) setEditing(null);
  };
  return (
    <section>
      {menu}
      <h3>Who to write to</h3>
      {job.people.map((person) =>
        editing !== 'new' && editing?.id === person.id ? (
          <PersonForm key={person.id} person={person} onSave={save} onClose={() => setEditing(null)} />
        ) : (
          <div key={person.id} className="contact">
            <div className="contact-top">
              <span>
                <strong>{person.name}</strong>
                <small>{[person.role, person.state_at && `${STATES[person.state].label.toLowerCase()} ${shortDay(dayOf(person.state_at), today)}`].filter(Boolean).join(', ')}</small>
              </span>
              <Pill
                look={STATES[person.state].look}
                label={STATES[person.state].label}
                name={`Where it stands with ${person.name}`}
                onOpen={menuOf(`Where it stands with ${person.name}`, () => (Object.keys(STATES) as Contact['state'][]).map((state) => ({ label: STATES[state].label, dot: lookOf(STATES[state].look), isOn: person.state === state, run: () => void (person.state !== state && undoable(person, { state }, `${person.name} is in "${STATES[state].label}" now`)) })))}
              />
              <button
                type="button"
                className="icon-button"
                aria-haspopup="menu"
                aria-label={`More about ${person.name}`}
                onClick={menuOf(person.name, () => [
                  { label: 'Change who they are', run: () => setEditing(person) },
                  { label: 'Remove', danger: true, run: () => void onAct(() => removeContact(person), { words: `${person.name} was removed`, undo: () => addContact(job, person) }) },
                ])}
              >
                ⋯
              </button>
            </div>
            {(person.state === 'todo' || person.note || job.message?.notes?.[person.id]) && (
              <MessageBox
                label={`Note to ${person.name}`}
                saved={person.note}
                proposed={job.message?.notes?.[person.id]}
                most={INVITE}
                onSave={(note) => onAct(() => changeContact(person, { note }))}
                onDraft={() => onWrite(person)}
                draftLabel="Draft a note"
                hold={(isUnsaved) => hold(person.id, isUnsaved)}
              >
                {person.url && (
                  <a className="button small" href={person.url} target="_blank" rel="noreferrer">
                    Open their profile ↗
                  </a>
                )}
              </MessageBox>
            )}
          </div>
        ),
      )}
      {job.people.length === 0 && editing === null && <p className="hint">Nobody yet. A short note to someone there often helps more than the form.</p>}
      {editing === 'new' ? (
        <PersonForm onSave={save} onClose={() => setEditing(null)} />
      ) : (
        <div className="row contact-more">
          <button type="button" className="small" onClick={() => setEditing('new')}>
            Add a person
          </button>
          <a className="button small" href={recruitersAt(job.company)} target="_blank" rel="noreferrer">
            Find recruiters there ↗
          </a>
        </div>
      )}
    </section>
  );
}

function PersonForm({ person, onSave, onClose }: { person?: Contact; onSave: (fields: Pick<Contact, 'name' | 'role' | 'url'>) => Promise<void>; onClose: () => void }) {
  const [form, setForm] = useState({ name: person?.name ?? '', role: person?.role ?? '', url: person?.url ?? '' });
  const [isBusy, setIsBusy] = useState(false);
  const field = (name: keyof typeof form) => ({ value: form[name], disabled: isBusy, onChange: (event: { target: { value: string } }) => setForm({ ...form, [name]: event.target.value }) });
  const save = async (event: FormEvent) => {
    event.preventDefault();
    setIsBusy(true);
    await onSave({ name: form.name.trim(), role: form.role.trim(), url: form.url.trim() || null });
    setIsBusy(false);
  };
  return (
    <form className="contact" onSubmit={(event) => void save(event)}>
      <label className="field">
        <span>Name</span>
        <input autoFocus required pattern=".*\S.*" maxLength={120} {...field('name')} />
      </label>
      <label className="field">
        <span>What they do there (optional)</span>
        <input maxLength={200} {...field('role')} />
      </label>
      <label className="field">
        <span>Link to their profile (optional)</span>
        <input type="url" pattern="https://.+" maxLength={500} placeholder="https://" {...field('url')} />
      </label>
      <div className="message-foot">
        <button type="submit" className="small primary" disabled={isBusy}>
          Save
        </button>
        <button type="button" className="ghost small" onClick={onClose}>
          Cancel
        </button>
      </div>
    </form>
  );
}
