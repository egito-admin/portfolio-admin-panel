/** What every form asks for, like an email and a phone number: a button for each that copies it. */
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { detailsIn, loadDetails, saveDetails } from '../jobs/details.ts';
import { useNews } from '../news.ts';
import { CopyButton } from './CopyButton.tsx';
import { Modal } from './Modal.tsx';

export function FormDetails() {
  const [text, setText] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  /** What's being written, or null while nobody is. */
  const [draft, setDraft] = useState<string | null>(null);
  const [isBusy, setIsBusy] = useState(false);
  const read = useCallback(() => loadDetails().then((saved) => (setText(saved), setError(null)), (failure: Error) => setError(failure.message)), []);
  useEffect(() => void read(), [read]);
  useNews('jobs', () => void read());
  const save = async (event: FormEvent) => {
    event.preventDefault();
    setIsBusy(true);
    try {
      await saveDetails(draft!);
      await read();
      setDraft(null);
    } catch (failure) {
      setError((failure as Error).message);
    }
    setIsBusy(false);
  };
  if (text === null) return error && <p className="error">{error}</p>;
  const details = detailsIn(text);
  return (
    <div className="form-details">
      {details.map(({ name, value }, index) => (
        <span key={`${index} ${name}`} title={value}>
          <CopyButton text={value} label={name || value} done={name || value} about={value} />
        </span>
      ))}
      <button type="button" className="ghost small" onClick={() => (setError(null), setDraft(text))}>
        {details.length ? 'Edit' : 'Add your email, phone and links to copy'}
      </button>
      {draft !== null && (
        <Modal title="What every form asks for" onClose={() => setDraft(null)}>
          <form onSubmit={(event) => void save(event)}>
            <label className="field">
              <span>One per line, with its name first. Only the Owner and Admins see it.</span>
              <textarea rows={9} maxLength={4000} autoFocus placeholder={'Email: someone@example.com\nPhone: +55 21 5555 0100\nPortfolio: https://example.com'} value={draft} disabled={isBusy} onChange={(event) => setDraft(event.target.value)} />
            </label>
            {error && <p className="error">{error}</p>}
            <div className="row modal-actions">
              <button type="button" disabled={isBusy} onClick={() => setDraft(null)}>
                Cancel
              </button>
              <button type="submit" className="primary" disabled={isBusy}>
                {isBusy ? 'Saving…' : 'Save'}
              </button>
            </div>
          </form>
        </Modal>
      )}
    </div>
  );
}
