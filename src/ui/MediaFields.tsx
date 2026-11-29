/**
 * The settings of one picture or clip tag: which file, which side, its description and its
 * caption. Used by the popover over the preview and by "+ Picture or clip".
 */
import { useState } from 'react';
import { MAX_CLIP_BYTES } from '../config.ts';
import { toWebp } from '../content/images.ts';
import { withAttr, type Attr, type MediaBlock, type Side } from '../content/mdx.ts';
import { GAMES_DIR, mediaFileName, mediaPath } from '../content/paths.ts';
import { useWorkspace } from '../workspace.tsx';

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

/** A picture or clip from the game's folder, or a new one uploaded into it. */
function MediaPicker({ slug, value, onChoose }: { slug: string; value: string; onChoose: (path: string) => void }) {
  const { mediaIn, upload, exists } = useWorkspace();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const choices = [...new Set([...mediaIn(slug), ...(value ? [value] : [])])];

  /** A free file name in the game's folder: "lobby.webp", then "lobby-2.webp"... */
  const freeName = (name: string) => {
    let candidate = name;
    for (let n = 2; exists(mediaPath(slug, candidate)); n++) candidate = name.replace(/(\.\w+)$/, `-${n}$1`);
    return candidate;
  };

  const onFile = async (file: File | undefined) => {
    if (!file) return;
    setError(null);
    try {
      if (file.type.startsWith('video/')) {
        if (file.type !== 'video/mp4') throw new Error('Clips have to be MP4.');
        if (file.size > MAX_CLIP_BYTES) throw new Error(`That clip is ${(file.size / 1048576).toFixed(1)} MB. Clips go up to ${MAX_CLIP_BYTES / 1048576} MB, so convert it smaller first (npm run preview:make in the portfolio).`);
        const name = freeName(mediaFileName(file.name, 'mp4'));
        setBusy('Uploading the clip…');
        await upload(mediaPath(slug, name), file, 'video/mp4');
        onChoose(`${slug}/${name}`);
      } else if (file.type.startsWith('image/')) {
        setBusy('Converting the picture…');
        const webp = await toWebp(file);
        const name = freeName(mediaFileName(file.name, 'webp'));
        setBusy('Uploading the picture…');
        await upload(mediaPath(slug, name), webp, 'image/webp');
        onChoose(`${slug}/${name}`);
      } else throw new Error('Choose a picture or an MP4 clip.');
    } catch (failure) {
      setError((failure as Error).message);
    } finally {
      setBusy(null);
    }
  };

  return (
    <>
      <div className="media-pick">
        <label className="field">
          <span>{value.endsWith('.mp4') ? 'Clip' : 'Picture'}</span>
          <select value={value} onChange={(event) => onChoose(event.target.value)}>
            <option value="">Choose one…</option>
            {choices.map((path) => (
              <option key={path} value={path}>
                {path.startsWith(`${slug}/`) ? path.slice(slug.length + 1) : path}
                {exists(`${GAMES_DIR}/${path}`) ? '' : ' (missing)'}
              </option>
            ))}
          </select>
        </label>
        <label className="upload">
          <input type="file" accept="image/*,video/mp4" disabled={Boolean(busy)} onChange={(event) => onFile(event.target.files?.[0])} />
          <span>{busy ?? 'Upload new…'}</span>
        </label>
      </div>
      {error && <p className="error">{error}</p>}
    </>
  );
}
