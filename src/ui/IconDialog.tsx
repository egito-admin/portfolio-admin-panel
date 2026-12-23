/**
 * Your own icon: a picture from your computer or from Media, and the part of it to use. It's
 * saved as a small square, so the picture it came from can change or go away.
 */
import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { setMyIcon } from '../api.ts';
import { inside, middleOf, MOST_ZOOM, sideOf, type Crop } from '../content/crop.ts';
import { iconOf } from '../content/images.ts';
import { mediaLibrary } from '../content/media.ts';
import { readPeople, usePeople } from '../people.ts';
import { useWorkspace } from '../workspace.tsx';
import { Avatar } from './Avatar.tsx';
import { Modal } from './Modal.tsx';
import { useFindUrl, useMediaUrl } from './useMediaUrl.ts';

const PICTURE = /\.(?:webp|png|jpe?g|svg)$/;

/** Opens a picture. It's read whole first, since the browser won't cut out of one that's on another site. */
async function open(picture: Blob): Promise<HTMLImageElement> {
  const image = new Image();
  image.src = URL.createObjectURL(picture);
  try {
    await image.decode();
  } catch {
    URL.revokeObjectURL(image.src);
    throw new Error("This file can't be opened as a picture.");
  }
  return image;
}

export function IconDialog({ user, onClose }: { user: string; onClose: () => void }) {
  const [image, setImage] = useState<HTMLImageElement | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const has = Boolean(usePeople().find((person) => person.userId === user)?.icon);
  const find = useFindUrl();
  useEffect(() => () => void (image && URL.revokeObjectURL(image.src)), [image]);

  const run = async (work: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await work();
    } catch (failure) {
      setError((failure as Error).message);
    }
    setBusy(false);
  };
  const save = (icon: string | null) =>
    run(async () => {
      await setMyIcon(icon);
      await readPeople();
      onClose();
    });
  const pick = (path: string) =>
    run(async () => {
      const url = await find(path);
      const response = url ? await fetch(url) : null;
      if (!response?.ok) throw new Error("That picture couldn't be read. Try again in a moment.");
      const blob = await response.blob();
      // GitHub sends every file without saying what it is, and an SVG only opens when it says so.
      setImage(await open(path.endsWith('.svg') ? new Blob([blob], { type: 'image/svg+xml' }) : blob));
    });

  return (
    <Modal title="Your icon" onClose={onClose}>
      {error && <p className="error">{error}</p>}
      {image ? (
        <Cropper image={image} busy={busy} onBack={() => setImage(null)} onSave={(crop) => run(async () => save(await iconOf(image, crop)))} />
      ) : (
        <>
          <div className="icon-now">
            <Avatar user={user} />
            <label className="upload">
              <input
                type="file"
                accept="image/*"
                aria-label="Upload a picture"
                disabled={busy}
                onChange={(event) => {
                  const [file] = event.target.files!;
                  if (file) run(async () => setImage(await open(file)));
                }}
              />
              <span>Upload a picture…</span>
            </label>
            {has && (
              <button type="button" disabled={busy} onClick={() => save(null)}>
                Remove
              </button>
            )}
          </div>
          <MediaPictures busy={busy} onPick={pick} />
          <div className="row modal-actions">
            <button type="button" onClick={onClose}>
              Close
            </button>
          </div>
        </>
      )}
    </Modal>
  );
}

/** Every picture in Media, to pick one. */
function MediaPictures({ busy, onPick }: { busy: boolean; onPick: (path: string) => void }) {
  const { content, changes, schema } = useWorkspace();
  const [search, setSearch] = useState('');
  const paths = useMemo(() => {
    const games = content ? mediaLibrary(content, changes).filter((file) => file.waiting !== 'deleted') : [];
    return [...games, ...(schema?.media ?? [])].map((file) => file.path).filter((path) => PICTURE.test(path));
  }, [content, changes, schema]);
  const shown = paths.filter((path) => path.toLowerCase().includes(search.trim().toLowerCase()));
  return (
    <>
      <h3>Or crop one from Media</h3>
      <input type="search" aria-label="Search the pictures" placeholder="Search by name" value={search} onChange={(event) => setSearch(event.target.value)} />
      <div className="icon-pictures">
        {shown.map((path) => (
          <Picture key={path} path={path} disabled={busy} onPick={onPick} />
        ))}
        {!shown.length && <p className="empty">{paths.length ? 'No picture has that name.' : 'There are no pictures in Media yet.'}</p>}
      </div>
    </>
  );
}

function Picture({ path, disabled, onPick }: { path: string; disabled: boolean; onPick: (path: string) => void }) {
  const url = useMediaUrl(path);
  const name = path.split('/').pop()!;
  return (
    <button type="button" title={name} aria-label={name} disabled={disabled} onClick={() => onPick(path)}>
      {url && <img src={url} alt="" loading="lazy" />}
    </button>
  );
}

/** How much of the square an arrow key moves by. */
const STEP = 0.05;

function Cropper({ image, busy, onBack, onSave }: { image: HTMLImageElement; busy: boolean; onBack: () => void; onSave: (crop: Crop) => void }) {
  const size = useMemo(() => ({ width: image.naturalWidth, height: image.naturalHeight }), [image]);
  const [crop, setCrop] = useState(() => middleOf(size));
  const change = (next: (now: Crop) => Crop) => setCrop((now) => inside(size, next(now)));
  const area = useRef<HTMLDivElement>(null);
  const from = useRef<{ x: number; y: number } | null>(null);
  const side = sideOf(size, crop.zoom);
  const percent = (part: number) => `${(part / side) * 100}%`;

  // React's own wheel events can't keep the page from scrolling.
  useEffect(() => {
    const element = area.current!;
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      setCrop((now) => inside(size, { ...now, zoom: now.zoom * Math.exp(-event.deltaY / 500) }));
    };
    element.addEventListener('wheel', onWheel, { passive: false });
    return () => element.removeEventListener('wheel', onWheel);
  }, [size]);

  const onMove = (event: PointerEvent) => {
    if (!from.current) return;
    const scale = side / area.current!.clientWidth;
    const { x, y } = from.current;
    from.current = { x: event.clientX, y: event.clientY };
    change((now) => ({ ...now, x: now.x - (event.clientX - x) * scale, y: now.y - (event.clientY - y) * scale }));
  };
  const onKey = (event: KeyboardEvent) => {
    const [x, y] = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[event.key] ?? [0, 0];
    if (!x && !y) return;
    event.preventDefault();
    change((now) => ({ ...now, x: now.x + x! * STEP * side, y: now.y + y! * STEP * side }));
  };

  return (
    <>
      <p className="hint">Drag the picture to choose what's in the circle.</p>
      <div
        ref={area}
        className="icon-crop"
        role="group"
        tabIndex={0}
        aria-label="The part of the picture to use. The arrow keys move it."
        onKeyDown={onKey}
        onPointerDown={(event) => {
          event.currentTarget.setPointerCapture(event.pointerId);
          from.current = { x: event.clientX, y: event.clientY };
        }}
        onPointerMove={onMove}
        onPointerUp={() => (from.current = null)}
        onPointerCancel={() => (from.current = null)}
      >
        <img src={image.src} alt="" draggable={false} style={{ width: percent(size.width), height: percent(size.height), left: percent(side / 2 - crop.x), top: percent(side / 2 - crop.y) }} />
      </div>
      <label className="icon-zoom">
        Zoom
        <input type="range" min={1} max={MOST_ZOOM} step={0.01} value={crop.zoom} onChange={(event) => change((now) => ({ ...now, zoom: Number(event.target.value) }))} />
      </label>
      <div className="row modal-actions">
        <button type="button" disabled={busy} onClick={onBack}>
          Back
        </button>
        <button type="button" className="primary" disabled={busy} onClick={() => onSave(crop)}>
          {busy ? 'Saving…' : 'Use this'}
        </button>
      </div>
    </>
  );
}
