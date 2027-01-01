/**
 * The ways a CV or a cover letter leaves the panel. Putting it on the site makes its PDF and asks for that
 * to replace one the site has, which is a change reviewed and published like every other. It
 * stays that PDF whatever happens to the CV later. Locking it as sent keeps the PDF an
 * employer got, and it never changes again. A letter that's only text has no PDF to keep. Both need every check that blocks to pass.
 */
import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { cvFile, cvLabel, cvTitle, cvVersions, putCv, readCvs } from '../content/cvs.ts';
import { CVS_PATH } from '../content/paths.ts';
import { freezeCv, keepPackage, keepPdf, labelVersion, loadCv, putOnSite, sentSource, type CvDocument } from '../cv/api.ts';
import { approversOf, blocks, sayCheck, warns, type Check, type Rules } from '../cv/checks.ts';
import type { Source } from '../cv/files.ts';
import { nounOf } from '../cv/library.ts';
import { onSite, pinned } from '../cv/site.ts';
import { buildPdf } from '../cv/typst.ts';
import { canBeSentApart, markDocumentSent, slotOf } from '../jobs/attach.ts';
import { loadJobs, type Now } from '../jobs/proposals.ts';
import { dayOf } from '../jobs/track.ts';
import { useWorkspace } from '../workspace.tsx';
import { Modal } from './Modal.tsx';

interface Props {
  cv: CvDocument;
  /** What's on the screen, which the checks looked at. */
  text: string;
  source: Source;
  /** Undefined for a CV that uses none. */
  layout: CvDocument | undefined;
  checks: Check[];
  /** Saves what's typed, and answers with its version. */
  flush: () => Promise<number>;
  onDone: (message: string) => void;
  onClose: () => void;
}

/** What the checks found, and the ticks a person has to give before it goes out. */
function CheckSummary({ checks, seen, onSeen }: { checks: Check[]; seen: boolean; onSeen: (seen: boolean) => void }) {
  const [stopped, warned] = [blocks(checks), warns(checks)];
  return (
    <>
      {[...stopped, ...warned].map((check) => (
        <p key={check.id} className={check.level === 'block' ? 'error' : 'warning'}>
          {sayCheck(check)}
        </p>
      ))}
      {stopped.length > 0 && <p className="hint">Fix what's in red first.</p>}
      {!stopped.length && warned.length > 0 && (
        <label className="check-field">
          <input type="checkbox" checked={seen} onChange={(event) => onSeen(event.target.checked)} />
          I looked at these and they're fine
        </label>
      )}
      {!stopped.length && !warned.length && <p className="success">Every check passed.</p>}
    </>
  );
}

/** Saves the typing and makes sure the database still has exactly what the checks looked at. */
async function settle({ cv, text, layout, flush }: Pick<Props, 'cv' | 'text' | 'layout' | 'flush'>): Promise<number> {
  const version = await flush();
  const [now, layoutNow] = await Promise.all([loadCv(cv.id), layout && loadCv(layout.id)]);
  if (now?.content !== text || now.version !== version) throw new Error('Someone changed this meanwhile. Look at it again first.');
  if (layoutNow?.version !== layout?.version) throw new Error('Someone changed the layout meanwhile. Look at this again first.');
  return version;
}

function SendForm({ title, action, ready, checks, submit, onClose, children }: { title: string; action: string; ready: boolean; checks: Check[]; submit: () => Promise<void>; onClose: () => void; children: ReactNode }) {
  const [seen, setSeen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const allowed = ready && !blocks(checks).length && (seen || !warns(checks).length);
  const onSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await submit();
    } catch (failure) {
      setError((failure as Error).message);
      setBusy(false);
    }
  };
  return (
    <Modal title={title} onClose={() => !busy && onClose()}>
      <form onSubmit={onSubmit}>
        {children}
        <CheckSummary checks={checks} seen={seen} onSeen={setSeen} />
        {error && <p className="error">{error}</p>}
        <div className="row modal-actions">
          <button type="button" disabled={busy} onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="primary" disabled={!allowed || busy}>
            {busy ? 'Working…' : action}
          </button>
        </div>
      </form>
    </Modal>
  );
}

export function PutOnSite(props: Props & { documents: CvDocument[]; rules: Rules }) {
  const { cv, documents, text, source, layout, checks, rules, onDone, onClose } = props;
  const ws = useWorkspace();
  const cvs = readCvs(ws.textOf(CVS_PATH));
  const versions = cvVersions(ws.schema, cvs);
  const pathOf = (version: string) => `public/${cvFile(cvs ?? {}, version, cvLabel(ws.schema, version))}`;
  const [role, setRole] = useState(versions.find((version) => pathOf(version) === cv.sitePath) ?? '');
  const [approved, setApproved] = useState('');
  const approvers = approversOf(text, rules);
  const path = role && pathOf(role);
  const holder = path ? onSite(documents, path) : undefined;
  const waiting = path ? ws.changeOf(path) : undefined;
  const edited = [cv, layout].filter((item) => item && ws.cvEdits.some((edit) => edit.id === item.id && edit.approvedAt === null && (edit.isCodeChanged || edit.files.length > 0))).map((item) => item!.name);

  const submit = async () => {
    const version = await settle(props);
    const row = await pinned({ id: cv.id, version }, layout);
    if (approved) await labelVersion(row.id, { approvedOn: approved });
    const { pdf } = await buildPdf(source);
    const layoutVersion = layout?.version ?? null;
    await keepPdf(cv.id, `${version}-${layoutVersion ?? 0}`, pdf);
    await putCv(ws, role, (to) => ws.putPdfOnSite(to, pdf, (base) => putOnSite(to, { id: cv.id, version, layoutVersion }, base)));
    onDone(`The PDF is in review now, in Changes. It replaces the ${cvTitle(path)} once it's approved and published.`);
  };

  return (
    <SendForm title="Put on the site" action="Ask for a review" ready={role !== ''} checks={checks} submit={submit} onClose={onClose}>
      <p>This makes the PDF of the CV as it is now, and asks for it to replace one on the site. Editing the CV later doesn't change that PDF.</p>
      <label className="field">
        <span>Which CV of the site</span>
        <select value={role} onChange={(event) => setRole(event.target.value)} required>
          <option value="" disabled>
            Choose one
          </option>
          {versions.map((version) => (
            <option key={version} value={version}>
              {cvLabel(ws.schema, version)}
            </option>
          ))}
        </select>
      </label>
      {holder && holder.id !== cv.id && <p className="hint">Once it's published, it replaces {holder.name}, which stays in the library.</p>}
      {waiting && <p className="warning">Another change to the {cvTitle(path)} is waiting in Changes. This one takes its place there.</p>}
      {edited.length > 0 && <p className="warning">{edited.join(' and ')} {edited.length === 1 ? 'has' : 'have'} edits nobody approved yet, and this PDF has them.</p>}
      {approvers.length > 0 && (
        <label className="field">
          <span>Date {approvers.join(' and ')} approved this text in writing</span>
          <input type="date" value={approved} onChange={(event) => setApproved(event.target.value)} />
          <small className="hint">Leave it empty if they haven't yet. The date stays with this version in the history.</small>
        </label>
      )}
    </SendForm>
  );
}

/** `source` is null for a letter that's only text. */
export function MarkSent(props: Omit<Props, 'source'> & { source: Source | null }) {
  const { cv, source, checks, onDone, onClose } = props;
  const noun = nounOf(cv);
  const [recipient, setRecipient] = useState('');
  const today = dayOf(new Date());
  const [day, setDay] = useState(today);
  /** Its job, when it goes there on a day of its own. Undefined until that's known. */
  const [job, setJob] = useState<Now | null | undefined>(cv.job ? undefined : null);
  const [error, setError] = useState<string | null>(null);
  const { job: id } = cv;
  const slot = slotOf(cv);
  useEffect(() => {
    if (!id) return;
    loadJobs([id]).then(
      (jobs) => {
        const found = jobs.get(id);
        setJob(found && canBeSentApart(found, slot) ? found : null);
      },
      (failure: Error) => setError(failure.message),
    );
  }, [id, slot]);

  const submit = async () => {
    const version = await settle(props);
    if (source) {
      // The packages first, so a sent CV always has what it needs to be drawn again.
      const { packages } = await buildPdf(source);
      for (const [name, bytes] of packages) await keepPackage(cv.id, name, bytes);
    }
    if (job) await markDocumentSent(cv.id, day);
    else await freezeCv(cv.id, version, recipient);
    // Built from what was frozen, so the kept PDF is always the kept text.
    if (source) await keepPdf(cv.id, 'sent', (await buildPdf(await sentSource((await loadCv(cv.id))!))).pdf);
    onDone(job ? `Locked as sent to ${job.company}. It's in what happened with that job.` : `Locked as sent${recipient.trim() ? ` to ${recipient.trim()}` : ''}. To reuse it, make a copy.`);
  };

  return (
    <SendForm title="Lock as sent" action="Lock it" ready={job !== undefined} checks={checks} submit={submit} onClose={onClose}>
      <p>For when you already sent this {noun}. It writes down who got it and keeps {source ? 'the text, the layout, the files and the PDF as they are' : 'the text as it is'} now, so you can always see what they have. It doesn't send anything, and it can't be undone. To change the {noun} later, make a copy.</p>
      {error && <p className="error">{error}</p>}
      {job ? (
        <>
          <label className="field">
            <span>Sent on</span>
            <input type="date" autoFocus required max={today} value={day} onChange={(event) => setDay(event.target.value)} />
          </label>
          {!job.is_applied && cv.purpose === 'email' && <p className="hint">If this email was the application itself, press "I sent it" on the job instead. That locks the email too.</p>}
        </>
      ) : (
        <label className="field">
          <span>Who got it</span>
          <input autoFocus value={recipient} onChange={(event) => setRecipient(event.target.value)} maxLength={200} placeholder="Company, job title" />
        </label>
      )}
    </SendForm>
  );
}
