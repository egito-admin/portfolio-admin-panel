/** What Claude did for a request: where it stands, who it goes by, the links that open it, and a text without its edits. */
import { describe, expect, test } from 'vitest';
import { mediaReference, readAttachment } from '../src/attachments.ts';
import { askerOf, chatLink, chatUrlOf, claudeFor, claudePath, claudeRoute, CONNECT_LINK, countDone, detailsOf, isAbout, isAnswered, isCompared, isInPortfolio, kindName, rateText, isRevertible, isUndecided, itemPath, replyText, sameChatLink, saverOf, FORGOTTEN, silence, SILENT, SLOW, standingOf, textKey, toShow, undoClaude, UNSENT, type Action, type ClaudeRequest } from '../src/content/claude.ts';

const NOW = Date.parse('2026-12-24T12:00:00Z');
const ago = (ms: number) => new Date(NOW - ms).toISOString();
const ID = '83bb5852-384d-4c64-92cf-696283d83998';
const request = (change: Partial<ClaudeRequest> = {}): ClaudeRequest => ({
  id: ID, documentId: null, game: 'snake', jobId: null, answerId: null, contextPath: null, addsJob: false, instructions: 'Shorter', askedBy: 'ana', askedAt: ago(60_000),
  startedAt: null, heardAt: null, finishedAt: null, summary: null, outcome: null, reply: null, repliedAt: null, saves: 0, stoppedAt: null, settledAt: null, dismissedAt: null, name: null, leftToDo: null, fromChat: false, chatUrl: null, holds: [], proposed: [], done: [], ...change,
});

const withoutClaude = (text: string, edits: { before: string; after: string }[]) => undoClaude(text, edits).text;

describe('who made an edit', () => {
  test("Claude's edits go by whoever asked, and are never mistaken for them", () => {
    expect(askerOf(claudeFor('ana'))).toBe('ana');
    expect(askerOf(claudeFor(null))).toBeNull();
    expect(askerOf('ana')).toBeUndefined();
    expect(askerOf(null)).toBeUndefined();
    expect(saverOf({ updatedBy: 'ana', throughClaude: true })).toBe(claudeFor('ana'));
    expect(saverOf({ updatedBy: 'ana', throughClaude: false })).toBe('ana');
    expect(saverOf({ updatedBy: null })).toBeNull();
  });
});

describe('where a request stands', () => {
  test('from not sent to done', () => {
    expect(standingOf(request(), NOW)).toBe('waiting');
    expect(standingOf(request({ startedAt: ago(9e5), heardAt: ago(1000) }), NOW)).toBe('working');
    expect(standingOf(request({ startedAt: ago(9e5), heardAt: ago(SILENT) }), NOW)).toBe('quiet');
    expect(standingOf(request({ startedAt: ago(9e5), heardAt: ago(1000), finishedAt: ago(1000) }), NOW)).toBe('done');
    expect(standingOf(request({ startedAt: ago(9e5), heardAt: ago(1000), stoppedAt: ago(1000) }), NOW)).toBe('stopped');
  });

  test('how long it has been silent', () => {
    expect(silence(request(), NOW)).toBe(0);
    expect(silence(request({ startedAt: ago(9e5), heardAt: ago(SLOW) }), NOW)).toBe(SLOW);
    expect(silence(request({ startedAt: ago(-1000) }), NOW)).toBe(0);
    expect(SLOW).toBeLessThan(SILENT);
  });

  test('is shown over its own text only, and one not sent yet only to whoever asked', () => {
    const shown = (change: Partial<ClaudeRequest>, me = 'ana') => toShow([request(change)], { game: 'snake' }, me, NOW).length === 1;
    expect(shown({})).toBe(true);
    expect(shown({}, 'bia')).toBe(false);
    // One that Claude never opened says so, until it's asked again or a day goes by.
    expect(standingOf(request({ askedAt: ago(UNSENT) }), NOW)).toBe('unopened');
    expect(shown({ askedAt: ago(UNSENT) })).toBe(true);
    expect(shown({ askedAt: ago(UNSENT) }, 'bia')).toBe(false);
    expect(shown({ askedAt: ago(FORGOTTEN) })).toBe(false);
    expect(toShow([request({ id: 'again' }), request({ askedAt: ago(UNSENT) })], { game: 'snake' }, 'ana', NOW).map(({ id }) => id)).toEqual(['again']);
    expect(shown({ startedAt: ago(1000), heardAt: ago(1000) }, 'bia')).toBe(true);
    // One that ended early is told to whoever asked, also when it changed nothing, until it's closed.
    expect(shown({ startedAt: ago(9e5), heardAt: ago(9e5) })).toBe(true);
    expect(shown({ startedAt: ago(9e5), heardAt: ago(9e5) }, 'bia')).toBe(false);
    expect(shown({ startedAt: ago(9e5), heardAt: ago(9e5), stoppedAt: ago(1000) })).toBe(false);
    expect(shown({ startedAt: ago(9e5), heardAt: ago(9e5), saves: 1 }, 'bia')).toBe(true);
    expect(toShow([request()], { game: 'other' }, 'ana', NOW)).toEqual([]);
    expect(toShow([request()], { documentId: 'x' }, 'ana', NOW)).toEqual([]);
  });
});

describe('an answer', () => {
  const answered = (change: Partial<ClaudeRequest> = {}) => request({ startedAt: ago(9e5), heardAt: ago(5000), finishedAt: ago(5000), summary: 'Which one?', outcome: 'question', ...change });
  const shown = (change: Partial<ClaudeRequest>, me = 'ana') => toShow([answered(change)], null, me, NOW).length === 1;

  test('stays until it is closed, also after the edits were approved, and shows again with a newer one', () => {
    expect(shown({})).toBe(true);
    expect(shown({ saves: 2, settledAt: ago(1000) })).toBe(true);
    expect(shown({ dismissedAt: ago(1000) })).toBe(false);
    expect(shown({ dismissedAt: ago(9000) })).toBe(true);
    // Someone else's is only told where it changed something.
    expect(shown({}, 'bia')).toBe(false);
    expect(shown({ saves: 1 }, 'bia')).toBe(true);
    expect(shown({ saves: 1, dismissedAt: ago(1000) }, 'bia')).toBe(false);
  });

  test('that was replied to waits to be sent, and is over once Claude opens it again', () => {
    const replied = answered({ repliedAt: ago(1000) });
    expect(standingOf(replied, NOW)).toBe('waiting');
    expect(isAnswered(replied)).toBe(true);
    expect(standingOf(answered({ repliedAt: ago(UNSENT), heardAt: ago(UNSENT + 5000), finishedAt: ago(UNSENT + 5000) }), NOW)).toBe('unopened');
    const opened = answered({ repliedAt: ago(4000), heardAt: ago(1000), finishedAt: null });
    expect(standingOf(opened, NOW)).toBe('working');
    expect(isAnswered(opened)).toBe(false);
  });
});

describe('the links', () => {
  test('hold only the id and the name of the connector', () => {
    expect(chatLink('desktop', ID)).toMatch(/^claude:\/\/claude\.ai\/new\?q=/);
    const words = new URL(chatLink('web', ID)).searchParams.get('q')!;
    expect(words).toContain(ID);
    expect(words).toContain('Portfolio Context');
    expect(Object.fromEntries(new URL(CONNECT_LINK).searchParams)).toEqual({ modal: 'add-custom-connector', connectorName: 'Portfolio Context', connectorUrl: 'https://afoxmfmhwgrfhogeyvbh.supabase.co/functions/v1/career' });
  });

  test('of a chat that exists is kept without the rest of the address, and nothing else is', () => {
    const url = `https://claude.ai/chat/${ID}`;
    for (const pasted of [url, ` ${url}/ `, `${url}?q=1#x`, url.replace(ID, ID.toUpperCase())]) expect(chatUrlOf(pasted), pasted).toBe(url);
    for (const pasted of ['', 'https://claude.ai/new', `http://claude.ai/chat/${ID}`, `https://claude.ai.evil.com/chat/${ID}`, `https://evil.com/?https://claude.ai/chat/${ID}`, `${url}0`]) expect(chatUrlOf(pasted), pasted).toBeNull();
    expect(sameChatLink('desktop', url)).toBe(`claude://claude.ai/chat/${ID}`);
    expect(sameChatLink('web', url)).toBe(url);
    expect(replyText(ID, 'Shorter')).toMatch(/^Shorter\n\n[^]*open_request/);
  });

  test('the request for stars says how many', () => {
    expect(rateText(50, 161)).toContain('to rate 50 of the jobs in my');
    expect(rateText(1, 161)).toContain('to rate 1 of the jobs in my');
    expect(rateText(161, 161)).toContain('to rate all 161 jobs in my');
    expect(rateText(500, 161)).toContain('to rate all 161 jobs in my');
  });

  test('the comparison is found by its address', () => {
    expect(claudeRoute(claudePath(ID))).toEqual({ id: ID, item: null });
    expect(claudeRoute(`${claudePath(ID)}?snake-2`)).toEqual({ id: ID, item: 'snake-2' });
    expect(claudeRoute('/claude/')).toBeNull();
    expect(claudeRoute('/changes')).toBeNull();
  });
});

describe('a text without what Claude changed', () => {
  const BEFORE = 'One.\n- Two\n- Three\n- Four\nFive.\n';
  const AFTER = 'One.\n- Two, by Claude\n- Three, by Claude\n- Four\nFive.\n';
  const run = [{ before: BEFORE, after: AFTER }];

  test('is the one from before when nobody else touched it', () => {
    expect(withoutClaude(AFTER, run)).toBe(BEFORE);
    expect(withoutClaude(AFTER, [])).toBe(AFTER);
  });

  test('keeps what people wrote around it, also in the same line', () => {
    expect(withoutClaude(AFTER.replace('One.', 'One, mine.').replace('- Four', '- Four\n- More'), run)).toBe('One, mine.\n- Two\n- Three\n- Four\n- More\nFive.\n');
    expect(withoutClaude(AFTER.replace('- Two', '- My two'), run)).toBe('One.\n- My two\n- Three\n- Four\nFive.\n');
  });

  test('stays the same once it was undone, and undoing it again changes nothing', () => {
    const undone = withoutClaude(AFTER, run);
    expect(withoutClaude(undone, run)).toBe(undone);
    const later = undone.replace('- Four', '- Four, mine').replace('- Three', '- Three, mine');
    expect(withoutClaude(later, run)).toBe(later);
  });

  test("leaves the pieces someone changed since, and takes out Claude's others", () => {
    expect(withoutClaude(AFTER.replace('Two, by Claude', 'Two, by Clara'), run)).toBe('One.\n- Two, by Clara\n- Three\n- Four\nFive.\n');
  });

  test('puts back what Claude deleted, once', () => {
    const deleted = [{ before: BEFORE, after: BEFORE.replace('- Three\n', '') }];
    expect(withoutClaude(deleted[0]!.after, deleted)).toBe(BEFORE);
    expect(withoutClaude(BEFORE, deleted)).toBe(BEFORE);
  });

  test("takes out Claude's edits from before and after someone else's", () => {
    const first = AFTER;
    const mine = first.replace('Five.', 'Five, mine.');
    const second = mine.replace('- Two, by Claude', '- Two, by Claude again').replace('- Four', '- Four, by Claude');
    const runs = [{ before: BEFORE, after: first }, { before: mine, after: second }];
    expect(withoutClaude(second, runs)).toBe(BEFORE.replace('Five.', 'Five, mine.'));
  });
});

describe('an attachment', () => {
  test('goes as text when it is text, a drawing in an SVG included', async () => {
    expect(await readAttachment(new File(['We make farm games. 🎮'], 'job.md'))).toEqual({ name: 'job.md', type: 'text/plain', content: 'We make farm games. 🎮' });
    expect((await readAttachment(new File(['<svg/>'], 'logo.svg', { type: 'image/svg+xml' }))).type).toBe('text/plain');
  });

  test('says where to add what the connector cannot hold', async () => {
    await expect(readAttachment(new File([new Uint8Array([37, 80, 68, 70, 0, 255])], 'cv.pdf', { type: 'application/pdf' }))).rejects.toThrow(/cv\.pdf can't go from here.*message in Claude/);
    await expect(readAttachment(new File(['a'.repeat(120_001)], 'log.txt'))).rejects.toThrow(/too long/);
    await expect(readAttachment(new File([' \n'], 'empty.txt'))).rejects.toThrow(/is empty/);
  });

  test("points to one of the portfolio's own files by the path a page uses", async () => {
    const clip = await mediaReference('src/content/games/snake/win.mp4', null);
    expect(clip).toEqual({ name: 'snake/win.mp4', type: 'portfolio/clip', content: '' });
    expect(isInPortfolio(clip)).toBe(true);
    expect(isInPortfolio(await readAttachment(new File(['x'], 'snake/win.mp4')))).toBe(false);
    await expect(mediaReference('src/content/games/snake/a.webp', null)).rejects.toThrow(/snake\/a\.webp couldn't be read/);
  });
});

describe('what it did', () => {
  const action = (change: Partial<Action> = {}): Action => ({
    id: 1, action: 'rename', kind: 'cv', item: ID, name: 'Designer', affects: [], madeAt: ago(1000), settledAt: null, revertedAt: null, revertedBy: null,
    isGone: false, isText: false, purpose: null, forJob: false, before: { name: 'Designer' }, after: { name: 'Main' }, ...change,
  });

  test('ties a request to everything it touched, and not only to what it was asked about', () => {
    const both = request({ done: [action(), action({ kind: 'post', item: 'pong' })] });
    expect([{ game: 'snake' }, { game: 'pong' }, { documentId: ID }, { documentId: 'pong' }, { game: ID }].map((subject) => isAbout(both, subject))).toEqual([true, true, true, false, false]);
  });

  test("opens a setting and a picture where they're edited, and tells a setting from a game with its name", () => {
    expect(itemPath({ kind: 'site', item: 'colors' })).toBe('/site?theme');
    expect(itemPath({ kind: 'media', item: 'snake/a.webp' })).toBe('/games/snake');
    expect(itemPath({ kind: 'media', item: 'shared/a.webp' })).toBe('/media?shared');
    expect(textKey({ kind: 'site', item: 'tags' })).not.toBe(textKey({ kind: 'post', item: 'tags' }));
    expect(claudeRoute(`${claudePath(ID)}?${textKey({ kind: 'site', item: 'tags' })}`)).toEqual({ id: ID, item: 'site/tags' });
    expect(countDone({ jobId: null, addsJob: false, done: [], proposed: [{ id: 'p', path: 'a.md', status: 'pending', what: 'edit', updatedAt: ago(0) }] })).toBe('1 proposed for the career context');
  });

  test("names a job's answer, and compares it like any other text", () => {
    const answer = action({ kind: 'answer', action: 'edit', isText: true, name: 'Why us?' });
    expect(`${kindName(answer)} "${answer.name}"`).toBe('answer to "Why us?"');
    expect(itemPath(answer)).toBe(`/answers?answer=${answer.item}`);
    expect([isCompared(answer), isCompared(action({ isText: true })), isCompared(action({ isText: true, isGone: true }))]).toEqual([true, true, false]);
  });

  test('is named on its card when no text there shows it', () => {
    expect(isUndecided(action())).toBe(true);
    expect(isUndecided(action({ isText: true }))).toBe(false);
    // Texts of a job's CV have no card on the Changes page.
    expect(isUndecided(action({ isText: true, forJob: true }))).toBe(true);
    expect(isUndecided(action({ kind: 'post', action: 'delete' }))).toBe(false);
    expect(isUndecided(action({ settledAt: ago(1) }))).toBe(false);
    expect([isRevertible(action({ settledAt: ago(1) })), isRevertible(action({ revertedAt: ago(1) })), isRevertible(action({ isGone: true }))]).toEqual([true, false, false]);
  });

  test('says details in words, without the ids', () => {
    expect(detailsOf({ category: ID, category_name: 'Designer', folder: null, folder_name: null, tags: ['a', 'b'], template: false })).toEqual([
      { label: 'Type', value: 'Designer' }, { label: 'Folder', value: 'none' }, { label: 'Tags', value: 'a, b' }, { label: 'Template', value: 'no' },
    ]);
  });

  test('tells which of its words someone changed since, as both have them', () => {
    const edits = [{ before: 'One.\nTwo.\nThree.\n', after: 'One.\nTwo, by Claude.\nThree, by Claude.\n' }];
    expect(undoClaude('Zero.\nOne.\nTwo, by Clara.\nThree, by Claude.\n', edits)).toEqual({
      text: 'Zero.\nOne.\nTwo, by Clara.\nThree.\n', kept: [{ claude: 'Two, by Claude.', now: 'Two, by Clara.' }],
    });
    expect(undoClaude(edits[0]!.after, edits).kept).toEqual([]);
    // Taken out by someone already, or put back as it was: nothing to show.
    expect(undoClaude('One.\nThree, by Claude.\n', edits).kept).toEqual([]);
    expect(undoClaude(edits[0]!.before, edits).kept).toEqual([]);
  });
});

test('a request says that it added its job, and not that nothing changed', () => {
  const nothing = { done: [], proposed: [], jobId: null, addsJob: false };
  expect(countDone(nothing)).toBe('Nothing was changed');
  expect(countDone({ ...nothing, jobId: 'a', addsJob: true })).toBe('Added the job');
  // Its rating may wait on a card of its own.
  expect(countDone({ ...nothing, jobId: 'a' })).toBe('No drafts were changed');
});
