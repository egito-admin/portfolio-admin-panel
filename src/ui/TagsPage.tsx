/**
 * Every tag a game can have, under its category, with how many games use it. A click opens
 * its settings (TagSettings.tsx). The categories themselves are the site's code, since each
 * has its own place and look there.
 */
import { useCallback, useMemo, useState } from 'react';
import { pageTitle } from '../content/mdx.ts';
import { tagUses } from '../content/tags.ts';
import { useWorkspace } from '../workspace.tsx';
import { ListTools } from './ListTools.tsx';
import { Popover } from './Popover.tsx';
import { TagIcon } from './TagIcon.tsx';
import { NewTag, TagSettings } from './TagSettings.tsx';
import { BarActions } from './TopBar.tsx';
import { useNarrow } from './useNarrow.ts';

const FILTERS = ['All', 'Used', 'Unused'] as const;

/** What's open: one tag's settings, or the form for a new one, next to what was clicked. */
type Open = { anchor: DOMRect } & ({ id: string } | { name?: string; category?: string });

export function TagsPage() {
  const ws = useWorkspace();
  const narrow = useNarrow();
  const [filter, setFilter] = useState<(typeof FILTERS)[number]>('All');
  const [search, setSearch] = useState('');
  const [open, setOpen] = useState<Open | null>(null);
  const close = useCallback(() => setOpen(null), []);
  const uses = useMemo(() => tagUses(ws.pages), [ws.pages]);
  const { tags, schema } = ws;

  const head = (
    <div className="page-head">
      <h1>Tags</h1>
      <p>Everything a game can be tagged with, by category. Click a tag to rename it, change its icon, or choose its games.</p>
    </div>
  );
  if (!schema || !tags) {
    return (
      <div className="page">
        {head}
        <p className="empty">{schema ? "The draft doesn't keep its tags in a file yet, so they can't be edited here. That comes with the site's next update." : 'Tags load from the site.'}</p>
      </div>
    );
  }

  const order = ws.order();
  const games = [...ws.pages]
    .map(([slug, text]) => ({ slug, text, title: pageTitle(text) ?? slug }))
    .sort((a, b) => (order.indexOf(a.slug) + 1 || Infinity) - (order.indexOf(b.slug) + 1 || Infinity));
  const wanted = search.trim().toLowerCase();
  const count = (id: string) => uses.get(id)?.length ?? 0;
  const inFilter = (id: string, which: (typeof FILTERS)[number]) => which === 'All' || count(id) > 0 === (which === 'Used');
  const found = schema.tags.filter((tag) => tag.label.toLowerCase().includes(wanted) || tag.id.includes(wanted));
  const shown = found.filter((tag) => inFilter(tag.id, filter));
  const countIn = (which: (typeof FILTERS)[number]) => found.filter((tag) => inFilter(tag.id, which)).length;
  const at = (event: { currentTarget: HTMLElement }) => event.currentTarget.getBoundingClientRect();

  const newTag = (
    <button type="button" className="primary" onClick={(event) => setOpen({ anchor: at(event), name: shown.length ? '' : search.trim() })}>
      New tag
    </button>
  );

  return (
    <div className="page">
      {head}
      {narrow ? (
        <>
          <BarActions>{newTag}</BarActions>
          <ListTools label="Search tags" text={search} onText={setSearch} groups={[{ label: 'Show', options: FILTERS.map((id) => ({ id, label: id, count: countIn(id) })), chosen: filter, usual: 'All', onChoose: (id: (typeof FILTERS)[number]) => setFilter(id) }]} />
        </>
      ) : (
        <div className="media-bar">
          <div className="media-filter" role="group" aria-label="Which tags to show">
            {FILTERS.map((name) => (
              <button key={name} type="button" className={filter === name ? 'on' : ''} aria-pressed={filter === name} onClick={() => setFilter(name)}>
                {name} ({countIn(name)})
              </button>
            ))}
          </div>
          <input type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search tags" aria-label="Search tags" />
          {newTag}
        </div>
      )}

      {shown.length === 0 && <p className="empty">{wanted ? `No tag here matches "${search.trim()}".` : 'No tags here.'}</p>}
      {schema.categories.map((category) => {
        const own = shown.filter((tag) => tag.category === category.id).sort((a, b) => a.label.localeCompare(b.label));
        if (!own.length) return null;
        return (
          <section key={category.id}>
            <div className="media-head">
              <h2>{category.plural}</h2>
              <button type="button" className="small" aria-label={`New tag in ${category.plural}`} title={`New tag in ${category.plural}`} onClick={(event) => setOpen({ anchor: at(event), category: category.id })}>
                +
              </button>
            </div>
            <div className="chips tag-list">
              {own.map((tag) => {
                const icon = category.icons ? tags[tag.id]?.icon : undefined;
                const games = count(tag.id);
                return (
                  <button
                    key={tag.id}
                    type="button"
                    className={`chip${games ? '' : ' unused'}${open && 'id' in open && open.id === tag.id ? ' on' : ''}`}
                    title={games ? `In ${games} game${games === 1 ? '' : 's'}` : 'No game uses it'}
                    onClick={(event) => setOpen({ anchor: at(event), id: tag.id })}
                  >
                    {icon && <TagIcon icon={icon} />}
                    {tag.label}
                    <small>{games}</small>
                  </button>
                );
              })}
            </div>
          </section>
        );
      })}

      {open && 'id' in open && tags[open.id] && <TagSettings key={open.id} id={open.id} tags={tags} schema={schema} games={games} anchor={open.anchor} narrow={narrow} onClose={close} />}
      {open && !('id' in open) && (
        <Popover title="New tag" anchor={narrow ? null : open.anchor} sheet={narrow} onClose={close}>
          <NewTag tags={tags} schema={schema} name={open.name} category={open.category} onCreated={(id) => setOpen({ anchor: open.anchor, id })} />
        </Popover>
      )}
    </div>
  );
}
