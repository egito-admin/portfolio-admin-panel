/** Emails: the lines on top, the look that's pasted in Outlook, and what keeps one from going out. */
import { collab, receiveUpdates } from '@codemirror/collab';
import { ChangeSet, EditorState } from '@codemirror/state';
import { describe, expect, test } from 'vitest';
import { checkEmail, checkMessage } from '../src/cv/checks.ts';
import { attachedIn, attachedLine, BLANK_EMAIL, emailHtml, emailOf, fieldEdit, linesOf, plainBody, readable, withHead } from '../src/cv/email.ts';
import { emailLook } from '../src/cv/emailLook.ts';

const ID = '8e28927c-7190-46a1-8042-f5788099436d';
const EMAIL = `To: jobs@driftwood.test\nSubject: Writer, Roger Egito\nAttachments: My CV <${ID}>\n\nHi team,\n\nI write **quests**.\n\nBest regards,\nRoger Egito\n[Portfolio](https://roger-egito.github.io)`;
const edited = (text: string, edit: { from: number; to: number; insert: string }) => text.slice(0, edit.from) + edit.insert + text.slice(edit.to);

describe('the lines on top', () => {
  test('are read with where the body starts', () => {
    const email = emailOf(EMAIL)!;
    expect(email.fields).toEqual({ To: 'jobs@driftwood.test', Subject: 'Writer, Roger Egito', Attachments: `My CV <${ID}>` });
    expect(EMAIL.slice(email.at)).toBe(email.body);
    expect(email.body.startsWith('Hi team,')).toBe(true);
  });
  test("aren't there in a letter, and can be added", () => {
    expect(emailOf('Hi team,\n\nHello.')).toBeNull();
    expect(emailOf('\nTo: a@b.co')).toBeNull();
    expect(emailOf(withHead('Hi team,'))!.body).toBe('Hi team,');
    expect(withHead(EMAIL)).toBe(EMAIL);
    expect(emailOf(BLANK_EMAIL)!.fields).toEqual({ To: '', Cc: '', Subject: '', Attachments: '' });
  });
  test('keep a space being typed at the end of one', () => {
    expect(emailOf(edited(EMAIL, fieldEdit(EMAIL, 'Subject', 'Writer ')))!.fields.Subject).toBe('Writer ');
  });
  test('change one by one, and a missing one goes after the others', () => {
    const next = edited(EMAIL, fieldEdit(EMAIL, 'Cc', 'ana@driftwood.test'));
    expect(emailOf(next)!.fields.Cc).toBe('ana@driftwood.test');
    expect(emailOf(next)!.body).toBe(emailOf(EMAIL)!.body);
    expect(emailOf(edited(EMAIL, fieldEdit(EMAIL, 'To', 'a@b.co\nx')))!.fields.To).toBe('a@b.co x');
  });
  test('name what goes with it by its id', () => {
    const files = [{ id: ID, name: 'My CV, short' }];
    expect(attachedIn(attachedLine(files))).toEqual([{ id: ID, name: 'My CV short' }]);
    expect(readable(EMAIL)).toContain('Attachments: My CV\n');
  });
});

describe('the look', () => {
  test('is on each paragraph, and the signature stands apart', () => {
    const html = emailHtml(emailOf(EMAIL)!.body);
    expect(html).toContain('<strong>quests</strong>');
    expect(html).toContain('<strong>Roger Egito</strong>');
    expect(html).toContain('<a href="https://roger-egito.github.io"');
    expect(html).not.toMatch(/class=|<style/);
  });
  test('never lets the words be code', () => {
    expect(emailHtml('Hi <b>all</b> & co,')).toContain('Hi &lt;b&gt;all&lt;/b&gt; &amp; co,');
    expect(emailHtml('[x](javascript:alert) y')).not.toContain('<a ');
  });
  test('keeps a list in one piece and its lines apart from the text', () => {
    expect(emailHtml('I made:\n- Snake\n- *Ludo*\n\nThanks').match(/<li/g)).toHaveLength(2);
    expect(emailHtml('- Snake\n\n- Ludo').match(/<ul/g)).toHaveLength(1);
  });
  test("doesn't take a greeting or a sentence for the closing", () => {
    expect(linesOf('Hi team,\nI write quests.').map(({ is }) => is)).toEqual(['text', 'text']);
    expect(linesOf('Hi,\n\nThanks,\n\nRoger\nSite').map(({ is }) => is)).toEqual(['text', 'empty', 'text', 'empty', 'name', 'reach']);
  });
  test('comes off for a place that only takes text', () => {
    expect(plainBody('See **my** [site](https://a.co), or me@a.co')).toBe('See my site (https://a.co), or me@a.co');
  });
});

test('stops one with something wrong or missing', () => {
  const levels = (content: string, hasFile = true) => Object.fromEntries(checkEmail({ content, rules: { never: ['Nope'], companies: [] }, hasFile: () => hasFile }).map(({ id, level }) => [id, level]));
  expect(Object.values(levels(EMAIL)).every((level) => level === 'ok')).toBe(true);
  expect(levels(EMAIL, false).files).toBe('block');
  expect(levels('To: Ana\nSubject: \n\nMy CV is attached, [Name].')).toMatchObject({ addresses: 'block', subject: 'block', promise: 'warn', left: 'warn' });
});

test('a direct message needs no subject, and says what is left to fill in', () => {
  const levels = Object.fromEntries(checkMessage({ content: 'Hi [Name], I applied.', rules: { never: [], companies: [] } }).map(({ id, level }) => [id, level]));
  expect(levels).toMatchObject({ empty: 'ok', left: 'warn' });
  expect(levels).not.toHaveProperty('subject');
});

describe('the text box', () => {
  const state = EditorState.create({ doc: EMAIL, extensions: [collab(), emailLook] });
  const at = emailOf(EMAIL)!.at;
  test('keeps what is typed in the body off the lines on top', () => {
    const next = state.update({ changes: { from: 0, to: EMAIL.length } }).state;
    expect(next.doc.toString()).toBe(EMAIL.slice(0, at));
    expect(state.update({ changes: { from: at, insert: 'Oh. ' } }).state.doc.toString().slice(at)).toMatch(/^Oh\. Hi team/);
  });
  test('keeps the cursor in the body', () => {
    expect(state.update({ selection: { anchor: 0 } }).state.selection.main.head).toBe(at);
  });
  test('takes in what others change on top', () => {
    const changes = ChangeSet.of(fieldEdit(EMAIL, 'Subject', 'Theirs'), EMAIL.length);
    expect(emailOf(receiveUpdates(state, [{ changes, clientID: 'other' }]).state.doc.toString())!.fields.Subject).toBe('Theirs');
  });
});
