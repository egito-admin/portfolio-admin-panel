/** What every form asks for, as it's written in the panel. Everything here is made up. */
import { expect, test } from 'vitest';
import { detailsIn } from '../src/jobs/details.ts';

test('takes one detail from each line, and a link keeps its colons', () => {
  expect(detailsIn('Email: ada@example.com\n\n  Portfolio :  https://ada.example.com:80/a \nhttps://ada.test\nJust words\nPhone:\n')).toEqual([
    { name: 'Email', value: 'ada@example.com' },
    { name: 'Portfolio', value: 'https://ada.example.com:80/a' },
    { name: '', value: 'https://ada.test' },
    { name: '', value: 'Just words' },
  ]);
});
