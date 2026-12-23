/**
 * One tag's settings, next to it on the Tags page: its name, category, icon, note and
 * games, and deleting or merging it. Each edit is saved as it's made, like the rest of the
 * panel. Deleting a tag also saves the games that had it, which is why it always says
 * which ones before going ahead.
 */
import { useState } from 'react';
import { toWebp } from '../content/images.ts';
import { freeName, pagePath } from '../content/paths.ts';
import { cardLabel, dropTag, isLogo, logoName, logoPath, newTagProblem, pageMissingSections, pageTags, putTag, retag, settled, tagIdFrom, tagNamed, unsole, type Tag, type Tags } from '../content/tags.ts';
import type { Schema } from '../content/schema.ts';
import { useWorkspace } from '../workspace.tsx';
import { IconPicker } from './IconPicker.tsx';
import { Popover } from './Popover.tsx';
import { TagIcon } from './TagIcon.tsx';

/** Logos show at 16 to 40 pixels, so this is sharp on any screen. */
const LOGO_WIDTH = 256;

export function CategorySelect({ schema, value, onChange, disabled, label = 'Category' }: { schema: Schema; value: string; onChange: (id: string) => void; disabled?: boolean; label?: string }) {
  return (
    <select value={value} disabled={disabled} aria-label={label} onChange={(event) => onChange(event.target.value)}>
      {schema.categories.map((category) => (
        <option key={category.id} value={category.id}>
          {category.plural}
        </option>
      ))}
    </select>
  );
}

/** The form for a new tag. Once it's created, `onCreated` opens its settings. */
export function NewTag({ tags, schema, name: first = '', category: firstCategory, onCreated }: { tags: Tags; schema: Schema; name?: string; category?: string; onCreated: (id: string) => void }) {
  const ws = useWorkspace();
  const [name, setName] = useState(first);
  const [category, setCategory] = useState(firstCategory ?? 'genre');
  const [error, setError] = useState<string | null>(null);
  const problem = name.trim() ? newTagProblem(tags, name, schema.reservedTagIds ?? []) : null;
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        const id = tagIdFrom(name);
        ws.saveTags(putTag(tags, id, { category, label: name.trim() })).then(() => onCreated(id), (failure: Error) => setError(failure.message));
      }}
    >
      <label className="field">
        <span>Name</span>
        <input autoFocus value={name} onChange={(event) => setName(event.target.value)} placeholder="Like Roguelike" />
        {problem && <small className="warning">{problem}</small>}
      </label>
      <label className="field">
        <span>Category</span>
        <CategorySelect schema={schema} value={category} onChange={setCategory} />
      </label>
      {error && <p className="error">{error}</p>}
      <button type="submit" className="primary" disabled={!name.trim() || problem !== null}>
        Create tag
      </button>
    </form>
  );
}

interface Props {
  id: string;
  tags: Tags;
  schema: Schema;
  /** Every game, in the site's order, with its page. */
  games: { slug: string; title: string; text: string }[];
  anchor: DOMRect | null;
  narrow: boolean;
  onClose: () => void;
}

export function TagSettings({ id, tags, schema, games, anchor, narrow, onClose }: Props) {
  const ws = useWorkspace();
  const tag = tags[id];
  const [name, setName] = useState(tag.label);
  const [picking, setPicking] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const locked = schema.tags.find((other) => other.id === id)?.locked;
  const category = schema.categories.find((other) => other.id === tag.category);
  const users = games.filter((game) => pageTags(game.text).tags.includes(id));
  const isRole = (other: string) => tags[other]?.category === 'role';
  const twin = tagNamed(tags, name, id);
  const onCard = cardLabel(tag.label, category);

  /** Runs one edit at a time, and says when it failed. */
  const run = async (work: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await work();
    } catch (failure) {
      setError((failure as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const savePage = async (slug: string, text: string) => void await ws.saveText(pagePath(slug), settled(text, ws.branchText(pagePath(slug))));
  const set = (next: Partial<Tag>) => run(() => ws.saveTags(putTag(tags, id, { ...tag, ...next })));

  /** Takes away an uploaded logo no other tag uses. The site's older PNG and SVG ones stay in its repo. */
  const dropLogo = async (icon: string | undefined) => {
    if (!icon || !isLogo(icon) || !icon.endsWith('.webp')) return;
    if (Object.entries(tags).some(([other, { icon: theirs }]) => other !== id && theirs === icon)) return;
    await ws.remove([logoPath(icon)]);
  };

  const move = (next: string) =>
    run(async () => {
      if (tag.category === 'role') for (const game of users) await savePage(game.slug, unsole(game.text, id));
      await ws.saveTags(putTag(tags, id, { ...tag, category: next }));
    });

  const pickIcon = (icon: string | undefined) =>
    run(async () => {
      await ws.saveTags(putTag(tags, id, { ...tag, icon }));
      if (icon !== tag.icon) await dropLogo(tag.icon);
      setPicking(false);
    });

  const uploadLogo = (file: File) =>
    run(async () => {
      const others = new Set(Object.entries(tags).filter(([other]) => other !== id).map(([, { icon }]) => icon));
      const name = freeName(logoName(id), (candidate) => others.has(candidate));
      await ws.upload(logoPath(name), await toWebp(file, LOGO_WIDTH), 'image/webp');
      await ws.saveTags(putTag(tags, id, { ...tag, icon: name }));
      if (tag.icon !== name) await dropLogo(tag.icon);
      setPicking(false);
    });

  const remove = (into: string | undefined) =>
    run(async () => {
      // The games first, so stopping halfway never leaves one with a tag that's gone.
      for (const game of users) await savePage(game.slug, retag(game.text, { off: id, on: into }, isRole));
      await ws.saveTags(dropTag(tags, id));
      await dropLogo(tag.icon);
      onClose();
    });

  return (
    <Popover title={deleting ? `Delete ${tag.label}` : 'Tag'} anchor={narrow ? null : anchor} sheet={narrow} onClose={onClose}>
      {error && <p className="error">{error}</p>}
      {deleting ? (
        <DeleteTag id={id} tags={tags} schema={schema} users={users} busy={busy} onCancel={() => setDeleting(false)} onDelete={remove} />
      ) : (
        <>
          <label className="field">
            <span>Name</span>
            <input
              value={name}
              onChange={(event) => {
                setName(event.target.value);
                if (event.target.value.trim()) set({ label: event.target.value.trim() });
              }}
            />
            {!name.trim() ? <small className="warning">A tag needs a name. It's still called {tag.label}.</small> : twin ? <small className="warning">Another tag is also called {tags[twin].label}.</small> : <small>Games follow the new name by themselves.</small>}
          </label>

          <label className="field">
            <span>Category</span>
            <CategorySelect schema={schema} value={tag.category} disabled={Boolean(locked) || busy} onChange={move} />
          </label>

          {tag.category === 'role' && (
            <label className="field">
              <span>After "Sole"</span>
              <input value={tag.soleLabel ?? ''} placeholder={tag.label} onChange={(event) => set({ soleLabel: event.target.value })} onBlur={(event) => set({ soleLabel: event.target.value.trim() })} />
              <small>A game where I held it alone reads "Sole {tag.soleLabel?.trim() || tag.label}".</small>
            </label>
          )}

          {category?.icons && (
            <div className="field">
              <span>Icon</span>
              <div className="row tag-icon-row">
                {tag.icon ? <TagIcon icon={tag.icon} /> : <small>None. Cards only show this tag beside the date when it has one.</small>}
                <button type="button" className="small" aria-expanded={picking} disabled={busy} onClick={() => setPicking(!picking)}>
                  {picking ? 'Close icons' : 'Choose icon'}
                </button>
                <label className="upload">
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    aria-label="Upload a logo"
                    disabled={busy}
                    onChange={(event) => {
                      const file = event.target.files?.[0];
                      event.target.value = '';
                      if (file) uploadLogo(file);
                    }}
                  />
                  <span>{busy ? 'Saving…' : 'Upload logo…'}</span>
                </label>
                {tag.icon && (
                  <button type="button" className="small" disabled={busy} onClick={() => pickIcon(undefined)}>
                    Remove
                  </button>
                )}
              </div>
              {picking && <IconPicker value={tag.icon} onPick={pickIcon} />}
            </div>
          )}

          {onCard !== tag.label && (
            <p className="hint">
              A card already says {category?.label}, so there it reads <span className="chip static">{onCard}</span>
            </p>
          )}

          <label className="field">
            <span>Note</span>
            <textarea rows={2} value={tag.note ?? ''} onChange={(event) => set({ note: event.target.value })} onBlur={(event) => set({ note: event.target.value.trim() })} />
            <small>A reminder for whoever edits it. The site never shows it, but the site's repo is public, so don't write anything private.</small>
          </label>

          <div className="field">
            <span>
              Games ({users.length} of {games.length})
            </span>
            <ul className="tag-games">
              {games.map((game) => {
                const on = users.includes(game);
                const next = retag(game.text, on ? { off: id } : { on: id }, isRole);
                const missing = on ? [] : newlyMissing(game.text, next, schema);
                return (
                  <li key={game.slug}>
                    <label>
                      <input type="checkbox" checked={on} disabled={busy || missing.length > 0} onChange={() => run(() => savePage(game.slug, next))} />
                      {game.title}
                    </label>
                    {missing.length > 0 && <small className="warning">{missingText(missing)}</small>}
                  </li>
                );
              })}
            </ul>
          </div>

          {locked ? (
            <div className="hint">
              <p>It can't be deleted or moved to another category, because the site's code needs it:</p>
              <ul>
                {locked.map((reason) => (
                  <li key={reason}>{reason}</li>
                ))}
              </ul>
            </div>
          ) : (
            <button type="button" className="small danger" disabled={busy} onClick={() => setDeleting(true)}>
              Delete or merge…
            </button>
          )}
        </>
      )}
    </Popover>
  );
}

/** The role page sections a page would start missing after a change to its tags. */
const newlyMissing = (before: string, after: string, schema: Schema) => {
  const already = new Set(pageMissingSections(before, schema).map((missing) => missing.role));
  return pageMissingSections(after, schema).filter((missing) => !already.has(missing.role));
};
export const missingText = (missing: { role: string; section: string }[]) =>
  missing.map(({ role, section }) => `Needs a "${section}" section first, since this tag puts it on /${role}/.`).join(' ');

function DeleteTag({ id, tags, schema, users, busy, onCancel, onDelete }: { id: string; tags: Tags; schema: Schema; users: Props['games']; busy: boolean; onCancel: () => void; onDelete: (into: string | undefined) => void }) {
  const [into, setInto] = useState('');
  const isRole = (other: string) => tags[other]?.category === 'role';
  // A replacement can put a game on a role page it has no section for, which the site refuses.
  const blocked = into ? users.map((game) => ({ game, missing: newlyMissing(game.text, retag(game.text, { off: id, on: into }, isRole), schema) })).filter(({ missing }) => missing.length) : [];
  const own = tags[id].category;
  const groups = [...schema.categories].sort((a, b) => Number(b.id === own) - Number(a.id === own));
  return (
    <>
      {users.length === 0 ? (
        <p>No game uses it. You can bring it back by discarding the Tags change on the board, until it's published.</p>
      ) : (
        <>
          <p>{users.length === 1 ? 'One game uses it:' : `${users.length} games use it:`}</p>
          <ul>
            {users.map((game) => (
              <li key={game.slug}>{game.title}</li>
            ))}
          </ul>
          <label className="field">
            <span>What should {users.length === 1 ? 'it' : 'they'} get instead?</span>
            <select value={into} onChange={(event) => setInto(event.target.value)}>
              <option value="">Nothing, just take it off</option>
              {groups.map((category) => (
                <optgroup key={category.id} label={category.plural}>
                  {schema.tags
                    .filter((tag) => tag.category === category.id && tag.id !== id)
                    .sort((a, b) => a.label.localeCompare(b.label))
                    .map((tag) => (
                      <option key={tag.id} value={tag.id}>
                        {tag.label}
                      </option>
                    ))}
                </optgroup>
              ))}
            </select>
          </label>
          {blocked.map(({ game, missing }) => (
            <p key={game.slug} className="warning">
              {game.title}: {missingText(missing)}
            </p>
          ))}
        </>
      )}
      <div className="row modal-actions">
        <button type="button" onClick={onCancel} disabled={busy}>
          Cancel
        </button>
        <button type="button" className="danger-solid" disabled={busy || blocked.length > 0} onClick={() => onDelete(into || undefined)}>
          {busy ? 'Deleting…' : into ? `Replace with ${tags[into].label}` : 'Delete tag'}
        </button>
      </div>
    </>
  );
}
