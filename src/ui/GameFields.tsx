/**
 * The fields of a game's front matter, in groups. The Details form shows all of them, and
 * in Visual each group opens next to the part of the page it changes (HeaderSettings).
 */
import { useEffect, useState, type ComponentProps } from 'react';
import { useAuth } from '../auth.tsx';
import { MAX_CLIP_BYTES } from '../config.ts';
import { coverFrom, imgOf } from '../content/cover.ts';
import { toWebp } from '../content/images.ts';
import { fromLines, hasOtherMarkup, shownLines, toLines } from '../content/mdx.ts';
import { atLeast, hoverClipPath, ownCoverPath } from '../content/paths.ts';
import type { Schema } from '../content/schema.ts';
import { missingSections, newTagProblem, putTag, tagIdFrom, tagNamed } from '../content/tags.ts';
import { useWorkspace } from '../workspace.tsx';
import type { HeaderPart } from './GameHeader.tsx';
import { HighlightField } from './HighlightField.tsx';
import { Popover } from './Popover.tsx';
import { CategorySelect, missingText } from './TagSettings.tsx';
import { useCoverUrl } from './useCoverUrl.ts';
import { useKeptCaret } from './useKeptCaret.ts';

const str = (value: unknown) => (value === undefined || value === null ? '' : String(value));
export const MARKUP_WARNING = "Only line breaks work here. Any other HTML (a tag in < >) stops the site's build, so the page can't be committed until it's gone.";

/** What the form calls each field a word can be typed in. */
export const FIELD_LABEL: Record<string, string> = {
  title: 'Title',
  roles: 'What I did',
  blurb: 'Card line',
  summary: 'Search result line',
  description: 'Description',
  team: 'Team',
  tags: 'Tags',
  alt: 'Cover description',
  gameDescription: 'Note under the build',
  madeBy: 'Made by',
  private: 'Private note',
};

interface FieldsProps {
  fields: Record<string, unknown>;
  set: (key: string, value: unknown) => void;
}

/** Everything about a game besides its write-up. */
export function Details({ slug, fields, set, schema, body }: FieldsProps & { slug: string; schema: Schema | null; body: string }) {
  const summaryLimit = schema?.limits.summary ?? 170;
  const summary = str(fields.summary);
  return (
    <div className="details">
      <LinesText name="title" fields={fields} set={set} help="A line break splits the title from a subtitle." multiline />
      <Text field="roles" value={str(fields.roles)} onChange={(value) => set('roles', value)} help='The part before "for <title>" in the banner, like "Sole Developer".' />
      <Text field="blurb" value={str(fields.blurb)} onChange={(value) => set('blurb', value)} multiline help="One or two lines on the portfolio card." />
      <Text
        field="summary"
        label={`${FIELD_LABEL.summary} (${summary.length}/${summaryLimit})`}
        value={summary}
        onChange={(value) => set('summary', value)}
        multiline
        help="What Google and link previews show. Lead with what you did."
        warning={summary.length > summaryLimit ? `Over ${summaryLimit} characters: the site won't build until it's shorter.` : undefined}
      />
      <LinesText name="description" fields={fields} set={set} multiline help="Shown above the write-up. Leave an empty line between paragraphs." />
      <FactsFields fields={fields} set={set} schema={schema} body={body} />
      <CoverFields slug={slug} fields={fields} set={set} />
      <HighlightField value={str(fields.highlight)} onChange={(value) => set('highlight', value)} />
      <VideoField fields={fields} set={set} />
      <BuildFields fields={fields} set={set} />
      <LinkFields fields={fields} set={set} schema={schema} />
      <Text field="madeBy" value={str(fields.madeBy)} onChange={(value) => set('madeBy', value)} help="The studio that owns the game, when that isn't the client." />
      <HoverClip slug={slug} />
    </div>
  );
}

const PART_TITLE: Record<HeaderPart, string> = { facts: 'Dates, team and tags', cover: 'Cover', video: 'Trailer', game: 'Playable build', links: 'Store links' };

/** The settings of the part of the page that was clicked in Visual, next to it. */
export function HeaderSettings({ part, element, fact, narrow, onClose, slug, fields, set, schema, body }: FieldsProps & { part: HeaderPart; element: HTMLElement; fact?: string; narrow: boolean; onClose: () => void; slug: string; schema: Schema | null; body: string }) {
  const [anchor, setAnchor] = useState(() => element.getBoundingClientRect());
  useEffect(() => {
    // A fact whose last tag was taken off is gone from the page, and its settings stay where they were.
    const follow = () => element.isConnected && setAnchor(element.getBoundingClientRect());
    window.addEventListener('scroll', follow, true);
    return () => window.removeEventListener('scroll', follow, true);
  }, [element]);
  const title = fact === 'date' ? 'Dates' : fact === 'team' ? 'Team' : (schema?.categories.find((category) => category.id === fact)?.plural ?? PART_TITLE[part]);
  return (
    <Popover title={title} anchor={narrow ? null : anchor} sheet={narrow} onClose={onClose}>
      {part === 'facts' && <FactsFields only={fact} fields={fields} set={set} schema={schema} body={body} />}
      {part === 'cover' && <CoverFields slug={slug} fields={fields} set={set} />}
      {part === 'video' && <VideoField fields={fields} set={set} />}
      {part === 'game' && <BuildFields fields={fields} set={set} />}
      {part === 'links' && <LinkFields fields={fields} set={set} schema={schema} />}
    </Popover>
  );
}

/** The facts table's fields, or only one fact's (its id in gameHeader.ts). */
function FactsFields({ only, fields, set, schema, body }: FieldsProps & { only?: string; schema: Schema | null; body: string }) {
  const setDate = (key: string) => (value: string) => set(key, /^\d{4}$/.test(value) ? Number(value) : value);
  const dates = !only || only === 'date';
  const team = !only || only === 'team';
  return (
    <>
      {(dates || team) && (
        <div className="row">
          {dates && <Text label="Start" value={str(fields.startDate)} onChange={setDate('startDate')} help="A year, or a date" />}
          {dates && <Text label="End" value={str(fields.endDate)} onChange={setDate('endDate')} help="Optional" />}
          {team && <Text field="team" value={str(fields.team)} onChange={(value) => set('team', value)} help='Like "4" or "Solo"' />}
        </div>
      )}
      {only !== 'date' && only !== 'team' && <Tags only={only} fields={fields} set={set} schema={schema} body={body} />}
    </>
  );
}

function CoverFields({ slug, fields, set }: FieldsProps & { slug: string }) {
  return (
    <>
      <Cover slug={slug} fields={fields} set={set} />
      <Text field="alt" value={str(fields.alt)} onChange={(value) => set('alt', value)} help='Optional. Left empty, it reads "<title> key art".' />
    </>
  );
}

function VideoField({ fields, set }: FieldsProps) {
  return <Text label="Trailer" value={str(fields.video)} onChange={(value) => set('video', value)} help="YouTube embed link (youtube.com/embed/...)." />;
}

function BuildFields({ fields, set }: FieldsProps) {
  return (
    <>
      <Text label="Playable build" value={str(fields.game)} onChange={(value) => set('game', value)} multiline help="Paste itch.io's whole <iframe> embed snippet." />
      <LinesText name="gameDescription" fields={fields} set={set} multiline />
    </>
  );
}

function LinkFields({ fields, set, schema }: FieldsProps & { schema: Schema | null }) {
  const stores = schema?.stores ?? [{ field: 'urlSteam', label: 'Steam' }, { field: 'urlItchIo', label: 'itch.io' }, { field: 'urlGooglePlay', label: 'Google Play' }];
  return (
    <>
      {stores.map((store) => (
        <Text key={store.field} label={`${store.label} link`} value={str(fields[store.field])} onChange={(value) => set(store.field, value)} multiline help="The store's URL, or its whole embed snippet for a widget." />
      ))}
      <Text field="private" value={str(fields.private)} onChange={(value) => set('private', value)} help="Shown in place of a store link for private or NDA projects." />
    </>
  );
}

/** A box for a field that keeps its line breaks as <br> (LINE_BREAK_FIELDS in mdx.ts). */
export function useLines(value: unknown, onChange: (value: string) => void) {
  const [typed, setTyped] = useState(() => toLines(value));
  return {
    value: shownLines(typed, value),
    onChange: (next: string) => {
      setTyped(next);
      onChange(fromLines(next));
    },
    warning: hasOtherMarkup(value) ? MARKUP_WARNING : undefined,
  };
}

function LinesText({ name, fields, set, ...rest }: FieldsProps & { name: string } & Pick<ComponentProps<typeof Text>, 'help' | 'multiline'>) {
  return <Text {...rest} field={name} {...useLines(fields[name], (value) => set(name, value))} />;
}

function Text({ field, label = FIELD_LABEL[field!], value, onChange, help, multiline, warning }: { field?: string; label?: string; value: string; onChange: (value: string) => void; help?: string; multiline?: boolean; warning?: string }) {
  const area = useKeptCaret<HTMLTextAreaElement>(value);
  const line = useKeptCaret<HTMLInputElement>(value);
  return (
    <label className="field" data-field={field}>
      <span>{label}</span>
      {multiline ? <textarea ref={area} rows={3} value={value} onChange={(event) => onChange(event.target.value)} /> : <input ref={line} value={value} onChange={(event) => onChange(event.target.value)} />}
      {help && <small>{help}</small>}
      {warning && <small className="warning">{warning}</small>}
    </label>
  );
}

/** The tags by category, or only one category's. */
function Tags({ only, fields, set, schema, body }: FieldsProps & { only?: string; schema: Schema | null; body: string }) {
  const { role } = useAuth();
  const { tags: siteTags } = useWorkspace();
  const [filter, setFilter] = useState('');
  const chosen = Array.isArray(fields.tags) ? (fields.tags as string[]) : [];
  const sole = Array.isArray(fields.sole) ? (fields.sole as string[]) : [];
  if (!schema) return <p className="hint">Tags load from the site. Start the portfolio dev server to edit them.</p>;
  const toggle = (id: string) => {
    const next = chosen.includes(id) ? chosen.filter((tag) => tag !== id) : [...chosen, id];
    set('tags', next);
    if (!next.includes(id) && sole.includes(id)) set('sole', sole.filter((tag) => tag !== id));
  };
  const roles = schema.tags.filter((tag) => tag.category === 'role' && chosen.includes(tag.id));
  const missing = missingSections(chosen, body, schema);
  const unknown = chosen.filter((id) => !schema.tags.some((tag) => tag.id === id));
  return (
    <div className="tags">
      <div className="field" data-field="tags">
        {!only && <span>{FIELD_LABEL.tags}</span>}
        <input placeholder="Filter tags" aria-label="Filter tags" value={filter} onChange={(event) => setFilter(event.target.value)} />
        {siteTags && atLeast(role, 'admin') && (
          <small>
            <a href="#/tags">Edit tags</a> to rename, merge or delete them.
          </small>
        )}
      </div>
      {siteTags && atLeast(role, 'admin') && filter.trim() && !tagNamed(siteTags, filter) && (
        <CreateTag
          key={filter}
          name={filter.trim()}
          category={only}
          schema={schema}
          onCreated={(id) => {
            set('tags', [...chosen, id]);
            setFilter('');
          }}
        />
      )}
      {missing.length > 0 && <p className="warning">{missingText(missing)} The site won't build until it's there.</p>}
      {unknown.length > 0 && <p className="warning">Not tags on the site: {unknown.join(', ')}. The site won't build until they're removed or added to its tags.</p>}
      {schema.categories.filter((category) => !only || category.id === only).map((category) => {
        const tags = schema.tags.filter((tag) => tag.category === category.id && (chosen.includes(tag.id) || tag.label.toLowerCase().includes(filter.toLowerCase())));
        if (!tags.length) return null;
        return (
          <div key={category.id} className="tag-group">
            {!only && <span>{category.plural}</span>}
            <div className="chips">
              {tags.map((tag) => (
                <button type="button" key={tag.id} className={chosen.includes(tag.id) ? 'chip on' : 'chip'} onClick={() => toggle(tag.id)}>
                  {tag.label}
                </button>
              ))}
            </div>
          </div>
        );
      })}
      {!only && roles.length > 0 && (
        <div className="tag-group">
          <span>Held alone (reads "Sole …")</span>
          <div className="chips">
            {roles.map((tag) => (
              <button type="button" key={tag.id} className={sole.includes(tag.id) ? 'chip on' : 'chip'} onClick={() => set('sole', sole.includes(tag.id) ? sole.filter((id) => id !== tag.id) : [...sole, tag.id])}>
                {tag.label}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

/** Makes a tag out of what was searched for, and puts it on the game. */
function CreateTag({ name, category: only, schema, onCreated }: { name: string; category?: string; schema: Schema; onCreated: (id: string) => void }) {
  const { tags, saveTags } = useWorkspace();
  const [category, setCategory] = useState(only ?? 'genre');
  const [error, setError] = useState<string | null>(null);
  const problem = newTagProblem(tags!, name, schema.reservedTagIds ?? []);
  if (problem) return <p className="warning">{problem}</p>;
  const create = () => {
    const id = tagIdFrom(name);
    saveTags(putTag(tags!, id, { category, label: name })).then(() => onCreated(id), (failure: Error) => setError(failure.message));
  };
  return (
    <div className="tag-new">
      <button type="button" className="small" onClick={create}>
        Create "{name}"
      </button>
      {!only && (
        <>
          in <CategorySelect schema={schema} value={category} onChange={setCategory} label="Category of the new tag" />
        </>
      )}
      {error && <small className="warning">{error}</small>}
    </div>
  );
}

function Cover({ slug, fields, set }: FieldsProps & { slug: string }) {
  const { urlOf, upload } = useWorkspace();
  const cover = coverFrom(fields.img);
  const url = useCoverUrl(cover, urlOf);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <div className="field">
      <span>Cover</span>
      <div className="cover">
        {url ? <img src={url} alt="" /> : <div className="missing">No cover yet</div>}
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
                // Under the game's own name, so a picture that's in use somewhere else too stays as it is there.
                const own = ownCoverPath(slug);
                await upload(own, await toWebp(file), 'image/webp');
                if (cover !== own) set('img', imgOf(own));
              } catch (failure) {
                setError((failure as Error).message);
              } finally {
                setBusy(false);
              }
            }}
          />
          <span>{busy ? 'Uploading…' : 'Replace cover…'}</span>
        </label>
      </div>
      {error && <small className="warning">{error}</small>}
    </div>
  );
}

function HoverClip({ slug }: { slug: string }) {
  const { exists, upload, remove } = useWorkspace();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const has = exists(hoverClipPath(slug));
  return (
    <div className="field">
      <span>Card hover clip</span>
      <small>A short MP4 that plays when someone points at the card. {has ? 'This game has one.' : 'This game has none.'}</small>
      <div className="row">
        <label className="upload">
          <input
            type="file"
            accept="video/mp4"
            disabled={busy}
            onChange={async (event) => {
              const file = event.target.files?.[0];
              if (!file) return;
              setError(null);
              if (file.size > MAX_CLIP_BYTES) return setError(`That clip is ${(file.size / 1048576).toFixed(1)} MB. Convert it with npm run preview:make first.`);
              setBusy(true);
              try {
                await upload(hoverClipPath(slug), file, 'video/mp4');
              } catch (failure) {
                setError((failure as Error).message);
              } finally {
                setBusy(false);
              }
            }}
          />
          <span>{busy ? 'Uploading…' : has ? 'Replace clip…' : 'Add clip…'}</span>
        </label>
        {has && (
          <button type="button" className="danger" onClick={() => remove([hoverClipPath(slug)])}>
            Remove clip
          </button>
        )}
      </div>
      {error && <small className="warning">{error}</small>}
    </div>
  );
}
