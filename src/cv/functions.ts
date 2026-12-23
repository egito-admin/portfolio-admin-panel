/**
 * Typst's own functions, for the autocomplete and the help on hover: what each one does, in
 * my words, and its most useful options. The compiler for browsers doesn't offer this.
 */
export interface TypstFunction {
  name: string;
  help: string;
  options: string[];
}

/** One per line: the name, what it does, and its options. */
const LIST = `
align|Moves its content left, center, right, top or bottom|
block|A box of its own between paragraphs, with spacing, fill and border|width height breakable fill stroke radius inset outset spacing above below clip sticky
box|Keeps its content in one piece inside a line|width height baseline fill stroke radius inset outset clip
bibliography|Lists sources from a file, next to the text that cites them|title full style
circle|A circle, with content inside if you want|radius width height fill stroke inset outset
cite|Points at a source of the bibliography|supplement form style
cmyk|A color from its cyan, magenta, yellow and key amounts|
colbreak|Goes on in the next column|weak
columns|Splits its content into columns|gutter
context|Reads something that depends on where it is, like the page number|
counter|Counts pages, headings or anything else|
csv|Reads a table from a .csv file|delimiter row-type
curve|A line drawn through points|fill stroke fill-rule
datetime|A date or a time|year month day hour minute second
divider|A line between two parts of the text|
document|The PDF's title, author and keywords|title author description keywords date
ellipse|An ellipse, with content inside if you want|width height fill stroke inset outset
emph|Emphasis, which is italic unless a rule changes it|
enum|A numbered list|tight numbering start full reversed indent body-indent spacing
figure|A picture or a table with a caption|placement scope caption kind supplement numbering gap outlined
footnote|A note at the bottom of the page|numbering
grid|Content in rows and columns|columns rows gutter column-gutter row-gutter inset align fill stroke
h|Space between two things on a line. h(1fr) pushes them apart|weak
heading|A title of a section, the same as starting a line with =|level depth offset numbering supplement outlined bookmarked hanging-indent
hide|Takes the space of its content without showing it|
highlight|Paints behind the words|fill stroke top-edge bottom-edge extent radius
image|A picture from this CV's files|format width height alt page fit scaling
json|Reads a .json file|
layout|Gives its function the space there is|
line|A straight line|start end length angle stroke
linebreak|Goes on in the next line, the same as a \\ at the end|justify
link|Makes its content open an address|
list|A list with bullets, the same as starting lines with -|tight marker indent body-indent spacing
lorem|Filler text with this many words|
lower|Lowercase|
luma|A gray, from 0% (black) to 100% (white)|
measure|How wide and tall something is, inside a context|width height
metadata|A value the page doesn't show|
move|Shifts its content without moving what's around it|dx dy
numbering|Writes numbers in a pattern, like "1.a"|
oklab|A color in Oklab|
oklch|A color from its lightness, colorfulness and hue|
outline|A table of contents|title target depth indent
overline|A line above the words|stroke offset extent evade background
pad|Space around its content|left top right bottom x y rest
page|The page's size, margins, header, footer and background|paper width height flipped margin binding columns fill numbering number-align header footer background foreground
pagebreak|Goes on in the next page|weak to
par|A paragraph's line spacing, justification and indent|leading spacing justify linebreaks first-line-indent hanging-indent
parbreak|Starts a paragraph, the same as an empty line|
place|Puts its content over the page, out of the text's way|scope float clearance dx dy
polygon|A shape with straight sides|fill stroke fill-rule
quote|Words someone else said|block quotes attribution
range|A list of whole numbers up to one|step
raw|Code, as it is typed|block lang align syntaxes theme tab-size
read|The text of a file|encoding
rect|A rectangle, with content inside if you want|width height fill stroke radius inset outset
ref|Points at a label, the same as @name|supplement form
regex|A pattern for finding text in a show rule|
repeat|Fills the space with copies, like a row of dots|gap justify
rgb|A color, like rgb("#1155CC")|
rotate|Turns its content|origin reflow
scale|Makes its content bigger or smaller|x y origin reflow
skew|Slants its content|ax ay origin reflow
smallcaps|Small capitals, if the font has them|all
smartquote|How quotes curl|double enabled alternative quotes
square|A square, with content inside if you want|size width height fill stroke radius inset outset
stack|Things one after the other, down or across|dir spacing
state|A value that changes along the document|
strike|A line through the words|stroke offset extent background
strong|Bold, the same as *words*|delta
sub|Lowered, smaller text|typographic baseline size
super|Raised, smaller text|typographic baseline size
sym|Symbols by name, like sym.arrow.r|
table|A table with lines between its cells|columns rows gutter column-gutter row-gutter inset align fill stroke
terms|A list of words with what they mean|tight separator indent hanging-indent spacing
text|Changes the font, size, weight, color or language|font fallback style weight stretch size fill stroke tracking spacing cjk-latin-spacing baseline overhang top-edge bottom-edge lang region script dir hyphenate costs kerning alternates stylistic-set ligatures discretionary-ligatures historical-ligatures number-type number-width slashed-zero fractions features
title|The document's title, from set document|
toml|Reads a .toml file|
underline|A line under the words|stroke offset extent evade background
upper|Capital letters|
v|Space between two things on the page|weak
yaml|Reads a .yaml file|
`;

export const FUNCTIONS: TypstFunction[] = LIST.trim()
  .split('\n')
  .map((line) => {
    const [name, help, options] = line.split('|') as [string, string, string];
    return { name, help, options: options.split(' ').filter(Boolean) };
  });

/** The words that start code, and what each one is for. */
export const KEYWORDS = [
  { name: 'set', help: 'Changes how something looks from here on, like #set text(size: 11pt)', code: 'set ' },
  { name: 'show', help: 'Changes how something is drawn, like #show heading: underline', code: 'show ' },
  { name: 'let', help: 'Gives a name to a value or a block', code: 'let ${name} = ${value}' },
  { name: 'import', help: "Brings in another file's names, or a community package's", code: 'import "${file.typ}": *' },
  { name: 'include', help: "Puts another file's content here", code: 'include "${file.typ}"' },
  { name: 'if', help: 'Shows something only when a condition is true', code: 'if ${condition} [${content}]' },
  { name: 'for', help: 'Repeats something for every item of a list', code: 'for ${item} in ${items} [${content}]' },
];

/** The names a text defines with #let, and what each one takes. */
export function definitions(source: string): { name: string; takes: string[] }[] {
  return [...source.matchAll(/^#let ([a-zA-Z][\w-]*)(?:\(([^)]*)\))?/gm)].map((match) => ({
    name: match[1]!,
    takes: (match[2] ?? '').split(',').map((part) => part.trim().replace(/:.*$/s, '')).filter(Boolean),
  }));
}

/** Where a piece of code that starts at `from` ends: the first line break outside of its brackets, texts and comments. */
function endOf(source: string, from: number): number {
  const open: string[] = [];
  for (let at = from; at < source.length; at++) {
    const char = source[at]!;
    // Inside [content], quotes and lone parentheses are only text.
    const content = open.at(-1) === '[';
    const past = (end: string, start: number) => (source.indexOf(end, start) + 1 || source.length + 1) - 1;
    if (char === '\\') at++;
    else if (char === '\n' && !open.length) return at;
    else if (source.startsWith('//', at) && source[at - 1] !== ':') at = past('\n', at) - 1;
    else if (source.startsWith('/*', at)) at = past('*/', at) + 1;
    else if (char === '"' && !content) {
      for (at++; at < source.length && source[at] !== '"'; at++) if (source[at] === '\\') at++;
    } else if (char === '[' || (/[({]/.test(char) && (!content || /#[\w.-]*$/.test(source.slice(source.lastIndexOf('\n', at) + 1, at))))) open.push(char);
    else if (char === { '[': ']', '(': ')', '{': '}' }[open.at(-1) ?? '']) open.pop();
  }
  return source.length;
}

/** The code that defines a name with #let, and where the name is in the text. The last one counts, as in Typst. */
export function definitionOf(source: string, name: string): { code: string; from: number; to: number } | null {
  const found = [...source.matchAll(/^#let ([a-zA-Z][\w-]*)/gm)].findLast((match) => match[1] === name);
  if (!found) return null;
  const from = found.index + '#let '.length;
  return { code: source.slice(found.index, endOf(source, found.index)).trimEnd(), from, to: from + name.length };
}
