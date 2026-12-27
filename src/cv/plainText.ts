/**
 * A letter as only words, for an email or a form's box, and words as Typst code. Typst itself
 * reads the letter, so its layout's own functions, like the one for a game's link, come out as
 * what they show. Its layout's header stays out: an email has no use for it. So do the tags that
 * say where a visit came from (utm_source): here the whole address shows, and a clean one looks safer.
 */
import type { Source } from './files.ts';

/** No file of a CV can be called these: the panel refuses names it uses itself (files.ts). */
const MAIN = '/.plain-text.typ';
const LAYOUT = '/.layout.typ';

/** Walks through what the letter is made of, and gathers its words. */
const READER = String.raw`#let untagged(to) = to.replace(regex("utm_[a-z]+=[^&#]*&?"), "").replace(regex("[?&]+(#|$)"), it => it.captures.first())
#let words(it) = {
  if it == none { return "" }
  if type(it) == str { return it }
  if type(it) == array {
    let number = 0
    let all = ""
    for part in it {
      if type(part) == content and part.func() == enum.item {
        number = if part.at("number", default: auto) in (auto, none) { number + 1 } else { part.number }
        all += "\n" + str(number) + ". " + words(part.body) + "\n"
      } else {
        all += words(part)
      }
    }
    return all
  }
  if type(it) != content { return str(it) }
  let kind = repr(it.func())
  if kind in ("space", "h") { return " " }
  if kind == "linebreak" { return "\n" }
  if kind in ("parbreak", "v") { return "\n\n" }
  if kind == "smartquote" { return if it.at("double", default: true) { "\"" } else { "'" } }
  if kind == "link" {
    let shown = words(it.body)
    let to = if type(it.dest) == str { untagged(it.dest) } else { "" }
    let bare = to.replace(regex("^(mailto:|tel:|https?://)"), "").trim("/", at: end)
    return if to == "" or shown in (to, bare) { shown } else { shown + " (" + to.replace(regex("^mailto:"), "") + ")" }
  }
  if it.func() == list.item { return "\n- " + words(it.body) + "\n" }
  if it.func() == terms.item { return "\n" + words(it.term) + ": " + words(it.description) + "\n" }
  if kind in ("heading", "par", "block") { return "\n\n" + words(it.body) + "\n\n" }
  let fields = it.fields()
  for name in ("text", "children", "child", "body") {
    if name in fields { return words(fields.at(name)) }
  }
  ""
}
#metadata(words(include "main.typ")) <words>
`;

/** What Typst needs to read a letter's words, by path. The first is the one to compile. */
export function readerFiles({ content, layout }: Pick<Source, 'content' | 'layout'>): [string, string][] {
  return [
    [MAIN, READER],
    ['/main.typ', content],
    ...(layout === null ? [] : [[LAYOUT, layout] as [string, string], ['/layout.typ', `#import "${LAYOUT}": *\n#let letter(..said, body) = body\n#let cv(..said, body) = body\n`] as [string, string]]),
  ];
}
export const WORDS = '<words>';
/** A file of the above by the name the page calls it. */
export const readerFile = (path: string) => (path === LAYOUT ? '/layout.typ' : path);

/** Typst's words with one empty line between paragraphs, and none between bullets. */
export const tidy = (words: string) =>
  words
    .replace(/\u00a0/g, ' ')
    .split('\n')
    .map((line) => line.replace(/ {2,}/g, ' ').trim())
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .replace(/^(- .*)\n\n(?=- )/gm, '$1\n')
    .replace(/^(\d+\. .*)\n\n(?=\d+\. )/gm, '$1\n')
    .trim();

/** Words as Typst code that shows them as they are. A bullet stays one, and a line that ends early still does. */
export function asTypst(words: string): string {
  const lines = words.replace(/\r\n/g, '\n').split('\n');
  const isBullet = (line: string | undefined) => /^\s*- /.test(line ?? '');
  return lines
    .map((line, index) => {
      const code = line.replace(/[\\#$*_`<>@~[\]]/g, '\\$&').replace(/\/(?=[/*])/g, '\\/').replace(/^(\s*)([=+/])/, '$1\\$2');
      const next = lines[index + 1];
      return line.trim() && next?.trim() && !isBullet(line) && !isBullet(next) ? `${code} \\` : code;
    })
    .join('\n');
}
