/** A tag's icon as the site shows it: a logo from src/assets/tags/, or a Font Awesome drawing. */
import { useEffect, useState } from 'react';
import { rawUrl } from '../content/history.ts';
import { isLogo, logoPath } from '../content/tags.ts';
import { useWorkspace, type Source } from '../workspace.tsx';

/** `source` is the version of the site to read a logo from: the saved one when it's left out. */
export function TagIcon({ icon, source }: { icon: string; source?: Source }) {
  return isLogo(icon) ? <Logo path={logoPath(icon)} source={source} /> : <Drawing name={icon} />;
}

function Logo({ path, source }: { path: string; source?: Source }) {
  const { content, urlOf } = useWorkspace();
  const read = source?.urlOf ?? urlOf;
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    let current = true;
    // The panel only edits WebP logos. The site's older PNG and SVG ones are shown from the same commit.
    read(path).then((next) => current && setUrl(next ?? (content ? rawUrl(content.sha, path) : null)));
    return () => {
      current = false;
    };
  }, [path, read, content]);
  return url ? <img className="tag-glyph" src={url} alt="" /> : <span className="tag-glyph" />;
}

function Drawing({ name }: { name: string }) {
  const { schema } = useWorkspace();
  // The site sends the drawings it uses. One picked since then comes from the full set.
  const known = schema?.icons?.find((icon) => icon.name === name);
  const [loaded, setLoaded] = useState<{ viewBox: string; d: string } | undefined>();
  useEffect(() => {
    if (known) return;
    let current = true;
    import('../content/fontAwesome.ts').then((module) => current && setLoaded(module.glyph(name)), () => {});
    return () => {
      current = false;
    };
  }, [known, name]);
  const icon = known ?? loaded;
  return icon ? (
    <svg className="tag-glyph" viewBox={icon.viewBox} fill="currentColor" aria-hidden="true">
      <path d={icon.d} />
    </svg>
  ) : (
    <span className="tag-glyph" />
  );
}
