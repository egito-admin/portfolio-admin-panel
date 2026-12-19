/**
 * A game's post over the mock, drawn the way the editor's preview draws it, with the saved
 * changes. The site's own dialog and game pages only have the post as it was built, so the
 * bridge sends the click here instead (site:open). The write-up stays in a frame that
 * can't run scripts (Preview.tsx), since its Markdown can carry HTML.
 */
import { useEffect, useMemo, useRef } from 'react';
import { pageTitle, titleLines } from '../content/mdx.ts';
import { headerModel } from '../content/gameHeader.ts';
import { pagePath } from '../content/paths.ts';
import { useWorkspace } from '../workspace.tsx';
import { drawnFrom } from './Compare.tsx';
import { GameFooter, GameHeader, useShadowCss } from './GameHeader.tsx';
import { Preview } from './Preview.tsx';
import { useNarrow } from './useNarrow.ts';

export function GameDialog({ slug, onClose, onEdit }: { slug: string; onClose: () => void; onEdit: () => void }) {
  const ws = useWorkspace();
  const dialog = useRef<HTMLDialogElement>(null);
  const narrow = useNarrow();
  const drawn = useMemo(() => drawnFrom(ws, slug), [ws, slug]);
  const shadow = useShadowCss(drawn?.theme ?? '');
  const title = titleLines(pageTitle(ws.textOf(pagePath(slug))) ?? slug).join(' ');

  // The dialog is open while it's on the page: every way out calls onClose, which takes it
  // off. Esc is its cancel event, stopped so the browser doesn't close it on its own.
  useEffect(() => {
    if (!dialog.current?.open) dialog.current?.showModal();
  }, []);

  return (
    <dialog
      ref={dialog}
      className="game-dialog"
      aria-label={title}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      // A click on the dialog itself, outside its card, closes it, as on the site.
      onClick={(event) => event.target === dialog.current && onClose()}
    >
      <div className="game-dialog-card">
        <header>
          <strong>{title}</strong>
          <small>With the saved changes</small>
          <span className="compare-spacer" />
          <button type="button" className="primary small" onClick={onEdit}>
            Edit
          </button>
          <button type="button" className="small" onClick={onClose}>
            Close
          </button>
        </header>
        {drawn ? (
          <Preview
            blocks={drawn.blocks}
            sections={ws.schema?.workSections ?? []}
            highlight={typeof drawn.fields.highlight === 'string' && /^#[0-9a-f]{6}$/i.test(drawn.fields.highlight) ? drawn.fields.highlight : undefined}
            initialMode={narrow ? 'phone' : 'desktop'}
            around={(width) => {
              const model = headerModel(drawn.fields, ws.schema, drawn.background);
              return { above: <GameHeader model={model} slug={slug} phone={width === 'phone'} css={shadow} />, below: <GameFooter model={model} css={shadow} /> };
            }}
          />
        ) : (
          <p className="compare-empty">This game has no page, so there's nothing to show.</p>
        )}
      </div>
    </dialog>
  );
}
