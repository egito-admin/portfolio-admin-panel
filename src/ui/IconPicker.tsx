/** Font Awesome's free icons, searched by name. It loads them when it opens. */
import { useEffect, useState } from 'react';

type Icons = typeof import('../content/fontAwesome.ts');

/** How many to draw at once. Searching narrows it down faster than scrolling 2,000 of them. */
const SHOWN = 80;

export function IconPicker({ value, onPick }: { value?: string; onPick: (name: string) => void }) {
  const [icons, setIcons] = useState<Icons | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  useEffect(() => {
    import('../content/fontAwesome.ts').then(setIcons, () => setError("The icons didn't load. Check your connection and reload the page."));
  }, []);
  if (error) return <p className="error">{error}</p>;
  const found = icons?.findGlyphs(search) ?? [];
  return (
    <div className="icon-picker">
      <input autoFocus type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search icons, like gamepad" aria-label="Search icons" />
      <div className="icon-choices">
        {found.slice(0, SHOWN).map((icon) => (
          <button key={icon.name} type="button" className={icon.name === value ? 'on' : ''} title={icon.name} aria-label={icon.name} onClick={() => onPick(icon.name)}>
            <svg viewBox={icon.viewBox} fill="currentColor" aria-hidden="true">
              <path d={icon.d} />
            </svg>
          </button>
        ))}
      </div>
      <small>
        {!icons ? 'Loading the icons…' : found.length === 0 ? 'No icon has that name. Font Awesome names them in English.' : found.length > SHOWN ? `Showing ${SHOWN} of ${found.length}. Search to narrow them down.` : `${found.length} found.`}
      </small>
    </div>
  );
}
