/**
 * The settings of one picture or clip tag: which file, which side, its description and its
 * caption. Used by the popover over the preview and by "+ Picture or clip".
 */
import { withAttr, type Attr, type MediaBlock, type Side } from '../content/mdx.ts';
import { GAMES_DIR, SHARED } from '../content/paths.ts';
import { useWorkspace } from '../workspace.tsx';
import { useMediaUpload } from './useMediaUpload.ts';

/** Attribute helpers over a plain list, through the same withAttr the rest uses. */
export const attrOf = (attrs: Attr[], name: string) => attrs.find((attr) => attr.name === name)?.value;
export const setAttr = (attrs: Attr[], name: string, value: string | undefined) => withAttr({ kind: 'media', attrs, markdown: '' } satisfies MediaBlock, name, value).attrs;

const SIDES: { side: Side; label: string; help: string }[] = [
  { side: 'left', label: 'Left', help: 'Picture on the left, text on the right' },
  { side: 'right', label: 'Right', help: 'Picture on the right, text on the left' },
  { side: 'center', label: 'Alone', help: 'Picture on its own, centered' },
];

export function MediaFields({ slug, attrs, onChange }: { slug: string; attrs: Attr[]; onChange: (attrs: Attr[]) => void }) {
  const side = (attrOf(attrs, 'side') as Side | undefined) ?? 'left';
  const current = attrOf(attrs, 'image') ?? attrOf(attrs, 'video') ?? '';

  /** Points the tag at a picture or a clip, switching which attribute holds it, first in line. */
  const choose = (path: string) => {
    const rest = setAttr(setAttr(attrs, 'image', undefined), 'video', undefined);
    onChange([{ name: path.endsWith('.mp4') ? 'video' : 'image', value: path }, ...rest]);
  };

  return (
    <div className="media-fields">
      <MediaPicker slug={slug} value={current} onChoose={choose} />
      <div className="side-switch" role="radiogroup" aria-label="Where the picture sits">
        {SIDES.map((option) => (
          <button
            key={option.side}
            type="button"
            role="radio"
            aria-checked={side === option.side}
            title={option.help}
            className={side === option.side ? 'on' : ''}
            onClick={() => onChange(setAttr(attrs, 'side', option.side === 'left' ? undefined : option.side))}
          >
            <span className={`side-icon side-${option.side}`} aria-hidden="true">
              <i />
              <b />
            </span>
            {option.label}
          </button>
        ))}
      </div>
      <label className="field">
        <span>Description for screen readers (alt text)</span>
        <input value={attrOf(attrs, 'alt') ?? ''} onChange={(event) => onChange(setAttr(attrs, 'alt', event.target.value))} placeholder="What the picture shows, in a sentence" />
      </label>
      <label className="field">
        <span>Caption (optional, shown under it)</span>
        <input value={attrOf(attrs, 'caption') ?? ''} onChange={(event) => onChange(setAttr(attrs, 'caption', event.target.value || undefined))} />
      </label>
    </div>
  );
}

/** A picture or clip from the game's folder or the shared one, or a new one uploaded into the game's. */
function MediaPicker({ slug, value, onChoose }: { slug: string; value: string; onChoose: (path: string) => void }) {
  const { mediaIn, exists } = useWorkspace();
  const { busy, errors, send } = useMediaUpload(slug);
  const shared = mediaIn(SHARED);
  const choices = [...new Set([...mediaIn(slug), ...(value && !shared.includes(value) ? [value] : [])])];
  const option = (path: string, name: string) => (
    <option key={path} value={path}>
      {name}
      {exists(`${GAMES_DIR}/${path}`) ? '' : ' (missing)'}
    </option>
  );

  const onFiles = async (files: File[]) => {
    const [path] = await send(files);
    if (path) onChoose(path);
  };

  return (
    <>
      <div className="media-pick">
        <label className="field">
          <span>{value.endsWith('.mp4') ? 'Clip' : 'Picture'}</span>
          <select value={value} onChange={(event) => onChoose(event.target.value)}>
            <option value="">Choose one…</option>
            {choices.map((path) => option(path, path.startsWith(`${slug}/`) ? path.slice(slug.length + 1) : path))}
            {shared.length > 0 && <optgroup label="Shared">{shared.map((path) => option(path, path.slice(SHARED.length + 1)))}</optgroup>}
          </select>
        </label>
        <label className="upload">
          <input type="file" accept="image/*,video/mp4" disabled={Boolean(busy)} onChange={(event) => onFiles([...(event.target.files ?? [])])} />
          <span>{busy ?? 'Upload new…'}</span>
        </label>
      </div>
      {errors.map((error) => (
        <p key={error} className="error">
          {error}
        </p>
      ))}
    </>
  );
}
