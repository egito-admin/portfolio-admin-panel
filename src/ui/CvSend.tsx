/**
 * The ways a CV or a cover letter leaves the panel. Putting it on the site makes its PDF and asks for that
 * to replace one the site has, which is a change reviewed and published like every other. It
 * stays that PDF whatever happens to the CV later. Locking it as sent keeps the PDF an
 * employer got, and it never changes again. A letter that's only text has no PDF to keep. Both need every check that blocks to pass.
 */
import { useState, type FormEvent, type ReactNode } from 'react';
import { mentions } from '../content/avoid.ts';
import { cvFile, cvLabel, cvTitle, cvVersions, putCv, readCvs } from '../content/cvs.ts';
import { CVS_PATH } from '../content/paths.ts';
import { freezeCv, keepPackage, keepPdf, labelVersion, loadCv, loadVersions, pinVersions, sentSource, type CvDocument } from '../cv/api.ts';
import { blocks, warns, type Check, type Rules } from '../cv/checks.ts';
import type { Source } from '../cv/files.ts';
import { nounOf } from '../cv/library.ts';
import { onSite } from '../cv/site.ts';
import { buildPdf } from '../cv/typst.ts';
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
  const approvers = rules.companies.filter((company) => company.approves && mentions(text, company)).map(({ name }) => name);
  const path = role && pathOf(role);
  const holder = path ? onSite(documents, path) : undefined;
  const waiting = path ? ws.changeOf(path) : undefined;
  const edited = [cv, layout].filter((item) => item && ws.cvEdits.some((edit) => edit.id === item.id && edit.approvedAt === null && (edit.isCodeChanged || edit.files.length > 0))).map((item) => item!.name);

  const submit = async () => {
    const version = await settle(props);
    // What the PDF is made from stays in the history, whatever anyone types while it's being made.
    const from = [{ id: cv.id, version }, ...(layout ? [{ id: layout.id, version: layout.version }] : [])];
    await pinVersions(from);
    const [row, ...rest] = await Promise.all(from.map(async (item) => (await loadVersions(item.id)).find(({ number }) => number === item.version)));
    if (!row || rest.includes(undefined)) throw new Error('Someone changed this CV meanwhile. Look at it again first.');
    if (approved) await labelVersion(row.id, { approvedOn: approved });
    const { pdf } = await buildPdf(source);
    const layoutVersion = layout?.version ?? null;
    await keepPdf(cv.id, `${version}-${layoutVersion ?? 0}`, pdf);
    await putCv(ws, role, (to) => ws.putPdfOnSite(to, pdf, { id: cv.id, version, layoutVersion }));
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

  const submit = async () => {
    const version = await settle(props);
    if (source) {
      // The packages first, so a sent CV always has what it needs to be drawn again.
      const { packages } = await buildPdf(source);
      for (const [name, bytes] of packages) await keepPackage(cv.id, name, bytes);
    }
    await freezeCv(cv.id, version, recipient);
    // Built from what was frozen, so the kept PDF is always the kept text.
    if (source) await keepPdf(cv.id, 'sent', (await buildPdf(await sentSource((await loadCv(cv.id))!))).pdf);
    onDone(`Locked as sent${recipient.trim() ? ` to ${recipient.trim()}` : ''}. To reuse it, make a copy.`);
  };

  return (
    <SendForm title="Lock as sent" action="Lock it" ready checks={checks} submit={submit} onClose={onClose}>
      <p>For a {noun} you already sent to a company. It writes down who got it and keeps {source ? 'the text, the layout, the files and the PDF as they are' : 'the text as it is'} now, so you can always see what that company has. It doesn't send anything, and it can't be undone. To change the {noun} later, make a copy.</p>
      <label className="field">
        <span>Who got it</span>
        <input autoFocus value={recipient} onChange={(event) => setRecipient(event.target.value)} maxLength={200} placeholder="Company, job title" />
      </label>
    </SendForm>
  );
}
