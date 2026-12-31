import { describe, expect, it } from 'vitest';
import type { Change } from '../src/api.ts';
import { contextFolderPath, contextPath, contextRoute, editPath } from '../src/content/cardRoute.ts';
import { lineDiff, withContext, wordDiff } from '../src/content/diff.ts';
import { contextCards, cvCard, editCards, editOfCard, filesOf, groupChanges, groupPaths, kindOf, listDifference, proposalOfCard, withRequired, type Group } from '../src/content/groups.ts';
import { hasOtherMarkup } from '../src/content/mdx.ts';
import { themeVariables } from '../src/content/preview.ts';
import type { Action } from '../src/content/claude.ts';
import { canMark, columnOf, sendBackOf } from '../src/content/review.ts';

const AT = '2026-12-24T10:00:00Z';
/** What an edit has before its review goes anywhere. */
const unchanged = { isText: false, isCodeChanged: true, files: [], approvedAt: null, approvedBy: null, goingLiveAt: null };

describe('diff', () => {
  it('marks removed and added lines around the kept ones', () => {
    const rows = lineDiff('a\nb\nc', 'a\nB\nc\nd');
    expect(rows.map((row) => row.kind)).toEqual(['same', 'removed', 'added', 'same', 'added']);
    expect(rows[3]).toMatchObject({ kind: 'same', text: 'c', before: 3, after: 3 });
  });

  it('says which words changed inside an edited paragraph', () => {
    const { before, after } = wordDiff('The robot boots up fast.', 'The robot wakes up fast.');
    expect(before.filter((segment) => segment.changed).map((segment) => segment.text)).toEqual(['boots']);
    expect(after.filter((segment) => segment.changed).map((segment) => segment.text)).toEqual(['wakes']);
  });

  it('folds long stretches of kept lines', () => {
    const before = Array.from({ length: 20 }, (_, n) => `line ${n}`).join('\n');
    const after = before.replace('line 10', 'line ten');
    const shown = withContext(lineDiff(before, after), 2);
    expect(shown.map((row) => row.kind)).toEqual(['gap', 'same', 'same', 'removed', 'added', 'same', 'same', 'gap']);
    expect(shown[0]).toMatchObject({ count: 8 });
  });
});

const change = (path: string, kind: Change['kind'] = 'text'): Change => ({ path, kind, content: '', baseSha: null, updatedBy: null, updatedAt: '', readyAt: null, readyBy: null, approvedAt: null, approvedBy: null, reviewNote: null, notedBy: null, notedAt: null });

describe('commit groups', () => {
  const groups = groupChanges(
    [change('src/content/games/hotel-77.mdx'), change('src/content/games/hotel-77/lobby.webp', 'file'), change('src/content/games/new-one.mdx'), change('src/content/games/order.json'), change('src/config/theme.json')],
    (slug) => ({ 'hotel-77': 'Hotel 77', 'new-one': 'New One' })[slug] ?? slug,
  );

  it("keeps a game's files together and sorts games by title", () => {
    expect(groups.map((group) => [group.label, group.changes.length])).toEqual([
      ['Hotel 77', 2],
      ['New One', 1],
      ['Colors', 1],
      ['Game order', 1],
    ]);
  });

  it('adds the game order when a new game goes in, and says why', () => {
    const { ids, forced } = withRequired(new Set(['game:new-one']), groups, ['new-one']);
    expect([...ids].sort()).toEqual(['file:src/content/games/order.json', 'game:new-one']);
    expect(forced.has('file:src/content/games/order.json')).toBe(true);
  });

  it('adds the new game when the game order goes in', () => {
    const { ids } = withRequired(new Set(['file:src/content/games/order.json']), groups, ['new-one']);
    expect(ids.has('game:new-one')).toBe(true);
    expect(ids.has('game:hotel-77')).toBe(false);
  });

  it('gives each CV of the site a card, and publishes one it adds together with the list', () => {
    const [general, writer, list] = ['public/Roger_Egito_CV.pdf', 'public/Roger_Egito_CV_Writer.pdf', 'src/config/cvs.json'];
    const cvs = groupChanges([change(general, 'file'), change(writer, 'file'), change(list)], (slug) => slug);
    expect(cvs.map((group) => [group.id, group.label, kindOf(group.id)])).toEqual([[cvCard(writer), 'Writer CV', 'cv'], [cvCard(general), 'General CV', 'cv'], [`file:${list}`, 'List of CVs', 'settings']]);
    const need = (id: string) => [...withRequired(new Set([id]), cvs, [], [], undefined, [writer]).ids].sort();
    expect(need(cvCard(general))).toEqual([cvCard(general)]);
    expect(need(cvCard(writer))).toEqual([cvCard(writer), `file:${list}`]);
    expect(need(`file:${list}`)).toEqual([cvCard(writer), `file:${list}`]);
  });

  it("puts the edits to a CV's code in the column of where their review is", () => {
    const edit = { id: 'some-cv', name: 'Main designer CV', kind: 'cv' as const, purpose: 'cv' as const, version: 4, ...unchanged, updatedBy: 'ana', updatedAt: '2026-12-24T10:00:00Z', readyAt: null, readyBy: null, reviewNote: null, notedBy: null, notedAt: null };
    const [editing, review] = editCards([edit, { ...edit, id: 'another', readyAt: '2026-12-24T11:00:00Z', readyBy: 'ana' }]);
    expect([editing.label, kindOf(editing.id), editOfCard(editing.id), columnOf(editing.changes), columnOf(review.changes)]).toEqual(['Main designer CV', 'edit', 'some-cv', 'editing', 'review']);
    expect(editOfCard(cvCard('public/Roger_Egito_CV.pdf'))).toBeNull();
    expect([canMark(editing.changes, 'admin'), canMark(editing.changes, 'moderator')]).toEqual([true, false]);
  });

  it('says on its card what an edit is to', () => {
    const edit = { id: 'one', name: 'One', kind: 'cv' as const, purpose: 'cv' as const, version: 1, ...unchanged, updatedBy: 'ana', updatedAt: '2026-12-24T10:00:00Z', readyAt: null, readyBy: null, reviewNote: null, notedBy: null, notedAt: null };
    expect(editCards([edit, { ...edit, purpose: 'letter' }, { ...edit, kind: 'layout', purpose: 'letter' }]).map(({ what }) => what)).toEqual(['CV', 'Cover letter', 'Layout']);
  });

  it('puts a change to the context in review, and in Editing once it is sent back', () => {
    const proposal = { id: 'some-id', path: '_Career/profile.md', content: 'new', base_version: 1, revision: 2, note: 'Why', author: 'ana', through_app: true, is_draft: false, returned_at: null, returned_by: null, return_note: null, approved_at: null, approved_by: null, going_live_at: null, request_ids: [], updated_at: '2026-12-24T10:00:00Z' };
    const [waiting, sent] = contextCards([proposal, { ...proposal, id: 'another', returned_at: '2026-12-24T11:00:00Z', returned_by: 'roger', return_note: 'Shorter' }]);
    expect([waiting.label, kindOf(waiting.id), proposalOfCard(waiting.id), columnOf(waiting.changes), columnOf(sent.changes)]).toEqual(['_Career/profile.md', 'context', 'some-id', 'review', 'editing']);
    expect(sendBackOf(waiting.changes)).toBeNull();
    expect(sendBackOf(sent.changes)).toEqual({ note: 'Shorter', by: 'roger' });
    expect([editPath(waiting, 'admin'), editPath(waiting, 'moderator')]).toEqual(['/context?file=_Career%2Fprofile.md', null]);
    expect(editPath(waiting, 'admin')).toBe(contextPath('_Career/profile.md'));
    const at = { file: null, version: null, folder: null };
    expect([contextPath('a b/c.md'), contextPath('a.md', 3), contextFolderPath('a/b'), contextFolderPath(''), '/context', '/contexts'].map(contextRoute)).toEqual([{ ...at, file: 'a b/c.md' }, { ...at, file: 'a.md', version: 3 }, { ...at, folder: 'a/b' }, { ...at, folder: '' }, at, null]);
  });

  it('moves every kind of card through the same columns', () => {
    const edit = { id: 'one', name: 'One', kind: 'cv' as const, purpose: 'cv' as const, version: 1, ...unchanged, updatedBy: 'ana', updatedAt: AT, readyAt: AT, readyBy: 'ana', reviewNote: null, notedBy: null, notedAt: null };
    const proposal = { id: 'two', path: 'START.md', content: 'new', base_version: 1, revision: 1, note: '', author: 'ana', through_app: true, is_draft: false, returned_at: null, returned_by: null, return_note: null, approved_at: null, approved_by: null, going_live_at: null, request_ids: [], updated_at: AT };
    const edits = editCards([edit, { ...edit, approvedAt: AT }, { ...edit, approvedAt: AT, goingLiveAt: AT }]);
    const context = contextCards([proposal, { ...proposal, approved_at: AT }, { ...proposal, approved_at: AT, going_live_at: AT }]);
    for (const cards of [edits, context]) expect(cards.map(({ changes }) => columnOf(changes))).toEqual(['review', 'approved', 'live']);
  });

  it('lists what each kind of card changes', () => {
    const edit = { id: 'one', name: 'One', kind: 'cv' as const, purpose: 'cv' as const, version: 1, ...unchanged, updatedBy: 'ana', updatedAt: AT, readyAt: null, readyBy: null, reviewNote: null, notedBy: null, notedAt: null };
    const rename: Action = { id: 7, action: 'rename', kind: 'cv', item: 'one', name: 'One', affects: [], madeAt: AT, settledAt: null, revertedAt: null, revertedBy: null, isGone: false, isText: false, purpose: null, forJob: false, before: { name: 'Zero' }, after: { name: 'One' } };
    const seen = (group: Group) => filesOf(group).map(({ file, what }) => [file, what]);
    const [both, onlyName] = editCards([{ ...edit, files: [{ path: 'photo.png', what: 'Added' }] }, { ...edit, isCodeChanged: false }], () => [rename]);
    expect(seen(both)).toEqual([['code', 'Edited'], ['photo.png', 'Added'], ['claude/7', 'Renamed']]);
    expect(seen(onlyName)).toEqual([['claude/7', 'Renamed']]);
    const proposal = { id: 'two', path: 'START.md', content: 'new' as string | null, base_version: 1, revision: 1, note: '', author: 'ana', through_app: true, is_draft: false, returned_at: null, returned_by: null, return_note: null, approved_at: null, approved_by: null, going_live_at: null, request_ids: [], updated_at: AT };
    expect(contextCards([proposal, { ...proposal, base_version: 0 }, { ...proposal, content: null }]).flatMap(seen)).toEqual([['START.md', 'Edited'], ['START.md', 'Added'], ['START.md', 'Deleted']]);
    expect(seen({ id: 'game:snake', label: 'Snake', changes: [change('src/content/games/snake.mdx'), change('src/content/games/snake.webp', 'file')] })).toEqual([['src/content/games/snake.mdx', 'Edited'], ['src/content/games/snake.webp', 'Uploaded']]);
  });

  it('publishes a post together with a new file it uses from another folder, and only then', () => {
    const uses = (file: string) => ({ ...change('src/content/games/hotel-77.mdx'), content: `<Media image="${file}" alt="">\n\n</Media>` });
    const added = change('src/content/games/shared/logo.webp', 'file');
    const required = (page: Change, file: Change) => withRequired(new Set(['game:hotel-77']), groupChanges([page, file], () => 'Hotel 77'), []);
    expect(groupChanges([added], (slug) => slug)).toMatchObject([{ id: 'shared', label: 'Shared media' }]);
    expect(required(uses('shared/logo.webp'), added).forced.get('shared')).toBe('Hotel 77 uses a new picture or clip from it.');
    expect(required(uses('hotel-77/lobby.webp'), added).ids.has('shared')).toBe(false);
    // Already on the draft: the post builds with the old one until the new one goes out.
    expect(required(uses('shared/logo.webp'), { ...added, baseSha: 'a' }).ids.has('shared')).toBe(false);
  });

  it('leaves a plain reorder on its own', () => {
    expect(withRequired(new Set(['file:src/content/games/order.json']), groups, []).ids.size).toBe(1);
  });

  it('adds the hero games when a deleted game leaves the hero, and not for a plain hero change', () => {
    const deleting = groupChanges(
      [change('src/content/games/hotel-77.mdx', 'delete'), change('src/content/games/order.json'), change('src/content/games/hero.json')],
      (slug) => slug,
    );
    const { ids, forced } = withRequired(new Set(['game:hotel-77']), deleting, ['hotel-77'], ['hotel-77']);
    expect(ids.has('file:src/content/games/hero.json')).toBe(true);
    expect(forced.get('file:src/content/games/hero.json')).toMatch(/out of the hero/);
    expect(withRequired(new Set(['file:src/content/games/hero.json']), deleting, ['hotel-77'], ['hotel-77']).ids.has('game:hotel-77')).toBe(false);
  });

  it('finds the games a list adds or drops', () => {
    expect(listDifference('["a","b"]', '["b","c"]')).toEqual(['c', 'a']);
  });
});

describe('theme colors in the preview', () => {
  it('makes the same variables as the site, so saved colors show before a build', () => {
    const theme = JSON.stringify({ groups: {}, colors: { bg: { value: '#101010' }, backdropDeep: { value: 'rgb(0 0 0 / 0.5)' } } });
    expect(themeVariables(theme)).toBe(':root {\n  --color-bg: #101010;\n  --color-backdrop-deep: rgb(0 0 0 / 0.5);\n}');
  });

  it('skips a value that could break out of the rule, and survives broken JSON', () => {
    expect(themeVariables(JSON.stringify({ colors: { bg: { value: 'red; } body { display: none' } } }))).toBe('');
    expect(themeVariables('{ not json')).toBe('');
  });
});

describe('markup in line-break fields', () => {
  it('allows line breaks and nothing else, the same rule as the site build', () => {
    expect(hasOtherMarkup('BLINC:<br>Requiem<br/>')).toBe(false);
    expect(hasOtherMarkup('Hotel <b>77</b>')).toBe(true);
    expect(hasOtherMarkup('I <3 games')).toBe(true);
    expect(hasOtherMarkup(undefined)).toBe(false);
  });
});

describe('what the draft has and the live site lacks', () => {
  it('groups files by game and setting, with everything else as Code, last', () => {
    const titles: Record<string, string> = { destrua: 'Destrua', 'cursed-blight': 'Cursed Blight' };
    const groups = groupPaths(
      ['src/content/games/destrua.mdx', 'package.json', 'src/config/theme.json', 'src/content/games/cursed-blight/chest.webp', 'src/components/Header.astro', 'src/content/games/destrua.webp'],
      (slug) => titles[slug],
    );
    expect(groups.map((group) => [group.label, group.paths])).toEqual([
      ['Cursed Blight', ['src/content/games/cursed-blight/chest.webp']],
      ['Destrua', ['src/content/games/destrua.mdx', 'src/content/games/destrua.webp']],
      ['Colors', ['src/config/theme.json']],
      ['Code', ['package.json', 'src/components/Header.astro']],
    ]);
  });
});
