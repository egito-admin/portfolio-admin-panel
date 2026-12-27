/** Adding an application that was sent without the panel. */
import { useState, type FormEvent } from 'react';
import { STAGES, stagesFor } from '../jobs/stages.ts';
import { dayOf } from '../jobs/track.ts';
import { addSent } from '../jobs/tracker.ts';
import type { Act } from './JobTracker.tsx';
import { Modal } from './Modal.tsx';

export function AddApplication({ onAct, onClose }: { onAct: Act; onClose: () => void }) {
  const today = dayOf(new Date());
  const [form, setForm] = useState({ url: '', title: '', company: '', on: today, status: 'waiting' });
  const [isBusy, setIsBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const field = (name: keyof typeof form) => ({ value: form[name], disabled: isBusy, onChange: (event: { target: { value: string } }) => setForm({ ...form, [name]: event.target.value }) });
  const save = async (event: FormEvent) => {
    event.preventDefault();
    setIsBusy(true);
    setError(null);
    const { url, title, company, on, status } = form;
    try {
      await addSent({ title: title.trim(), company: company.trim(), ...(url.trim() && { url: url.trim() }) }, status, on || null);
      onClose();
      await onAct(async () => {}, { words: `${title.trim()} was added` });
    } catch (failure) {
      setError((failure as Error).message);
      setIsBusy(false);
    }
  };
  return (
    <Modal title="Add an application" onClose={onClose}>
      <form onSubmit={(event) => void save(event)}>
        <p className="hint">For one you sent without the panel.</p>
        <label className="field">
          <span>Link to the job (optional)</span>
          <input type="url" pattern="https?://.+" maxLength={2000} placeholder="https://" autoFocus {...field('url')} />
        </label>
        <div className="two-fields">
          <label className="field">
            <span>Job</span>
            <input required pattern=".*\S.*" maxLength={200} {...field('title')} />
          </label>
          <label className="field">
            <span>Company</span>
            <input required pattern=".*\S.*" maxLength={120} {...field('company')} />
          </label>
          <label className="field">
            <span>Sent on</span>
            <input type="date" max={today} title="Leave it empty if you don't remember" {...field('on')} />
          </label>
          <label className="field">
            <span>Stage</span>
            <select {...field('status')}>
              {stagesFor({ is_applied: true, status: 'waiting' }).map((stage) => (
                <option key={stage} value={stage}>
                  {STAGES[stage]!.label}
                </option>
              ))}
            </select>
          </label>
        </div>
        {error && <p className="error">{error}</p>}
        <div className="row modal-actions">
          <button type="button" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="primary" disabled={isBusy}>
            {isBusy ? 'Adding…' : 'Add'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
