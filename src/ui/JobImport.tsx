/** Bringing in the spreadsheet the applications were kept in before. Every row shows before any of it is saved, and it's all saved or none. */
import { useState } from 'react';
import { isSentRow, readSheet, rowToSave, SHEET_STAGES, whoOf, type ReadRow, type Who } from '../jobs/sheet.ts';
import { STAGES } from '../jobs/stages.ts';
import type { Job } from '../jobs/stats.ts';
import { dayOf, shortDay } from '../jobs/track.ts';
import { importRows } from '../jobs/tracker.ts';
import { usePeople } from '../people.ts';
import type { Act } from './JobTracker.tsx';
import { Modal } from './Modal.tsx';
import { lookOf } from './Stage.tsx';
import { Switch } from './Switch.tsx';

/** A row with what someone picked for it. */
interface Row extends ReadRow {
  isIn: boolean;
  /** Null is what the sheet says. */
  who: Who | null;
}
const SKIPPED = { twice: 'Twice in the file', here: 'In the panel already' };

export function ImportSheet({ jobs, onAct, onClose }: { jobs: Job[]; onAct: Act; onClose: () => void }) {
  const helpers = usePeople().filter(({ role }) => role === 'admin');
  const [picked, setHelper] = useState<string | null>(null);
  const helper = picked ?? helpers[0]?.userId ?? null;
  const helperName = helpers.find(({ userId }) => userId === helper)?.displayName || 'Someone';
  const [rows, setRows] = useState<Row[] | null>(null);
  const [isExpiredSent, setIsExpiredSent] = useState(false);
  const [isBusy, setIsBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const today = dayOf(new Date());

  const read = async (file: File | undefined) => {
    if (!file) return;
    setError(null);
    try {
      setRows(readSheet(await file.text(), jobs).map((row) => ({ ...row, isIn: row.skip === null && !!row.company && !!row.title, who: null })));
    } catch (failure) {
      setError((failure as Error).message);
    }
  };
  const change = (line: number, part: Partial<Row>) => setRows(rows!.map((row) => (row.line === line ? { ...row, ...part } : row)));
  const isWhole = ({ company, title }: Row) => !!company.trim() && !!title.trim();
  const chosen = (rows ?? []).filter((row) => row.isIn && isWhole(row));
  const whoIn = (row: Row): Who => row.who ?? whoOf(row, helper, isExpiredSent);
  const owed = chosen.filter((row) => whoIn(row) === 'owed').length;
  const save = async () => {
    setIsBusy(true);
    setError(null);
    try {
      await importRows(chosen.map((row) => {
        const { isIn: _, who: __, ...read } = row;
        return rowToSave(read, whoIn(row), helper, isExpiredSent);
      }));
      onClose();
      await onAct(async () => {}, { words: `${chosen.length} came from the spreadsheet` });
    } catch (failure) {
      setError((failure as Error).message);
      setIsBusy(false);
    }
  };

  if (!rows) {
    return (
      <Modal title="Import the spreadsheet" onClose={onClose}>
        <p>In Google Sheets, open the tab with the applications, then File, Download, CSV. Pick that file here.</p>
        <p className="hint">You see every row before anything is saved. The file stays on this computer, and the search won't offer those jobs again.</p>
        {error && <p className="error">{error}</p>}
        <div className="row modal-actions">
          <button type="button" onClick={onClose}>
            Cancel
          </button>
          <label className="button primary">
            Pick the file
            <input type="file" accept=".csv,text/csv" hidden onChange={(event) => void read(event.target.files?.[0])} />
          </label>
        </div>
      </Modal>
    );
  }
  return (
    <Modal title="Import the spreadsheet" wide onClose={isBusy ? undefined : onClose}>
      <p>
        {rows.length} {rows.length === 1 ? 'row' : 'rows'} in the file. {chosen.length} come in, {chosen.filter((row) => isSentRow(row, isExpiredSent)).length} of them as sent.
        {helper && ` ${helperName} isn't paid yet for ${owed}.`}
      </p>
      <div className="import-options">
        {helpers.length > 1 && (
          <label className="field inline">
            <span>Who helped</span>
            <select value={helper ?? ''} onChange={(event) => setHelper(event.target.value)}>
              {helpers.map(({ userId, displayName }) => (
                <option key={userId} value={userId}>
                  {displayName}
                </option>
              ))}
            </select>
          </label>
        )}
        <Switch label="The expired ones without a date were sent too" isOn={isExpiredSent} onChange={setIsExpiredSent} />
      </div>
      <div className="import-rows">
        <table>
          <thead>
            <tr>
              <th aria-label="Bring it in" />
              <th>Job</th>
              <th>Company</th>
              <th>Stage</th>
              <th>Sent</th>
              {helper && <th>Who did it</th>}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => {
              const isSent = isSentRow(row, isExpiredSent);
              const name = row.title || `Row ${row.line}`;
              return (
                <tr key={row.line} className={row.isIn && isWhole(row) ? '' : 'off'}>
                  <td>
                    <input type="checkbox" className="tick" aria-label={`Bring in ${name}`} disabled={row.skip === 'here' || !isWhole(row)} checked={row.isIn && isWhole(row)} onChange={(event) => change(row.line, { isIn: event.target.checked })} />
                  </td>
                  {(['title', 'company'] as const).map((field) => (
                    <td key={field}>
                      <input aria-label={`${field === 'title' ? 'Job' : 'Company'} in row ${row.line}`} placeholder={field === 'title' ? 'Which job?' : 'Which company?'} maxLength={field === 'title' ? 200 : 120} value={row[field]} onChange={(event) => change(row.line, { [field]: event.target.value, isIn: row.skip === null })} />
                      {field === 'title' && row.skip && <span className="badge warn">{SKIPPED[row.skip]}</span>}
                      {field === 'title' && row.job && <span className="badge info">Updates the one in the panel</span>}
                    </td>
                  ))}
                  <td>
                    <span className={`import-stage ${lookOf(STAGES[row.status]?.look ?? 'lost')}`}>
                      <i className="stage-dot" />
                      <select aria-label={`Stage of ${name}`} value={row.status} onChange={(event) => change(row.line, { status: event.target.value })}>
                        {Object.entries(SHEET_STAGES)
                          .filter(([stage]) => !row.sent_on || (stage !== 'ready' && stage !== 'skipped'))
                          .map(([stage, label]) => (
                            <option key={stage} value={stage}>
                              {label}
                            </option>
                          ))}
                      </select>
                    </span>
                  </td>
                  <td>{!isSent ? <span className="none">Not sent</span> : row.sent_on ? shortDay(row.sent_on, today) : <span className="none">No date</span>}</td>
                  {helper && (
                    <td>
                      <select aria-label={`Who did ${name}`} value={whoIn(row)} onChange={(event) => change(row.line, { who: event.target.value as Who })}>
                        <option value="mine">Nobody to pay</option>
                        <option value="owed">{helperName}, not paid</option>
                        <option value="paid">{helperName}, paid</option>
                      </select>
                    </td>
                  )}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {error && <p className="error">{error}</p>}
      <div className="row modal-actions">
        <button type="button" className="aside" disabled={isBusy} onClick={() => setRows(null)}>
          Pick another file
        </button>
        <button type="button" disabled={isBusy} onClick={onClose}>
          Cancel
        </button>
        <button type="button" className="primary" disabled={isBusy || !chosen.length} onClick={() => void save()}>
          {isBusy ? 'Importing…' : `Import ${chosen.length}`}
        </button>
      </div>
    </Modal>
  );
}
