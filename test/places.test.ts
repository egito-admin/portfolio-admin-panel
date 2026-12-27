/** The time zones of locations written in many ways. */
import { expect, test } from 'vitest';
import { clocksOf, clockText, countriesOf, timesAt } from '../src/jobs/places.ts';

const NOW = new Date('2026-12-26T21:05:00Z');

test.each<[string, string[]]>([
  ['Oslo, Norway', ['Europe/Oslo']],
  ['Remote - UK', ['Europe/London']],
  ['Krak\u00f3w, Poland (Hybrid)', ['Europe/Warsaw']],
  ['Lodz, Poland', ['Europe/Warsaw']],
  ['S\u00e3o Paulo, S\u00e3o Paulo, Brazil', ['America/Sao_Paulo']],
  ['Austin, TX', ['America/Chicago']],
  ['Renton, Washington, United States', ['America/Los_Angeles']],
  ['Washington, DC', ['America/New_York']],
  ['London, Ontario', ['America/Toronto']],
  ['Vancouver, CA', ['America/Vancouver']],
  ['Irvine, CA', ['America/Los_Angeles']],
  ['Tbilisi, Georgia', ['Asia/Tbilisi']],
  ['Atlanta, Georgia', ['America/New_York']],
  ['Tenerife, Spain', ['Atlantic/Canary']],
  ['Madrid, Spain; Lisbon, Portugal | Remote, France', ['Europe/Madrid', 'Europe/Lisbon']],
  // It could be in Germany or in Delaware, and in Italy or in Bosnia.
  ['Dresden, DE', []],
  ['Casamassima (BA)', []],
  ['Remote', []],
  ['', []],
])('%s is in %o', (location, zones) => {
  expect(clocksOf(location, NOW).clocks.map(({ zone }) => zone)).toEqual(zones);
});

test.each<[string, string[]]>([
  ['Oslo, Norway', ['Norway']],
  ['Remote - UK', ['United Kingdom']],
  ['Austin, TX', ['United States']],
  ['Remote, United States', ['United States']],
  ['London, Ontario', ['Canada']],
  ['Vancouver, CA', ['Canada']],
  ['Berlin', ['Germany']],
  ['Moscow, Russia', ['Russia']],
  ['Tbilisi, Georgia', ['Georgia']],
  ['Atlanta, Georgia', ['United States']],
  ['Paris, France', ['France']],
  ['Madrid, Spain; Barcelona, Spain; Lisbon, Portugal', ['Spain', 'Portugal']],
  ['Dresden, DE', []],
  ['Europe', []],
  ['Remote', []],
  ['', []],
])('%s is in the countries %o', (location, countries) => {
  expect(countriesOf(location)).toEqual(countries);
});

test('names the city, not only its country', () => {
  for (const [place, city] of [['Berlin, Germany', 'Berlin'], ['Paris, France', 'Paris'], ['Remote, Germany', 'Germany']] as const) expect(clocksOf(place, NOW).clocks.map((clock) => clock.place)).toEqual([city]);
});

test('says when a country has several time zones, unless the text says where in it', () => {
  expect(timesAt('Remote, United States', NOW)).toEqual(['United States has several time zones']);
  expect(clocksOf('Remote, United States; Boston, MA', NOW)).toEqual({ clocks: [{ place: 'Boston', zone: 'America/New_York' }], unclear: [] });
});

test('says the time there, and how far it is from here', () => {
  const at = (zone: string) => clockText({ place: 'There', zone }, NOW, 'America/Sao_Paulo');
  expect(at('Europe/Oslo')).toBe('There: 10:05 PM, GMT+1, 4 hours ahead of you');
  expect(at('America/New_York')).toBe('There: 4:05 PM, GMT-5, 2 hours behind you');
  expect(at('Asia/Calcutta')).toBe('There: 2:35 AM on Sunday, GMT+5:30, 8.5 hours ahead of you');
  expect(at('America/Bahia')).toBe('There: 6:05 PM, GMT-3, the same time as you');
});
