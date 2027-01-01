/**
 * Has the person's own Claude put an email in Outlook as a draft, through its Microsoft 365 connector. It never
 * sends it. That connector can't attach files (its outlook_create_draft only takes who it's to, a subject and a body), so
 * those are downloaded here to drop in the draft.
 */
import { useState } from 'react';
import { faDownload } from '@fortawesome/free-solid-svg-icons/faDownload';
import { CONNECTOR_NAME, OUTLOOK_NAME } from '../config.ts';
import { outlookText } from '../content/claude.ts';
import { download } from '../cv/download.ts';
import type { Attached } from '../cv/email.ts';
import { readyPdf } from '../cv/ready.ts';
import { AppSwitch, ClaudeFrame } from './ClaudeFrame.tsx';
import type { SendBy } from './ClaudeSend.tsx';
import { Icon } from './Sidebar.tsx';
import { TextSend } from './TextSend.tsx';

export function OutlookDraft({ id, name, files, onClose }: { id: string; name: string; /** What's attached to it that's still in the library. */ files: Attached[]; onClose: () => void }) {
  const [sent, setSent] = useState<SendBy | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isMaking, setIsMaking] = useState(false);
  const save = async () => {
    setIsMaking(true);
    setError(null);
    try {
      for (const file of files) {
        const { name, pdf } = await readyPdf(file.id);
        download(name, pdf, 'application/pdf');
      }
    } catch (failure) {
      setError((failure as Error).message);
    }
    setIsMaking(false);
  };
  return (
    <ClaudeFrame id="outlook-box" title="New email in Outlook" label={`Put ${name} in Outlook with Claude`} isShort onClose={onClose}>
      {sent && (
        <p>
          <strong>{sent === 'copy' ? 'Now paste it in Claude and send it.' : 'Now press send in Claude.'}</strong>
        </p>
      )}
      <p>Claude puts this email in your Outlook drafts, with who it's to, its subject and its text. It doesn't send it. You read it there and send it yourself.</p>
      {files.length > 0 && (
        <>
          <p>Claude's Outlook connector can't attach files, so add {files.length === 1 ? 'the PDF' : `the ${files.length} PDFs`} to the draft yourself.</p>
          <div className="row">
            <button type="button" className="with-icon" disabled={isMaking} onClick={() => void save()}>
              <Icon of={faDownload} />
              {isMaking ? 'Making it…' : files.length === 1 ? 'Download the PDF' : 'Download the PDFs'}
            </button>
          </div>
        </>
      )}
      {error && <p className="error">{error}</p>}
      <TextSend text={outlookText(id)} isSent={sent !== null} onSent={(by) => (setSent(by), setError(null))} onError={setError} />
      <p className="hint">It needs both the {CONNECTOR_NAME} and the {OUTLOOK_NAME} connectors in your Claude account.</p>
      <div className="row claude-foot">
        <AppSwitch onError={setError} />
      </div>
    </ClaudeFrame>
  );
}
