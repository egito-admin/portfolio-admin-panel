import { highlightTree, tagHighlighter, tags } from '@lezer/highlight';
import { describe, expect, it } from 'vitest';
import { definitionOf } from '../src/cv/functions.ts';
import { typst } from '../src/cv/highlight.ts';
import { placeOf, stylesAt } from '../src/cv/styles.ts';
import { argumentAt, frameAt, syntaxOf } from '../src/cv/syntax.ts';

const LAYOUT = `#let small = 9pt
#let sm(body) = text(size: small, body)
#let item(above, body) = {
  set par(leading: 1pt)
  block(above: above, body)
}
#let job(name, year, body) = item(6pt)[
  *#name* #h(1fr) #year \\
  #details(body)
]
#let details(body) = {
  set text(size: small)
  // set list(indent: 99pt)
  set list(indent: 5pt)
  body
}
#let loop(body) = loop(body)
#let cv(title: "", body) = {
  set document(title: title)
  set text(font: "Some Font", size: 11pt)
  set par(leading: 2pt)
  show heading.where(level: 1): it => block(
    above: 9pt,
    it.body,
  )
  show heading.where(level: 2): underline
  show link: set text(fill: blue)
  body
}
`;
const CV = `#import "layout.typ": *
#show: cv.with(title: "A title")

= First part
Plain words with a link https://example.com/page and *bold ones*.

#sm[Small words.]
#job("A studio", "2024")[
  - Did a thing that
    takes two lines.
]
== Second level
#set text(fill: red)
Red words. // A note
#loop[Around.]
`;

const at = (words: string, text = CV) => text.indexOf(words) + 1;
const told = (words: string) => stylesAt(CV, at(words), LAYOUT)!.styles.map(({ element, within, rule }) => `${element}: ${within ?? 'here'}/${rule ?? ''}`);

describe('the brackets of a text', () => {
  it('knows which call and argument a place is in', () => {
    const syntax = syntaxOf(CV);
    const frame = frameAt(syntax, at('Did a thing'))!;
    expect([frame.call, frame.open, argumentAt(CV, frame, at('Did a thing'))]).toEqual(['job', '[', 2]);
    const year = frameAt(syntax, at('2024'))!;
    expect(argumentAt(CV, year, at('2024'))).toBe(1);
    const title = frameAt(syntax, at('A title'))!;
    expect([title.call, argumentAt(CV, title, at('A title'))]).toEqual(['cv.with', 'title']);
  });

  it('takes brackets in texts, comments and escapes for what they are', () => {
    expect(definitionOf('#let a = "(["\n#let b = 1', 'a')!.code).toBe('#let a = "(["');
    expect(definitionOf('#let a = [ :( \\] ]\n#let b = 1', 'a')!.code).toBe('#let a = [ :( \\] ]');
    expect(definitionOf('#let a = ( // )\n  1)\n#let b = 1', 'a')!.code).toBe('#let a = ( // )\n  1)');
    expect(definitionOf('#let a = 1', 'a')!.code).toBe('#let a = 1');
  });

  it('gets through text that is still being written', () => {
    for (let end = 0; end <= CV.length; end++) expect(() => stylesAt(CV.slice(0, end), Math.max(0, end - 1), LAYOUT)).not.toThrow();
    for (const odd of [')', ']}', '#', '#(', '"', '/*', '`', '#let', '#job(', '#let f(', '#show:', '= ', '- ']) for (let place = 0; place <= odd.length; place++) expect(() => stylesAt(odd, place, odd)).not.toThrow();
  });
});

describe('where a style comes from', () => {
  it('finds a heading by its level', () => {
    expect(told('First part')).toEqual(['heading: cv/show-heading', 'text: cv/set-text']);
    const second = stylesAt(CV, at('Second level'), LAYOUT)!;
    expect(second.styles.filter(({ element }) => element === 'heading').map(({ code }) => code)).toEqual(['show heading.where(level: 2): underline']);
  });

  it('takes the indentation off the code', () => {
    expect(stylesAt(CV, at('First part'), LAYOUT)!.styles[0]!.code).toBe('show heading.where(level: 1): it => block(\n  above: 9pt,\n  it.body,\n)');
  });

  it('finds what styles plain words, bold ones and links', () => {
    expect(told('Plain words')).toEqual(['text: cv/set-text', 'par: cv/set-par']);
    expect(told('example.com')).toContain('link: cv/show-link');
    expect(stylesAt(CV, at('bold ones'), LAYOUT)!.elements[0]).toBe('strong');
  });

  it('follows a bullet out through every function, closest first, also from its second line', () => {
    const bullet = ['list: details/set-list', 'text: details/set-text', 'text: cv/set-text', 'par: item/set-par', 'par: cv/set-par'];
    expect(told('Did a thing')).toEqual(bullet);
    expect(told('takes two lines')).toEqual(bullet);
  });

  it('shows the function the words go through, with what its names stand for', () => {
    const [first] = stylesAt(CV, at('Small words'), LAYOUT)!.styles;
    expect(first).toMatchObject({ element: 'text', within: 'sm', rule: null, code: '#let sm(body) = text(size: small, body)', values: ['small = 9pt'] });
    expect(told('A studio')[0]).toBe('text: job/');
  });

  it("counts the CV's own rules, only from where they are on", () => {
    expect(told('Red words')[0]).toBe('text: here/set-text');
    expect(told('Plain words')).not.toContain('text: here/set-text');
  });

  it('says nothing about comments, empty lines and code, and never goes around in circles', () => {
    expect(stylesAt(CV, at('A note'), LAYOUT)).toBeNull();
    expect(stylesAt(CV, CV.indexOf('\n\n') + 1, LAYOUT)).toBeNull();
    expect(stylesAt(CV, at('import'), LAYOUT)?.styles ?? []).toEqual([]);
    expect(told('Around')).toContain('text: cv/set-text');
  });

  it('goes back to the same rule', () => {
    for (const style of stylesAt(CV, at('Did a thing'), LAYOUT)!.styles) {
      const place = placeOf(LAYOUT, `${style.within}/${style.rule}`)!;
      expect([place.from, place.to]).toEqual([style.from, style.to]);
    }
    expect(placeOf(LAYOUT, 'cv/show-gone')).toEqual(placeOf(LAYOUT, 'cv'));
    expect(placeOf(LAYOUT, 'gone')).toBeNull();
  });
});

const PAINT = tagHighlighter([
  { tag: tags.keyword, class: 'keyword' },
  { tag: tags.function(tags.variableName), class: 'own' },
  { tag: tags.standard(tags.function(tags.variableName)), class: 'typst' },
  { tag: tags.propertyName, class: 'option' },
  { tag: tags.variableName, class: 'name' },
  { tag: tags.string, class: 'string' },
  { tag: tags.number, class: 'number' },
  { tag: tags.heading, class: 'heading' },
  { tag: tags.strong, class: 'strong' },
  { tag: tags.list, class: 'list' },
  { tag: tags.url, class: 'url' },
  { tag: tags.comment, class: 'comment' },
]);
const painted = (code: string) => {
  const found: string[] = [];
  highlightTree(typst.parser.parse(code), PAINT, (from, to, classes) => found.push(`${classes}:${code.slice(from, to)}`));
  return found;
};

describe('the colors', () => {
  it('tells code from text', () => {
    expect(painted('#set text(size: 9.5pt)')).toEqual(['keyword:#set', 'typst:text', 'option:size', 'number:9.5pt']);
    expect(painted('set text for the show if 9.5pt let')).toEqual([]);
    expect(painted('#sm[if this is set]')).toEqual(['own:#sm']);
  });

  it('keeps to the code over several lines, and to text in its brackets', () => {
    expect(painted('#let a(b) = {\n  set par(leading: 2pt)\n  [let it]\n}\nlet it')).toEqual(['keyword:#let', 'own:a', 'name:b', 'keyword:set', 'typst:par', 'option:leading', 'number:2pt']);
  });

  it('paints the text itself', () => {
    expect(painted('= Title\n- One *two* https://a.b/c // no')).toEqual(['heading:=', 'heading: Title', 'list:-', 'strong:*', 'strong:two', 'strong:*', 'url:https://a.b/c', 'comment:// no']);
    expect(painted('#job("A \\" b", 1)')).toEqual(['own:#job', 'string:"A \\" b"', 'number:1']);
  });

  it('always moves on', () => {
    for (const odd of ['*', '_', '#', '$', '`', '\\', ']', ')', '#)', '#let (', '/', '<', '@', '~', 'h', '#a.', '{']) expect(() => typst.parser.parse(`${odd}\n${odd}${odd} x`)).not.toThrow();
  });
});
