/**
 * A game's `highlight`: the color of bold text in its write-up, as #rrggbb. Left empty,
 * the write-up uses the theme's Highlighted text color, which is what the picker shows
 * until a color is chosen.
 */
import { THEME_PATH } from '../content/paths.ts';
import { themeVariableMap } from '../content/preview.ts';
import { useWorkspace } from '../workspace.tsx';

/** The only form the site's schema accepts. Anything else stops its build. */
const HEX = /^#[0-9a-fA-F]{6}$/;

/** The game's highlight when it's one the site would build with, otherwise undefined. */
export const validHighlight = (value: unknown) => (typeof value === 'string' && HEX.test(value) ? value : undefined);

export function HighlightField({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  const { textOf } = useWorkspace();
  const fallback = themeVariableMap(textOf(THEME_PATH))['--color-highlight'];
  const shown = validHighlight(value) ?? validHighlight(fallback) ?? '#000000';
  return (
    <div className="field">
      <span>Highlight color</span>
      <div className="row highlight-row">
        <input type="color" value={shown} onChange={(event) => onChange(event.target.value)} aria-label="Highlight color" />
        <input className="color-text" value={value} placeholder={fallback ? `${fallback} (theme default)` : 'Theme default'} onChange={(event) => onChange(event.target.value.trim())} aria-label="Highlight color value" />
        {value && (
          <button type="button" onClick={() => onChange('')}>
            Use the default
          </button>
        )}
      </div>
      <small>Bold text in the write-up. Pick it from the cover's main color. Left empty, it uses the theme's Highlighted text color.</small>
      {value && !validHighlight(value) && <small className="warning">Write it as #rrggbb, like #f8d05c, or the site won't build.</small>}
    </div>
  );
}
