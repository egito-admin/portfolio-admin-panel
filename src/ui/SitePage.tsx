/**
 * Settings for the whole site: colors (theme.json), the text in site.json, the CVs and
 * the header's background picture. Admins and the owner only: the database refuses these
 * files from anyone else, and this page isn't shown to them.
 */
import { useEffect, useRef, useState } from 'react';
import { toWebp } from '../content/images.ts';
import { BANNER_PATH, CVS_PATH, SITE_PATH, THEME_PATH } from '../content/paths.ts';
import { useWorkspace } from '../workspace.tsx';

const asJson = (value: unknown) => `${JSON.stringify(value, null, 2)}\n`;

function useJson<T>(path: string): [T | null, (next: T) => void, string | null] {
  const ws = useWorkspace();
  const [error, setError] = useState<string | null>(null);
  const text = ws.textOf(path);
  let value: T | null = null;
  try {
    value = text ? (JSON.parse(text) as T) : null;
  } catch {
    value = null;
  }
  const save = (next: T) => {
    // Back to what the branch has: its own text, in its own layout, so the saved change
    // goes away instead of staying behind as a change of spacing only.
    const branch = ws.branchText(path);
    let same = false;
    try {
      same = branch !== undefined && JSON.stringify(JSON.parse(branch)) === JSON.stringify(next);
    } catch {
      same = false;
    }
    return ws.saveText(path, same ? branch! : asJson(next)).then(() => setError(null), (failure: Error) => setError(failure.message));
  };
  return [value, save, error];
}

export function SitePage() {
  return (
    <div className="page">
      <div className="page-head">
        <h1>Site</h1>
        <p>Changes here save like any other edit, and reach the draft when someone commits.</p>
      </div>
      <SiteSettings />
    </div>
  );
}

/**
 * The site's colors, text, CVs and header background: on the Site page, and in the portfolio
 * mock's side panel. `focus` is a site info field a pencil on the mock pointed at (like
 * "email"): its section opens, and the field scrolls into view and flashes, the way a
 * clicked line flashes in the editor's preview. A new `flash` count flashes it again.
 */
export function SiteSettings({ focus, flash }: { focus?: string; flash?: number }) {
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const field = focus && root.current?.querySelector<HTMLElement>(`[data-field="${CSS.escape(focus)}"]`);
    if (!field) return;
    // Its section may be folded.
    const section = field.closest('details');
    if (section) section.open = true;
    field.scrollIntoView({ block: 'center', behavior: 'smooth' });
    field.querySelector<HTMLElement>('input, textarea')?.focus({ preventScroll: true });
    for (const flashed of root.current!.querySelectorAll('.field-flash')) flashed.classList.remove('field-flash');
    void field.offsetWidth;
    field.classList.add('field-flash');
  }, [focus, flash]);
  return (
    <div ref={root}>
      <Theme open={!focus} />
      <SiteInfo open={Boolean(focus)} />
      <Cvs />
      <Banner />
    </div>
  );
}

interface ThemeFile {
  groups: Record<string, { label: string; help?: string }>;
  colors: Record<string, { group: string; label: string; value: string; help: string }>;
}

/** A hex value the color picker can show, or null for colors written another way (rgb with transparency). */
const pickable = (value: string) => (/^#[0-9a-f]{6}$/i.test(value) ? value : /^#[0-9a-f]{3}$/i.test(value) ? `#${[...value.slice(1)].map((c) => c + c).join('')}` : null);

function Theme({ open = true }: { open?: boolean }) {
  const [theme, save, error] = useJson<ThemeFile>(THEME_PATH);
  if (!theme) return null;
  const setColor = (name: string, value: string) => save({ ...theme, colors: { ...theme.colors, [name]: { ...theme.colors[name], value } } });
  return (
    <details className="panel" open={open || undefined}>
      <summary>Colors</summary>
      {error && <p className="error">{error}</p>}
      {Object.entries(theme.groups).map(([id, group]) => (
        <div key={id} className="color-group">
          <h3>{group.label}</h3>
          {group.help && <p className="hint">{group.help}</p>}
          {Object.entries(theme.colors)
            .filter(([, color]) => color.group === id)
            .map(([name, color]) => (
              <div key={name} className="color-row">
                <input type="color" value={pickable(color.value) ?? '#000000'} disabled={!pickable(color.value)} onChange={(event) => setColor(name, event.target.value)} aria-label={color.label} />
                <span className="swatch" style={{ background: color.value }} />
                <div>
                  <strong>{color.label}</strong>
                  <small>{color.help}</small>
                </div>
                <input className="color-text" value={color.value} onChange={(event) => setColor(name, event.target.value)} aria-label={`${color.label} value`} />
              </div>
            ))}
        </div>
      ))}
    </details>
  );
}

interface SiteFile {
  [key: string]: unknown;
  specialties?: string[];
  location?: { region: string; country: string; countryCode: string };
  social?: { icon: string; label: string; url: string; tip?: string }[];
}

function SiteInfo({ open = false }: { open?: boolean }) {
  const { schema } = useWorkspace();
  const [site, save, error] = useJson<SiteFile>(SITE_PATH);
  if (!site) return null;
  const help = schema?.site ?? {};
  const set = (key: string, value: unknown) => save({ ...site, [key]: value });
  const social = site.social ?? [];
  const setSocial = (next: typeof social) => set('social', next);
  return (
    <details className="panel" open={open || undefined}>
      <summary>Site info</summary>
      {error && <p className="error">{error}</p>}
      {Object.entries(site)
        .filter(([, value]) => typeof value === 'string')
        .map(([key, value]) => (
          <label key={key} className="field" data-field={key}>
            <span>{help[key]?.label ?? key}</span>
            {(value as string).length > 70 ? <textarea rows={3} value={value as string} onChange={(event) => set(key, event.target.value)} /> : <input value={value as string} onChange={(event) => set(key, event.target.value)} />}
            {help[key]?.help && <small>{help[key].help}</small>}
          </label>
        ))}
      {site.location && (
        <div className="row" data-field="location">
          {(['region', 'country', 'countryCode'] as const).map((part) => (
            <label key={part} className="field">
              <span>{part === 'countryCode' ? 'Country code' : part === 'region' ? 'Region' : 'Country'}</span>
              <input value={site.location![part]} onChange={(event) => set('location', { ...site.location!, [part]: event.target.value })} />
            </label>
          ))}
        </div>
      )}
      {site.specialties && (
        <label className="field">
          <span>{help.specialties?.label ?? 'Specialties'}</span>
          <textarea rows={4} value={site.specialties.join('\n')} onChange={(event) => set('specialties', event.target.value.split('\n').map((line) => line.trim()).filter(Boolean))} />
          <small>One per line. {help.specialties?.help}</small>
        </label>
      )}
      <div className="field" data-field="social">
        <span>{help.social?.label ?? 'Social links'}</span>
        {help.social?.help && <small>{help.social.help}</small>}
        {social.map((link, index) => (
          <div key={index} className="row social-row">
            <input value={link.icon} placeholder="icon" onChange={(event) => setSocial(social.map((item, i) => (i === index ? { ...item, icon: event.target.value } : item)))} />
            <input value={link.label} placeholder="label" onChange={(event) => setSocial(social.map((item, i) => (i === index ? { ...item, label: event.target.value } : item)))} />
            <input value={link.url} placeholder="https://" onChange={(event) => setSocial(social.map((item, i) => (i === index ? { ...item, url: event.target.value } : item)))} />
            <button type="button" className="danger" onClick={() => setSocial(social.filter((_, i) => i !== index))}>
              ✕
            </button>
          </div>
        ))}
        <button type="button" onClick={() => setSocial([...social, { icon: '', label: '', url: '' }])}>
          Add link
        </button>
      </div>
    </details>
  );
}

function Cvs() {
  const ws = useWorkspace();
  const [cvs, save, error] = useJson<Record<string, string>>(CVS_PATH);
  const [busy, setBusy] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  if (!cvs) return null;
  const versions = ws.schema?.cvVersions ?? Object.keys(cvs);
  const label = (version: string) => (version === 'general' ? 'General' : ws.schema?.roles.find((role) => role.id === version)?.label ?? version);

  const onFile = async (version: string, file: File | undefined) => {
    if (!file) return;
    setProblem(null);
    if (file.type !== 'application/pdf') return setProblem('CVs have to be PDF.');
    // Keeps the file name a version already has, so its address stays the same.
    const name = cvs[version]?.replace(/^\//, '') ?? (version === 'general' ? 'Roger_Egito_CV.pdf' : `Roger_Egito_CV_${label(version)}.pdf`);
    setBusy(version);
    try {
      await ws.upload(`public/${name}`, file, 'application/pdf');
      if (cvs[version] !== `/${name}`) await save({ ...cvs, [version]: `/${name}` });
    } catch (failure) {
      setProblem((failure as Error).message);
    } finally {
      setBusy(null);
    }
  };

  return (
    <details className="panel" data-field="cvs">
      <summary>CVs</summary>
      <p className="hint">A role page serves its own CV, and falls back to the general one when it has none.</p>
      {(error || problem) && <p className="error">{error ?? problem}</p>}
      <ul className="plain-list">
        {versions.map((version) => (
          <li key={version}>
            <span>
              <strong>{label(version)}</strong> <small>{cvs[version] ?? 'none, uses the general CV'}</small>
            </span>
            <span className="row">
              <label className="upload">
                <input type="file" accept="application/pdf" disabled={busy !== null} onChange={(event) => onFile(version, event.target.files?.[0])} />
                <span>{busy === version ? 'Uploading…' : cvs[version] ? 'Replace…' : 'Add…'}</span>
              </label>
              {version !== 'general' && cvs[version] && (
                <button
                  type="button"
                  className="danger"
                  onClick={() => {
                    const next = { ...cvs };
                    delete next[version];
                    save(next);
                  }}
                >
                  Stop using
                </button>
              )}
            </span>
          </li>
        ))}
      </ul>
    </details>
  );
}

function Banner() {
  const ws = useWorkspace();
  const [url, setUrl] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    ws.urlOf(BANNER_PATH).then(setUrl);
  }, [ws.urlOf, ws.changes]);
  return (
    <details className="panel" data-field="banner">
      <summary>Header background</summary>
      <p className="hint">The picture behind your name at the top of the homepage (src/assets/banner.webp).</p>
      {url && <img className="banner-preview" src={url} alt="" />}
      {error && <p className="error">{error}</p>}
      <label className="upload">
        <input
          type="file"
          accept="image/*"
          disabled={busy}
          onChange={async (event) => {
            const file = event.target.files?.[0];
            if (!file) return;
            setBusy(true);
            setError(null);
            try {
              await ws.upload(BANNER_PATH, await toWebp(file), 'image/webp');
            } catch (failure) {
              setError((failure as Error).message);
            } finally {
              setBusy(false);
            }
          }}
        />
        <span>{busy ? 'Uploading…' : 'Replace background…'}</span>
      </label>
    </details>
  );
}
