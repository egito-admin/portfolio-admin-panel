import { describe, expect, it } from 'vitest';
import { SILENT, UNSENT } from '../src/content/claude.ts';
import { addWords, askedText, askOf, draftWords, wantWords } from '../src/jobs/draft.ts';

describe('what Claude is asked to draft', () => {
  it('is all of it, or only what was ticked, always in the same order', () => {
    expect(draftWords(['answers', 'cv', 'letter'], '', false)).toBe('Draft the CV, the cover letter, and the answers to the form.');
    expect(draftWords(['letter', 'cv'], '', false)).toBe('Only draft the CV and the cover letter. Leave out the answers to the form.');
    expect(draftWords(['cv'], '  Mention Snake. ', false)).toBe('Only draft the CV. Leave out the cover letter and the answers to the form.\n\nMention Snake.');
  });
  it('keeps what a job has already', () => {
    expect(draftWords(['letter'], 'Make it shorter.', true)).toMatch(/^Only draft the cover letter\.[^]*keep that as it is[^]*Make it shorter\.$/);
  });
  it('has an email only when it was asked for', () => {
    expect(draftWords(['cv', 'letter', 'answers', 'email'], '', false)).toBe('Draft the CV, the cover letter, the email, and the answers to the form.');
    expect(draftWords(['email'], '', false)).toBe('Only draft the email. Leave out the CV, the cover letter, and the answers to the form.');
  });
  it('goes in one message: one job by its request, several by their list', () => {
    const asked = { request: '3f2a91bc-1111-4111-8111-111111111111', waiting: 5 };
    expect(askedText(1, asked)).toContain(asked.request);
    expect(askedText(3, asked)).toMatch(/draft the 5 job applications I picked[^]*list_jobs/);
    expect(askedText(3, asked)).not.toContain(asked.request);
  });
});

describe('what Claude is asked for a new job', () => {
  it('says where its post is, and what to do after adding it', () => {
    const words = addWords({ url: 'https://driftwood.test/1', hasText: true, images: 2, wants: ['rate', 'letter'], note: ' Mention Snake. ' });
    expect(words).toMatch(/^Add this job to the panel\. Its link: https:\/\/driftwood\.test\/1 The text of its post is attached\. The attached images show its post\.\n\nRate it by its post, and ignore the rating/);
    expect(words).toMatch(/Only draft the cover letter\.[^]*Mention Snake\.$/);
  });
  it('can be only adding it', () => {
    expect(addWords({ url: '', hasText: false, images: 1, wants: [], note: '' })).toBe("Add this job to the panel. The attached image shows its post.\n\nDon't rate it.\n\nDon't draft anything.");
    expect(wantWords(['email'], '')).toBe("Don't rate it.\n\nOnly draft the email. Leave out the CV, the cover letter, and the answers to the form.");
  });
});

describe('where a job is with Claude', () => {
  const NOW = Date.parse('2026-12-27T12:00:00Z');
  const ago = (ms: number) => new Date(NOW - ms).toISOString();
  const row = (more: object) => ({ id: 'r', askedBy: 'me', askedAt: ago(UNSENT * 4), startedAt: null, heardAt: null, finishedAt: null, stoppedAt: null, repliedAt: null, outcome: null, dismissedAt: null, ...more }) as Parameters<typeof askOf>[0];
  const state = (more: object) => askOf(row(more), NOW)?.state ?? null;
  const started = { startedAt: ago(SILENT * 2), heardAt: ago(1000) };
  const finished = { ...started, finishedAt: ago(1000) };

  it('waits for its turn, however long that takes', () => expect(state({})).toBe('asked'));
  it('is being drafted, until Claude goes silent', () => {
    expect(state(started)).toBe('working');
    expect(state({ ...started, heardAt: ago(SILENT + 1) })).toBe('quiet');
  });
  it('says when a person has to look, until they close it or answer', () => {
    expect(state({ ...finished, outcome: 'done' })).toBeNull();
    expect(state({ ...finished, outcome: 'partly' })).toBe('partly');
    expect(state({ ...finished, outcome: 'blocked' })).toBe('needs');
    expect(state({ ...finished, outcome: 'question', repliedAt: ago(0) })).toBe('asked');
    expect(state({ ...finished, outcome: 'blocked', dismissedAt: ago(0) })).toBeNull();
    expect(state({ ...started, stoppedAt: ago(0) })).toBeNull();
  });
});
