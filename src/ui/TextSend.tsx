/** The two ways a message that's ready gets to Claude: copied, or typed in a new chat. */
import { textLink } from '../content/claude.ts';
import { APP_LABEL, useAppHere, type SendBy } from './ClaudeSend.tsx';

export function TextSend({ text, isSent, onSent, onError }: { text: string; isSent: boolean; onSent: (by: SendBy) => void; onError: (message: string) => void }) {
  const app = useAppHere();
  const copy = () => navigator.clipboard.writeText(text).then(() => onSent('copy'), () => onError('The browser blocked copying. The other button works without it.'));
  return (
    <div className="row claude-send">
      <button type="button" className={isSent ? '' : 'primary'} title="To paste in a chat yourself, in any of Claude's apps" onClick={() => void copy()}>
        Copy
      </button>
      <a className="button" href={textLink(app, text)} target={app === 'web' ? '_blank' : undefined} rel="noreferrer" title="Opens a new chat with the message typed in" onClick={() => onSent('open')}>
        {APP_LABEL[app]}
      </a>
    </div>
  );
}
