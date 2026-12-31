/** The jobs with answers to their forms, among the documents. Each opens a page of its own (AnswersPage.tsx). */
import { useCallback, useEffect, useState } from 'react';
import { orderBy } from '../content/order.ts';
import { ago } from '../content/time.ts';
import { loadSheets, type Sheet } from '../jobs/answers.ts';
import { answersPath, jobPath } from '../jobs/route.ts';
import { useNews } from '../news.ts';
import { ListTools } from './ListTools.tsx';
import { Cells, ListRow, ListTable, sortTo, type Column, type Sort } from './ListTable.tsx';
import { useMenu } from './Menu.tsx';
import { TagIcon } from './TagIcon.tsx';
import { useNarrow } from './useNarrow.ts';
import { useStored } from './useStored.ts';

type By = 'name' | 'company' | 'answers' | 'edited';
const SHOWS = { open: 'To send', needs: 'Need you', sent: 'Sent' } as const;
type Show = keyof typeof SHOWS;
const isIn = (sheet: Sheet, show: Show) => (show === 'sent' ? sheet.isSent : !sheet.isSent && (show === 'open' || sheet.needYou > 0));

const COLUMNS: Column<Sheet, By>[] = [
  { sort: 'company', label: 'Company', show: ({ company }) => company },
  { sort: 'answers', label: 'Answers', show: ({ questions }) => questions.length },
  { sort: 'edited', isNewestFirst: true, label: 'Edited', show: ({ editedAt }) => <span title={new Date(editedAt).toLocaleString()}>{ago(editedAt)}</span> },
];
const HEADINGS = [{ sort: 'name' as const, label: 'Job' }, ...COLUMNS];
const VALUE: Record<By, (sheet: Sheet) => string | number> = { name: ({ title }) => title, company: ({ company }) => company, answers: ({ questions }) => questions.length, edited: ({ editedAt }) => editedAt };

export function useSheets() {
  const [sheets, setSheets] = useState<Sheet[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const read = useCallback(() => loadSheets().then((found) => (setSheets(found), setError(null)), (failure: Error) => setError(failure.message)), []);
  useEffect(() => void read(), [read]);
  useNews('jobs', () => void read());
  useNews('claude', () => void read());
  return { sheets, error };
}

export function AnswerSheets({ sheets, error }: ReturnType<typeof useSheets>) {
  const [search, setSearch] = useState('');
  const [show, setShow] = useStored<Show>('answers-show', 'open');
  const [sort, setSort] = useStored<Sort<By>>('answers-sort', { by: 'edited', down: true });
  const [menu, menuFor] = useMenu();
  const narrow = useNarrow();
  if (!sheets) return error ? <p className="error">{error}</p> : <p className="empty">Reading the answers…</p>;
  const words = search.toLowerCase().split(/\s+/).filter(Boolean);
  const found = sheets.filter(({ title, company, questions }) => words.every((word) => [title, company, ...questions].join('\n').toLowerCase().includes(word)));
  const shown = orderBy(found.filter((sheet) => isIn(sheet, show)), sort.down, VALUE[sort.by]);
  const count = (one: Show) => found.filter((sheet) => isIn(sheet, one)).length;
  const open = (path: string) => void (window.location.hash = path);
  const menuOf = (sheet: Sheet) =>
    menuFor(sheet.title, () => [
      { label: 'Open', run: () => open(answersPath(sheet.job)) },
      { label: 'Open in a new tab', run: () => void window.open(`#${answersPath(sheet.job)}`, '_blank') },
      null,
      { label: 'Go to its job', run: () => open(jobPath(sheet.job)) },
    ]);
  return (
    <>
      {menu}
      {error && <p className="error">{error}</p>}
      {narrow ? (
        <ListTools
          label="Search the form answers"
          text={search}
          onText={setSearch}
          groups={[
            { label: 'Show', chosen: show, usual: 'open' as Show, onChoose: setShow, options: (Object.keys(SHOWS) as Show[]).map((id) => ({ id, label: SHOWS[id], count: count(id) })) },
            { label: 'Sort by', chosen: sort.by, onChoose: (by: By) => setSort(sortTo(HEADINGS, by)), options: HEADINGS.map(({ sort: id, label }) => ({ id: id!, label })) },
          ]}
          more={[]}
        />
      ) : (
        <>
          <div className="list-tools">
            <input type="search" aria-label="Search the form answers" placeholder="Search jobs, companies and questions" value={search} onChange={(event) => setSearch(event.target.value)} />
          </div>
          <div className="media-filter" role="group" aria-label="Which form answers">
            {(Object.keys(SHOWS) as Show[]).map((id) => (
              <button key={id} type="button" className={show === id ? 'on' : ''} aria-pressed={show === id} onClick={() => setShow(id)}>
                {SHOWS[id]} <small>{count(id)}</small>
              </button>
            ))}
          </div>
        </>
      )}
      {shown.length ? (
        <ListTable headings={HEADINGS} sort={sort} onSort={setSort} isSortedElsewhere={narrow}>
          {shown.map((sheet) => (
            <ListRow
              key={sheet.job}
              icon={<TagIcon icon="list-check" />}
              name={
                <a className="list-open" href={`#${answersPath(sheet.job)}`}>
                  {sheet.title}
                </a>
              }
              badges={sheet.needYou ? [<span key="needs" className="badge warn">{sheet.needYou === 1 ? '1 needs you' : `${sheet.needYou} need you`}</span>] : []}
              menuFor={sheet.title}
              onMenu={menuOf(sheet)}
            >
              <Cells item={sheet} columns={COLUMNS} />
            </ListRow>
          ))}
        </ListTable>
      ) : (
        <p className="empty">{!sheets.length ? "No form answers yet. When you ask Claude to draft an application, it answers the form's questions here." : 'Nothing here matches.'}</p>
      )}
    </>
  );
}
