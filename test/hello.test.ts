import { describe, expect, it } from 'vitest';
import { HelloMatcher } from '../src/content/hello.ts';

describe('HelloMatcher', () => {
  it('takes a hello sent before the load, however long the load took', () => {
    const match = new HelloMatcher();
    match.hello();
    expect(match.load()).toBeNull();
  });

  it('waits for a hello sent after the load', () => {
    const match = new HelloMatcher();
    const load = match.load()!;
    match.hello();
    expect(match.silent(load)).toBe(false);
  });

  it('calls a load with no hello silent', () => {
    const match = new HelloMatcher();
    const load = match.load()!;
    expect(match.silent(load)).toBe(true);
  });

  it('gives a page without the bridge no credit for the page before it', () => {
    const match = new HelloMatcher();
    match.hello();
    match.load();
    const load = match.load()!;
    expect(match.silent(load)).toBe(true);
  });

  it('leaves an older load to the newer one', () => {
    const match = new HelloMatcher();
    const first = match.load()!;
    const second = match.load()!;
    expect(match.silent(first)).toBe(false);
    expect(match.silent(second)).toBe(true);
  });

  it('keeps pages in a row of live and dev orders apart', () => {
    const match = new HelloMatcher();
    match.hello();
    expect(match.load()).toBeNull();
    const dev = match.load()!;
    match.hello();
    expect(match.silent(dev)).toBe(false);
    match.hello();
    expect(match.load()).toBeNull();
  });
});
