/**
 * Adding files to a request to Claude, from the computer, the clipboard or the portfolio's media.
 * The box where a request is written uses it (ClaudeButton.tsx), and so does the page of one that
 * started in a chat (ClaudePage.tsx), since what's sent only in the chat never gets to the panel.
 */
import { useCallback, useMemo, useRef, useState, type ClipboardEvent, type DragEvent, type ReactNode } from 'react';
import { mediaReference, readAttachment } from '../attachments.ts';
import { isInPortfolio, type SentFile } from '../content/claude.ts';
import { inGames } from '../content/paths.ts';
import { onComputer } from './ClaudeSend.tsx';
import { MediaChooser } from './MediaChooser.tsx';
import { Menu } from './Menu.tsx';
import { Popover } from './Popover.tsx';
import { useFindUrl } from './useMediaUrl.ts';
import { useNarrow } from './useNarrow.ts';

type Named = Pick<SentFile, 'name' | 'type'>;

interface Options<File extends Named> {
  files: File[];
  most: number;
  /** The open game, whose media comes first. */
  game?: string;
  add: (file: SentFile) => Promise<void> | void;
  /** Left out where Claude can have looked at it already. */
  takeOut?: (file: File) => void;
  /** Nothing can be added now. */
  isOff?: boolean;
}

export interface Attachments {
  busy: boolean;
  error: string | null;
  /** Files are being dragged over it. */
  isOver: boolean;
  list: ReactNode;
  button: ReactNode;
  /** What opens from the button. */
  popups: ReactNode;
  drop: { onDragOver: (event: DragEvent) => void; onDragLeave: (event: DragEvent) => void; onDrop: (event: DragEvent) => void };
  onPaste: (event: ClipboardEvent) => void;
}

export function useAttachments<File extends Named>({ files, most, game, add, takeOut, isOff = false }: Options<File>): Attachments {
  const narrow = useNarrow();
  const findUrl = useFindUrl();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isOver, setIsOver] = useState(false);
  const chooser = useRef<HTMLInputElement>(null);
  /** What's open next to the button, which is at `by`: where a file can come from, or the portfolio's media. */
  const [attaching, setAttaching] = useState<{ step: 'where' | 'portfolio'; by: DOMRect } | null>(null);
  const close = useCallback(() => setAttaching(null), []);
  const at = useMemo(() => attaching && { x: attaching.by.left, y: attaching.by.bottom + 4 }, [attaching]);
  const isFull = files.length >= most;
  const full = `Only ${most} files fit in a request.`;

  /** Reads and adds them one after the other. One that fails doesn't stop the rest. */
  const work = async (reads: (() => Promise<SentFile>)[]) => {
    if (!reads.length || busy || isOff) return;
    setBusy(true);
    setError(null);
    const failed: string[] = [];
    let count = files.length;
    for (const read of reads) {
      if (count >= most) {
        failed.push(full);
        break;
      }
      try {
        await add(await read());
        count += 1;
      } catch (failure) {
        failed.push((failure as Error).message);
      }
    }
    setError(failed.join(' ') || null);
    setBusy(false);
  };
  const addFiles = (chosen: globalThis.File[], name?: string) => work(chosen.map((file) => () => readAttachment(file, name)));

  /** Adds a reference to one of the portfolio's own files, or takes it out. */
  const toggleMedia = (path: string) => {
    if (busy) return;
    const there = files.find((file) => isInPortfolio(file) && file.name === inGames(path));
    if (there) takeOut?.(there);
    else void work([async () => mediaReference(path, await findUrl(path))]);
  };

  return {
    busy,
    error,
    isOver,
    drop: {
      onDragOver: (event) => {
        if (isOff || !event.dataTransfer.types.includes('Files')) return;
        event.preventDefault();
        setIsOver(true);
      },
      onDragLeave: (event) => !event.currentTarget.contains(event.relatedTarget as Node | null) && setIsOver(false),
      onDrop: (event) => {
        setIsOver(false);
        if (isOff || !event.dataTransfer.files.length) return;
        event.preventDefault();
        void addFiles([...event.dataTransfer.files]);
      },
    },
    onPaste: (event) => {
      const images = [...event.clipboardData.files].filter((file) => file.type.startsWith('image/'));
      // Words copied from Word or a page can come with a picture of themselves.
      if (!images.length || event.clipboardData.types.includes('text/plain')) return;
      event.preventDefault();
      void addFiles(images, 'Pasted image');
    },
    list: files.length > 0 && (
      <ul className="claude-files" aria-label="Attachments">
        {files.map((file, index) => (
          <li key={index}>
            <span title={file.name}>{file.name}</span>
            {takeOut && (
              <button type="button" className="ghost small" aria-label={`Take out ${file.name}`} title="Take it out" onClick={() => takeOut(file)}>
                ✕
              </button>
            )}
          </li>
        ))}
      </ul>
    ),
    button: (
      <>
        <button type="button" className="small" disabled={busy || isOff || isFull} aria-haspopup="menu" title="Files for Claude to look at, or to add to the site. You can also paste an image here, or drop files." onClick={(event) => setAttaching({ step: 'where', by: event.currentTarget.getBoundingClientRect() })}>
          {busy ? 'Adding…' : '+ Attach a file'}
        </button>
        <input
          ref={chooser}
          type="file"
          multiple
          hidden
          onChange={(event) => {
            void addFiles([...event.target.files!]);
            event.target.value = '';
          }}
        />
      </>
    ),
    popups: !isOff && (
      <>
        {attaching?.step === 'where' && (
          <Menu
            label="Where the file is"
            at={at!}
            items={[
              { label: onComputer() ? 'From your PC' : 'From your phone', run: () => chooser.current!.click() },
              { label: 'From the portfolio', run: () => setAttaching({ ...attaching, step: 'portfolio' }) },
            ]}
            onClose={close}
          />
        )}
        {attaching?.step === 'portfolio' && (
          <Popover title="From the portfolio" anchor={attaching.by} sheet={narrow} onClose={close}>
            <MediaChooser game={game} chosen={files.filter(isInPortfolio).map((file) => file.name)} isFull={isFull} onToggle={toggleMedia} />
            {error ? <p className="error">{error}</p> : <p className="hint">{isFull ? full : 'Claude gets the path of each one you press, and sees the pictures. It can\'t watch clips.'}</p>}
          </Popover>
        )}
      </>
    ),
  };
}
