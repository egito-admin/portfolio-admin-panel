import { describe, expect, test } from 'vitest';
import { isReformatted, renderMarkdown } from '../src/content/markdown.ts';

const render = (text: string) => renderMarkdown(text, '_Career/projects/snake.md').trim();

describe('a context file as formatted text', () => {
  test('has headings, lists and tables', () => {
    expect(render('# Snake\n\n- one\n- two')).toBe('<h1>Snake</h1>\n<ul>\n<li>one</li>\n<li>two</li>\n</ul>');
    expect(render('| A | B |\n|---|---|\n| 1 | 2 |')).toContain('<td>2</td>');
  });

  test('never runs or loads what someone wrote in it', () => {
    expect(render('<img src=x onerror=alert(1)>')).toBe('<p>&lt;img src=x onerror=alert(1)&gt;</p>');
    expect(render('[a](javascript:alert(1))')).not.toContain('<a');
    expect(render('![a](https://example.com/a.png)')).not.toContain('<img');
  });

  test('links to websites and to the other files, from its own folder', () => {
    expect(render('[a](https://example.com)')).toContain('<a href="https://example.com" target="_blank" rel="noreferrer">');
    expect(render('[a](../profile.md)')).toContain('href="#/context?file=_Career%2Fprofile.md"');
    expect(render('[a](my%20game.md#top)')).toContain('href="#/context?file=_Career%2Fprojects%2Fmy%20game.md"');
    for (const nowhere of ['[a](#top)', '[a](picture.png)', '[a](//example.com)', '[a](%ff.md)']) expect(render(nowhere)).toBe('<p><a>a</a></p>');
  });
});

describe('what marked words leave out', () => {
  test('is formatting, a link or a heading that changed around the same words', () => {
    expect(isReformatted('Made *in* Unity.', 'Made **in** Unity.')).toBe(true);
    expect(isReformatted('[a](https://one.com)', '[a](https://two.com)')).toBe(true);
    expect(isReformatted('## Rules', '### Rules')).toBe(true);
  });

  test("isn't a changed word, another line break or a block that moved down", () => {
    expect(isReformatted('Made in 2024.', 'Made in 2025.')).toBe(false);
    expect(isReformatted('Made in\nUnity.', 'Made in Unity.')).toBe(false);
    expect(isReformatted('**One.**', 'Zero.\n\n**One.**')).toBe(false);
  });
});
