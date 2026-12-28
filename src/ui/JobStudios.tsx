/** The studios whose own job boards are read, and what kind of company each one is. */
import { useState } from 'react';
import { orderBy } from '../content/order.ts';
import { ago } from '../content/time.ts';
import { addBoard } from '../jobs/api.ts';
import { boardOf, careersPage, KINDS, READABLE, SHOWN, systemLabel, type Board, type Kind, type Shown } from '../jobs/search.ts';
import { isQuiet, isSearching, nextRead, type Quiet, type Times } from '../jobs/times.ts';
import { Choices } from './Choices.tsx';
import { TimesForm, type Runs } from './JobTimes.tsx';
import { KindIcon } from './KindIcon.tsx';
import { ListTools, sortGroup } from './ListTools.tsx';
import { Cells, ListRow, ListTable, type Column, type Sort } from './ListTable.tsx';
import { useMenu, type MenuItem } from './Menu.tsx';
import { Modal } from './Modal.tsx';
import { BarActions } from './TopBar.tsx';
import { useNarrow } from './useNarrow.ts';

type SortBy = 'name' | 'kind' | 'system' | 'read';
type Change = (id: string, part: Partial<Pick<Board, 'field' | 'is_on'>>) => void;

const isPaused = ({ is_on }: Board, isOn: boolean) => !is_on || !isOn;
function readState({ is_new, read_at }: Board): string {
  if (is_new) return read_at ? 'Being read for the first time' : 'Waiting for its first read';
  return read_at ? ago(read_at) : '';
}

interface Props {
  boards: Board[];
  isOn: boolean;
  times?: Times;
  quiet: Quiet | null;
  onChange: Change;
  /** Null for Admins, since the Owner's sources have the same times. */
  onTimes: ((runs: Runs) => void) | null;
  onSearch: () => void;
  onRemove: (board: Board) => void;
  onAdded: () => void;
}

export function JobStudios({ boards, isOn, times, quiet, onChange, onTimes, onSearch, onRemove, onAdded }: Props) {
  const [menu, menuOf] = useMenu();
  const [shown, setShown] = useState<Shown>('All');
  const [text, setText] = useState('');
  const [sort, setSort] = useState<Sort<SortBy>>({ by: 'name', down: false });
  const [adding, setAdding] = useState(false);
  const [timing, setTiming] = useState(false);
  const isPhone = useNarrow();
  const isBusy = !!times && isSearching(times);
  const found = boards.filter(({ name }) => name.toLowerCase().includes(text.trim().toLowerCase()));
  const valueOf: Record<SortBy, (board: Board) => string | null> = { name: ({ name }) => name, kind: ({ field }) => KINDS[field], system: systemLabel, read: ({ read_at }) => read_at };
  const list = orderBy(found.filter(SHOWN[shown]), sort.down, valueOf[sort.by]);
  const columns: Column<Board, SortBy>[] = [
    { label: 'Kind', sort: 'kind', show: ({ field }) => KINDS[field] },
    { label: 'Job board', sort: 'system', show: systemLabel },
    { label: 'Last read', sort: 'read', isNewestFirst: true, show: (board) => (
        <>
          {isPaused(board, isOn) ? <span className="none">Paused</span> : readState(board)}
          {board.last_error && !isPaused(board, isOn) && <small className="warning">{board.last_error}</small>}
        </>
      ) },
  ];
  const headings = [{ label: 'Studio', sort: 'name' as const }, ...columns];
  const canSearch = isOn && !isBusy && boards.some(({ is_on }) => is_on);
  const shows = (Object.keys(SHOWN) as Shown[]).map((id) => ({ id, label: id, count: found.filter(SHOWN[id]).length, isAside: id === 'Added by itself' || id === 'Not answering' || id === 'Paused' }));
  const itemsOf = (board: Board) => (): MenuItem[] => [
    { label: 'See its jobs ↗', run: () => void window.open(careersPage(board), '_blank', 'noopener') },
    null,
    ...(Object.keys(KINDS) as Kind[]).filter((kind) => kind !== board.field).map((kind) => ({ label: `Move to ${KINDS[kind]}`, run: () => onChange(board.id, { field: kind }) })),
    { label: board.is_on ? 'Pause' : 'Resume', run: () => onChange(board.id, { is_on: !board.is_on }) },
    null,
    { label: 'Remove', danger: true, run: () => onRemove(board) },
  ];
  return (
    <>
      {menu}
      <BarActions>
        <button type="button" className="primary" onClick={() => setAdding(true)}>
          Add a studio
        </button>
      </BarActions>
      {isPhone ? (
        <ListTools
          label="Search studios"
          text={text}
          onText={setText}
          groups={[{ label: 'Show', options: shows, chosen: shown, usual: 'All', onChoose: (id: Shown) => setShown(id) }, sortGroup(headings, sort, setSort)]}
          more={times && [...(canSearch ? [{ label: 'Search now', run: onSearch }] : []), ...(onTimes ? [{ label: 'Times', run: () => setTiming(true) }] : [])]}
        />
      ) : (
        <>
          <div className="list-tools">
            <input type="search" value={text} onChange={(event) => setText(event.target.value)} placeholder="Search studios" aria-label="Search studios" />
            {times && (
              <span className="list-asides">
                <button type="button" disabled={!canSearch} onClick={onSearch}>
                  {isBusy ? 'Searching…' : 'Search now'}
                </button>
                {onTimes && (
                  <button type="button" onClick={() => setTiming(true)}>
                    Times
                  </button>
                )}
              </span>
            )}
          </div>
          <Choices label="Which studios to show" chosen={shown} onChoose={setShown} options={shows} />
        </>
      )}
      {isOn && times?.next_at && <p className="hint">Next read: {nextRead(times)}</p>}
      {list.length === 0 ? (
        <p className="empty">{boards.length ? 'No studio here.' : 'No studios yet.'}</p>
      ) : (
        <ListTable headings={headings} sort={sort} onSort={setSort} isSortedElsewhere={isPhone}>
          {list.map((board) => (
            <ListRow
              key={board.id}
              icon={<KindIcon kind={board.field} />}
              name={
                <a className="list-open" href={careersPage(board)} target="_blank" rel="noreferrer" title={`Its jobs on ${systemLabel(board)}`}>
                  {board.name}
                </a>
              }
              badges={[
                ...(board.is_auto
                  ? [
                      <span key="auto" className="badge" title="It had a job that matched, so its board was added to the list.">
                        Added by itself
                      </span>,
                    ]
                  : []),
                ...(board.last_error && !isPaused(board, isOn)
                  ? [
                      <span key="error" className="badge warn">
                        Not answering
                      </span>,
                    ]
                  : []),
              ]}
              menuFor={board.name}
              onMenu={menuOf(board.name, itemsOf(board))}
            >
              <Cells item={board} columns={columns} />
            </ListRow>
          ))}
        </ListTable>
      )}
      {timing && times && onTimes && <TimesForm title="When the studios are read" times={times} quiet={quiet} onSave={onTimes} onClose={() => setTiming(false)} />}
      {adding && <AddStudio onAdded={onAdded} onClose={() => setAdding(false)} />}
    </>
  );
}

function AddStudio({ onAdded, onClose }: { onAdded: () => void; onClose: () => void }) {
  const [name, setName] = useState('');
  const [address, setAddress] = useState('');
  const [kind, setKind] = useState<Kind>('games');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const board = boardOf(address);
  const add = async () => {
    if (!board) return;
    setBusy(true);
    setError(null);
    try {
      await addBoard({ ...board, name: name.trim(), field: kind });
      onAdded();
      onClose();
    } catch (failure) {
      setError((failure as Error).message);
      setBusy(false);
    }
  };
  return (
    <Modal title="Add a studio" onClose={onClose}>
      <form onSubmit={(event) => (event.preventDefault(), void add())}>
        <label className="field">
          <span>Address of its job board, or of one of its jobs there</span>
          <input autoFocus required value={address} placeholder="https://jobs.lever.co/studio" onChange={(event) => setAddress(event.target.value)} />
          <small className="hint">
            {board ? `Found "${board.slug}" on ${systemLabel(board)}.` : address.trim() ? "This address isn't from a job board the panel can read. On a studio's own site, open one of its jobs and look for the address of the page that takes the application." : `It can be on ${READABLE.join(', ')}.`}
          </small>
        </label>
        <label className="field">
          <span>Name</span>
          <input required maxLength={120} value={name} onChange={(event) => setName(event.target.value)} />
        </label>
        <label className="field">
          <span>Kind of company</span>
          <select value={kind} onChange={(event) => setKind(event.target.value as Kind)}>
            {Object.entries(KINDS).map(([id, label]) => (
              <option key={id} value={id}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <p className="hint">The jobs it has open now are saved without an alert. Only newer ones alert.</p>
        {error && <p className="error">{error}</p>}
        <div className="row modal-actions">
          <button type="button" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="primary" disabled={busy || !board || !name.trim()}>
            Add
          </button>
        </div>
      </form>
    </Modal>
  );
}
