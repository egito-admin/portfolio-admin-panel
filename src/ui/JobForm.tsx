/**
 * Adding a job and changing what one says, by hand or by asking Claude. What a person adds or changes is
 * final right away. A job that Claude adds is too, and the rest of what it does waits in Changes. The reasons people
 * write are only for Claude to learn from: it turns them into rules, which count once they're approved.
 */
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { MAX_FILES } from '../attachments.ts';
import { askToAdd, useConnection } from '../claude.ts';
import { requestText, type SentFile } from '../content/claude.ts';
import { loadCategories, type Category } from '../cv/api.ts';
import { addJob, askEdit, editJob, loadSays, type JobSays } from '../jobs/api.ts';
import { addWords, askDrafts, WANTS, wantWords, type Want } from '../jobs/draft.ts';
import { asText, changesIn, NOTHING, type JobText } from '../jobs/form.ts';
import { PLACES, REACH, type Job } from '../jobs/stats.ts';
import { dayOf } from '../jobs/track.ts';
import { useAttachments } from './Attachments.tsx';
import { ConnectDialog } from './ClaudeButton.tsx';
import { AppSwitch } from './ClaudeFrame.tsx';
import { ClaudeIcon } from './ClaudeIcon.tsx';
import { APP_LABEL, sendToClaude, useAppHere, type SendBy } from './ClaudeSend.tsx';
import { useConfirm } from './Confirm.tsx';
import { Modal } from './Modal.tsx';
import { TextSend } from './TextSend.tsx';

type Way = 'claude' | 'hand';
const POST = 'The post.txt';
const LONGEST_POST = 100_000;

/** Which way to do it, over the form. */
function Ways({ way, hand, onChange }: { way: Way; hand: string; onChange: (way: Way) => void }) {
  return (
    <div className="mode-switch job-ways" role="group" aria-label="How to do it">
      <button type="button" className={way === 'claude' ? 'on' : ''} aria-pressed={way === 'claude'} onClick={() => onChange('claude')}>
        <ClaudeIcon />
        Ask Claude
      </button>
      <button type="button" className={way === 'hand' ? 'on' : ''} aria-pressed={way === 'hand'} onClick={() => onChange('hand')}>
        {hand}
      </button>
    </div>
  );
}

/** What a job says, field by field. */
function JobFields({ form, onChange, disabled }: { form: JobText; onChange: (form: JobText) => void; disabled: boolean }) {
  const [categories, setCategories] = useState<Category[]>([]);
  // Without them its category stays as it is, or is guessed from the title.
  useEffect(() => void loadCategories().then(setCategories, () => {}), []);
  const field = (name: keyof JobText) => ({ value: form[name], disabled, onChange: (event: { target: { value: string } }) => onChange({ ...form, [name]: event.target.value }) });
  const choice = (label: string, name: keyof JobText, none: string, options: [string, string][]) => (
    <label className="field">
      <span>{label}</span>
      <select {...field(name)}>
        <option value="">{none}</option>
        {options.map(([value, name]) => (
          <option key={value} value={value}>
            {name}
          </option>
        ))}
      </select>
    </label>
  );
  return (
    <>
      <div className="two-fields">
        <label className="field">
          <span>Job</span>
          <input required pattern=".*\S.*" maxLength={200} {...field('title')} />
        </label>
        <label className="field">
          <span>Company</span>
          <input required pattern=".*\S.*" maxLength={120} {...field('company')} />
        </label>
      </div>
      <label className="field">
        <span>Link to the post</span>
        <input type="url" pattern="https?://.+" maxLength={2000} placeholder="https://" {...field('url')} />
      </label>
      <div className="two-fields">
        <label className="field">
          <span>Place</span>
          <input maxLength={300} placeholder="Like: Oslo, Norway" {...field('location')} />
        </label>
        {choice('Where the work is done', 'is_remote', 'Not said', Object.entries(PLACES))}
        <label className="field">
          <span>Pay</span>
          <input maxLength={300} {...field('pay')} />
        </label>
        <label className="field">
          <span>Posted on</span>
          <input type="date" max={dayOf(new Date())} {...field('posted_at')} />
        </label>
        {choice('Category', 'category_id', 'By its title', categories.map(({ id, name }) => [id, name]))}
        {choice('Eligibility', 'reach', 'Not looked at', [...Object.entries(REACH), ['closed', "Can't take it"]])}
      </div>
      <label className="field">
        <span>The post</span>
        <textarea rows={6} maxLength={LONGEST_POST} placeholder="Its whole text. Claude reads it to rate the job and to draft for it." {...field('description')} />
      </label>
      <div className="two-fields job-stars">
        {choice('Rating', 'fit', 'Not rated', [5, 4, 3, 2, 1].map((stars) => [String(stars), '★'.repeat(stars)]))}
        <label className="field">
          <span>Why that rating</span>
          <input maxLength={4000} {...field('fit_notes')} />
        </label>
      </div>
    </>
  );
}

const Why = ({ label, value, onChange }: { label: string; value: string; onChange: (why: string) => void }) => (
  <label className="field">
    <span>{label} (optional)</span>
    <textarea rows={2} maxLength={2000} value={value} onChange={(event) => onChange(event.target.value)} placeholder="Like: I don't want jobs that are mostly live operations" />
    <small className="hint">Claude learns from it. It turns your reasons into rules, and none counts before you approve it in Changes.</small>
  </label>
);

function Wants({ wants, onChange, children }: { wants: Want[]; onChange: (wants: Want[]) => void; children?: ReactNode }) {
  return (
    <fieldset className="draft-picks job-wants">
      <legend>What should Claude do with it?</legend>
      {(Object.keys(WANTS) as Want[]).map((one) => (
        <label key={one}>
          <input type="checkbox" className="tick" checked={wants.includes(one)} onChange={(event) => onChange(event.target.checked ? [...wants, one] : wants.filter((other) => other !== one))} />
          {WANTS[one]}
        </label>
      ))}
      {children}
    </fieldset>
  );
}

/** What's sent, and by which button. */
interface Sent {
  by: SendBy;
  text: string;
}
/** Once the request is saved: what to do in Claude now. */
function SentStep({ sent, onSent, children }: { sent: Sent; onSent: (sent: Sent) => void; children: ReactNode }) {
  const [error, setError] = useState<string | null>(null);
  return (
    <>
      <p>
        <strong>{sent.by === 'copy' ? 'Now paste it in Claude and send it.' : 'Now press send in Claude.'}</strong>
      </p>
      {children}
      <p>{sent.by === 'copy' ? 'Need it again?' : "Didn't open?"}</p>
      <TextSend text={sent.text} isSent onSent={(by) => (onSent({ ...sent, by }), setError(null))} onError={setError} />
      {error && <p className="error">{error}</p>}
    </>
  );
}

/** Sending a request from one of these forms, with what went wrong. */
function useSend() {
  const app = useAppHere();
  const [isBusy, setIsBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState<Sent | null>(null);
  /** `save` gives the message for Claude. */
  const send = async (by: SendBy, save: () => Promise<string>) => {
    setIsBusy(true);
    setError(null);
    let text: string | null = null;
    try {
      await sendToClaude(by, app, async () => (text = await save()));
    } catch (failure) {
      setError((failure as Error).message);
    }
    // Saved already, so what's left is only to take it there.
    if (text !== null) setSent({ by, text });
    setIsBusy(false);
  };
  const buttons = (canSend: boolean, onSend: (by: SendBy) => void) => (
    <>
      <button type="button" disabled={isBusy || !canSend} title="Opens a new chat with the request typed in" onClick={() => onSend('open')}>
        {APP_LABEL[app]}
      </button>
      <button type="submit" className="primary" disabled={isBusy || !canSend} title="To paste in a chat yourself, in any of Claude's apps">
        Copy the request
      </button>
    </>
  );
  return { isBusy, setIsBusy, error, setError, sent, setSent, send, buttons };
}

/** Closing without losing what was written, unless that's fine. */
function useLeave(isWritten: boolean, onClose: () => void) {
  const [dialog, confirm] = useConfirm();
  const leave = async () => {
    if (!isWritten || (await confirm({ title: 'Close without what you wrote?', body: <p>It isn't saved.</p>, action: 'Close without it' }))) onClose();
  };
  return [dialog, () => void leave()] as const;
}

/** `onAdded` gets the new job's id, when a person added it. Claude's shows up in the list by itself. */
export function AddJob({ onAdded, onClose }: { onAdded: (job: string) => void; onClose: () => void }) {
  const connection = useConnection();
  const [isConnecting, setIsConnecting] = useState(false);
  const [way, setWay] = useState<Way>('claude');
  const [form, setForm] = useState(NOTHING);
  const [why, setWhy] = useState('');
  const [source, setSource] = useState({ url: '', text: '', note: '' });
  const [files, setFiles] = useState<SentFile[]>([]);
  const [wants, setWants] = useState<Want[]>(['rate']);
  /** For a job written by hand, nothing goes to Claude unless it's asked for. */
  const [handWants, setHandWants] = useState<Want[]>([]);
  const { isBusy, setIsBusy, error, setError, sent, setSent, send, buttons } = useSend();
  const added = useRef<string | null>(null);
  const attached = useAttachments({ files, most: MAX_FILES - 1, add: (file) => setFiles((now) => [...now, file]), takeOut: (file) => setFiles((now) => now.filter((other) => other !== file)), isOff: isBusy });
  const isWritten = !sent && (Object.keys(changesIn(form, NOTHING)).length > 0 || Boolean(why.trim() || source.url.trim() || source.text.trim() || files.length));
  const [dialog, leave] = useLeave(isWritten, onClose);
  const text = source.text.trim();
  const url = source.url.trim();

  const askClaude = (by: SendBy) =>
    send(by, async () => {
      const id = crypto.randomUUID();
      await askToAdd(id, addWords({ url, hasText: text !== '', images: files.length, wants, note: source.note }), [...(text ? [{ name: POST, type: 'text/plain', content: text }] : []), ...files]);
      return requestText(id);
    });
  /** Adds it once, also when asking Claude fails after that and is tried again. */
  const save = async () => (added.current ??= await addJob(changesIn(form, NOTHING), why.trim()));
  const byHand = async () => {
    setIsBusy(true);
    setError(null);
    try {
      onAdded(await save());
    } catch (failure) {
      setError((failure as Error).message);
      setIsBusy(false);
    }
  };
  const byHandAndClaude = (by: SendBy) => send(by, async () => requestText((await askDrafts([await save()], wantWords(handWants, ''))).request));

  if (isConnecting) return <ConnectDialog onClose={() => setIsConnecting(false)} />;
  const given = (name: keyof typeof source) => ({ value: source[name], disabled: isBusy, onChange: (event: { target: { value: string } }) => setSource({ ...source, [name]: event.target.value }) });
  const connect = connection.connected === false && (
    <p className="claude-note">
      Your Claude account isn't connected yet.{' '}
      <button type="button" className="small" onClick={() => setIsConnecting(true)}>
        Connect it
      </button>
    </p>
  );
  return (
    <Modal title="Add a job" onClose={leave}>
      {dialog}
      <div className="job-form" {...(way === 'claude' ? attached.drop : {})}>
        {sent ? (
          <>
            <SentStep sent={sent} onSent={setSent}>
              <p>{added.current ? 'The job is in the list already. What Claude does with it waits in Changes, connected to the job.' : 'The job goes to the list as soon as Claude reads its post. Its rating and drafts wait in Changes, connected to the job.'}</p>
            </SentStep>
            <div className="row modal-actions">
              <button type="button" onClick={() => (added.current ? onAdded(added.current) : onClose())}>
                Done
              </button>
            </div>
          </>
        ) : (
          <>
            <Ways way={way} hand="Write it myself" onChange={(way) => (setWay(way), setError(null))} />
            {way === 'claude' ? (
              <form onSubmit={(event: FormEvent) => (event.preventDefault(), void askClaude('copy'))} onPaste={attached.onPaste}>
                <p className="hint">Give Claude the link, the text or a screenshot of the post. One is enough, and it fills in the rest.</p>
                {connect}
                <label className="field">
                  <span>Link</span>
                  <input type="url" autoFocus pattern="https?://.+" maxLength={2000} placeholder="https://" {...given('url')} />
                </label>
                <label className="field">
                  <span>Text</span>
                  <textarea rows={4} maxLength={LONGEST_POST} placeholder="Paste the post here" {...given('text')} />
                </label>
                <div className={`field job-images${attached.isOver ? ' over' : ''}`}>
                  <span>Images</span>
                  <div className="row claude-along">
                    {attached.button}
                    <small>You can also paste or drop them here.</small>
                  </div>
                  {attached.list}
                </div>
                <Wants wants={wants} onChange={setWants} />
                <label className="field">
                  <span>Anything it should know? (optional)</span>
                  <textarea rows={2} maxLength={1500} {...given('note')} />
                </label>
                {(error ?? attached.error) && <p className="error">{error ?? attached.error}</p>}
                <div className="row modal-actions">
                  <button type="button" className="aside" onClick={leave}>
                    Cancel
                  </button>
                  {buttons(!attached.busy && (url !== '' || text !== '' || files.length > 0), (by) => void askClaude(by))}
                </div>
                <div className="row claude-foot">
                  <AppSwitch onError={setError} />
                </div>
              </form>
            ) : (
              <form onSubmit={(event: FormEvent) => (event.preventDefault(), void (handWants.length ? byHandAndClaude('copy') : byHand()))}>
                <JobFields form={form} onChange={setForm} disabled={isBusy || added.current !== null} />
                <Why label="Why you're adding or rating it like that" value={why} onChange={setWhy} />
                <Wants wants={handWants} onChange={setHandWants}>
                  {handWants.includes('rate') && form.fit && <p className="hint">Claude rates it on its own and ignores yours. Its rating takes the place of yours once you approve it.</p>}
                </Wants>
                {handWants.length > 0 && connect}
                {error && <p className="error">{error}</p>}
                <div className="row modal-actions">
                  <button type="button" className="aside" onClick={leave}>
                    Cancel
                  </button>
                  {handWants.length ? (
                    // The one for the app isn't the form's own button, so the form is checked here.
                    buttons(form.title.trim() !== '' && form.company.trim() !== '', (by) => void byHandAndClaude(by))
                  ) : (
                    <button type="submit" className="primary" disabled={isBusy}>
                      {isBusy ? 'Adding…' : 'Add'}
                    </button>
                  )}
                </div>
              </form>
            )}
            {attached.popups}
          </>
        )}
      </div>
    </Modal>
  );
}

export function EditJob({ job, onSaved, onClose }: { job: Pick<Job, 'id' | 'title' | 'company'>; onSaved: () => void; onClose: () => void }) {
  const [way, setWay] = useState<Way>('hand');
  const [saw, setSaw] = useState<JobSays | null>(null);
  const [form, setForm] = useState(NOTHING);
  const [why, setWhy] = useState('');
  const [words, setWords] = useState('');
  const { isBusy, setIsBusy, error, setError, sent, setSent, send, buttons } = useSend();
  const change = saw ? changesIn(form, asText(saw)) : {};
  const isChanged = Object.keys(change).length > 0;
  const [dialog, leave] = useLeave(!sent && Boolean(isChanged || why.trim() || words.trim()), onClose);
  const { id } = job;
  useEffect(() => {
    let isHere = true;
    loadSays(id).then((says) => isHere && (setSaw(says), setForm(asText(says))), (failure: Error) => isHere && setError(failure.message));
    return () => {
      isHere = false;
    };
  }, [id, setError]);

  const save = async (event: FormEvent) => {
    event.preventDefault();
    setIsBusy(true);
    setError(null);
    try {
      await editJob(id, change, saw!, why.trim());
      onSaved();
    } catch (failure) {
      setError((failure as Error).message);
      setIsBusy(false);
    }
  };
  const askClaude = (by: SendBy) => send(by, async () => requestText(await askEdit(id, `Change what this job says, with \`edit_job\`. Don't rate it or draft anything.\n\nThe job: ${job.title} at ${job.company}, id ${id}.\n\n${words.trim()}${why.trim() && `\n\nWhy: ${why.trim()}`}`, why.trim())));

  return (
    <Modal title={`Edit ${job.title}`} onClose={leave}>
      {dialog}
      <div className="job-form">
        {sent ? (
          <>
            <SentStep sent={sent} onSent={setSent}>
              <p>What Claude changes waits in Changes until you approve it.</p>
            </SentStep>
            <div className="row modal-actions">
              <button type="button" onClick={onClose}>
                Done
              </button>
            </div>
          </>
        ) : (
          <>
            <Ways way={way} hand="Edit it myself" onChange={(way) => (setWay(way), setError(null))} />
            {way === 'hand' ? (
              <form onSubmit={(event) => void save(event)}>
                {saw ? (
                  <>
                    <JobFields form={form} onChange={setForm} disabled={isBusy} />
                    <Why label="Why you changed it" value={why} onChange={setWhy} />
                  </>
                ) : (
                  !error && <p className="hint">Loading…</p>
                )}
                {error && <p className="error">{error}</p>}
                <div className="row modal-actions">
                  <button type="button" onClick={leave}>
                    Cancel
                  </button>
                  <button type="submit" className="primary" disabled={isBusy || !isChanged}>
                    {isBusy ? 'Saving…' : 'Save'}
                  </button>
                </div>
              </form>
            ) : (
              <form onSubmit={(event: FormEvent) => (event.preventDefault(), void askClaude('copy'))}>
                <label className="field">
                  <span>What should Claude change?</span>
                  <textarea autoFocus rows={4} maxLength={1500} value={words} onChange={(event) => setWords(event.target.value)} placeholder="Like: open the post again and fill in the pay and the place" />
                </label>
                <Why label="Why" value={why} onChange={setWhy} />
                {error && <p className="error">{error}</p>}
                <div className="row modal-actions">
                  <button type="button" className="aside" onClick={leave}>
                    Cancel
                  </button>
                  {buttons(words.trim() !== '', (by) => void askClaude(by))}
                </div>
                <div className="row claude-foot">
                  <AppSwitch onError={setError} />
                </div>
              </form>
            )}
          </>
        )}
      </div>
    </Modal>
  );
}
