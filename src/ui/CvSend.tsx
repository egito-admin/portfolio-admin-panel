/**
 * The two ways a CV leaves the panel. Putting it on the site saves its PDF as a change,
 * which is reviewed and published like every other. Locking it as sent keeps the PDF an
 * employer got, and the CV never changes again. Both need every check that blocks to pass.
 */
import { useState, type FormEvent, type ReactNode } from 'react';
import { mentions } from '../content/avoid.ts';
import { cvLabel, cvVersions, putCv, readCvs } from '../content/cvs.ts';
import { CVS_PATH } from '../content/paths.ts';
import { changeCv, freezeCv, keepPackage, keepPdf, labelVersion, loadCv, loadVersions, sentSource, type CvDocument } from '../cv/api.ts';
import { blocks, warns, type Check, type Rules } from '../cv/checks.ts';
import type { Source } from '../cv/files.ts';
import { buildPdf } from '../cv/typst.ts';
import { useWorkspace } from '../workspace.tsx';
import { Modal } from './Modal.tsx';

interface Props {
  cv: CvDocument;
  documents: CvDocument[];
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
          {check.label}: {check.found.map((item) => `${item.message}${item.line ? ` (line ${item.line})` : ''}`).join(', ')}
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
  if (now?.content !== text || now.version !== version) throw new Error('Someone changed this CV meanwhile. Look at it again first.');
  if (layoutNow?.version !== layout?.version) throw new Error('Someone changed the layout meanwhile. Look at the CV again first.');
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

export function PutOnSite(props: Props & { rules: Rules }) {
  const { cv, documents, text, source, layout, checks, rules, onDone, onClose } = props;
  const ws = useWorkspace();
  const versions = cvVersions(ws.schema, readCvs(ws.textOf(CVS_PATH)));
  const [role, setRole] = useState(cv.siteRole ?? '');
  const [approved, setApproved] = useState('');
  const approvers = rules.companies.filter((company) => company.approves && mentions(text, company)).map(({ name }) => name);
  const holder = documents.find((other) => other.siteRole === role && other.id !== cv.id);

  const submit = async () => {
    const version = await settle(props);
    if (approved) {
      const row = (await loadVersions(cv.id)).find((item) => item.number === version);
      if (!row) throw new Error('Someone changed this CV meanwhile. Look at it again first.');
      await labelVersion(row.id, { approvedOn: approved });
    }
    const { pdf } = await buildPdf(source);
    await keepPdf(cv.id, `${version}-${layout?.version ?? 0}`, pdf);
    await putCv(ws, role, pdf);
    if (holder) await changeCv(holder.id, { siteRole: null, siteVersion: null, siteLayoutVersion: null });
    await changeCv(cv.id, { siteRole: role, siteVersion: version, siteLayoutVersion: layout?.version ?? null });
    onDone(`Saved as the ${cvLabel(ws.schema, role)} CV. It's in Changes now, and reaches the site once it's published from there.`);
  };

  return (
    <SendForm title="Put on the site" action="Save it as a change" ready={role !== ''} checks={checks} submit={submit} onClose={onClose}>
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
      {holder && <p className="hint">It replaces {holder.name}, which stays in the library.</p>}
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

export function MarkSent(props: Props) {
  const { cv, source, checks, onDone, onClose } = props;
  const [recipient, setRecipient] = useState('');

  const submit = async () => {
    const version = await settle(props);
    // The packages first, so a sent CV always has what it needs to be drawn again.
    const { packages } = await buildPdf(source);
    for (const [name, bytes] of packages) await keepPackage(cv.id, name, bytes);
    await freezeCv(cv.id, version, recipient);
    // Built from what was frozen, so the kept PDF is always the kept text.
    await keepPdf(cv.id, 'sent', (await buildPdf(await sentSource((await loadCv(cv.id))!))).pdf);
    onDone(`Locked as sent${recipient.trim() ? ` to ${recipient.trim()}` : ''}. To reuse it, make a copy.`);
  };

  return (
    <SendForm title="Lock as sent" action="Lock it" ready checks={checks} submit={submit} onClose={onClose}>
      <p>For a CV you already sent to a company. It writes down who got it and keeps the text, the layout, the files and the PDF as they are now, so you can always see what that company has. It doesn't send anything, and it can't be undone. To change the CV later, make a copy.</p>
      <label className="field">
        <span>Who got it</span>
        <input autoFocus value={recipient} onChange={(event) => setRecipient(event.target.value)} maxLength={200} placeholder="Company, job title" />
      </label>
    </SendForm>
  );
}
