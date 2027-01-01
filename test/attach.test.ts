import { describe, expect, it } from 'vitest';
import type { CvDocument } from '../src/cv/api.ts';
import { canAttach, copyName, isBase, likelyFirst, names, onlyCopied, slotOf } from '../src/jobs/attach.ts';

const cv = (more: Partial<CvDocument> = {}) => ({ id: 'one', kind: 'cv', purpose: 'cv', isText: false, name: 'Writer CV', job: null, frozenAt: null, sitePath: null, copiedFrom: null, isTemplate: false, status: 'active', ...more }) as CvDocument;

describe('attaching a document to a job', () => {
  it('goes with a job until it is over, and with one that was sent at any time', () => {
    expect(['new', 'ready', 'skipped', 'expired'].map((status) => canAttach({ is_applied: false, status }))).toEqual([true, true, false, false]);
    expect(canAttach({ is_applied: true, status: 'waiting' })).toBe(true);
  });

  it('is one of the four things a job has', () => {
    expect([cv(), cv({ purpose: 'letter' }), cv({ purpose: 'letter', isText: true }), cv({ purpose: 'email', isText: true })].map(slotOf)).toEqual(['cv', 'letter', 'text', 'email']);
  });

  it('takes a copy of what is used somewhere else, and says why', () => {
    expect(onlyCopied(cv(), false)).toBeNull();
    expect([onlyCopied(cv({ job: 'other' }), false), onlyCopied(cv({ frozenAt: '2026-12-01' }), false), onlyCopied(cv({ sitePath: 'cv.pdf' }), false), onlyCopied(cv(), true)]).toEqual(['It belongs to another job', 'It was sent already', "It's on the site", "It's waiting to go on the site"]);
    expect(isBase(cv(), [cv(), cv({ id: 'two' })])).toBe(false);
    expect(isBase(cv(), [cv({ id: 'two', copiedFrom: 'one' })])).toBe(true);
    expect(isBase(cv({ isTemplate: true }), [])).toBe(true);
  });

  it('puts first what says the company in its name', () => {
    expect(names('Email - Tin  Robót', 'Tin Robot')).toBe(true);
    expect([names('Writer CV', 'Tin Robot'), names('Tiny CV', 'Tin'), names('Writer CV', ''), names('Writer CV', '...')]).toEqual([false, false, false, false]);
    expect(likelyFirst(['a', 'b1', 'c', 'b2'], (one) => one.startsWith('b'))).toEqual(['b1', 'b2', 'a', 'c']);
  });

  it('names a copy after the company, inside of what fits', () => {
    expect(copyName('Writer CV', 'Tin Robot')).toBe('Writer CV - Tin Robot');
    expect(copyName('Writer CV - Tin Robot', 'Tin Robot')).toBe('Writer CV - Tin Robot copy');
    expect(copyName('x'.repeat(120), 'Tin Robot')).toHaveLength(120);
    expect(copyName('x'.repeat(120), 'Tin Robot').endsWith(' - Tin Robot')).toBe(true);
  });
});
