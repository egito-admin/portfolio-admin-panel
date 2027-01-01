/** The CV library's plain logic: the checks, finding text, the blocks, and the files in and out. */
import { describe, expect, test } from 'vitest';
import { cvFile, cvTitle, newlyListed, putCv } from '../src/content/cvs.ts';
import type { CvDocument } from '../src/cv/api.ts';
import { blocks, checkCv, entriesOf, warns, type Rules } from '../src/cv/checks.ts';
import { categoryOfFile, inOrder, isIn, libraryFiles, matches, nameOfFile, pathName, readTags, siteIsBehind } from '../src/cv/library.ts';
import { pathProblem, useOf, type CvFile } from '../src/cv/files.ts';
import { applyFix, guess, helped } from '../src/cv/fixes.ts';
import { definitionOf, definitions } from '../src/cv/functions.ts';
import { callAt } from '../src/cv/language.ts';
import type { DrawnPage } from '../src/cv/page.ts';
import { blankFor, BLOCKS, blocksFor, blockText, countWords, findInSource, isLayoutText, outlineOf, placeBlock, placeBullet, PLAIN_LETTER_LAYOUT, readStamp, saysLetter, shownOf, stamp } from '../src/cv/source.ts';
import { cvTemplates, startFrom, untar } from '../src/cv/universe.ts';
import { addWords, removeWord, renameWord, wordsIn } from '../src/cv/words.ts';
import { filesToUndo } from '../src/cv/edits.ts';
import { fileNames, zip } from '../src/cv/zip.ts';

const TEXT = `#import "layout.typ": *
#show: cv.with(title: "Roger Egito")

= Summary
#sm[I make games\\@home, and it's fun.]

= Projects
#project("Moon Farm", "https://example.com/moon", "Designer",
  "Star Games | Steam, upcoming | Unity", "2026")[
  - Designed *ten* levels.
  - Designed the shop.
]
#project("Sun Farm", "https://example.com/sun", "Programmer",
  "Solo | itch.io", "2025")[
  - Coded and shipped it.
]

= Experience
#job("Tester", "Acme", "2024")[
  - Tested games.
]
`;
const PAGE: DrawnPage = { pages: 1, lines: ['Roger Egito', 'Summary', 'I make games@home, and it’s fun.', 'Projects', 'Moon Farm', 'Experience'], links: ['https://example.com/moon', 'mailto:me@example.com'] };
const RULES: Rules = { never: ['Secret Client'], companies: [{ id: 'star', name: 'Star Studio', aliases: ['star'], words: ['coded'], approves: true }, { id: 'acme', name: 'Acme', aliases: [], words: [], approves: false }] };
const run = (change: Partial<Parameters<typeof checkCv>[0]> = {}) => checkCv({ content: TEXT, problems: [], page: PAGE, rules: RULES, ...change });
const ids = (checks: ReturnType<typeof run>) => checks.map((check) => check.id);

const cv = (change: Partial<CvDocument>): CvDocument => ({
  id: '11111111-1111-1111-1111-111111111111', kind: 'cv', purpose: 'cv', isText: false, name: 'Designer', folderId: null, categoryId: null, role: null, job: null, tags: [], isTemplate: false, content: TEXT, conversation: '', version: 1, approvedVersion: 1, layoutId: 'layout', copiedFrom: null, copiedVersion: null,
  status: 'active', sitePath: null, siteVersion: null, siteLayoutId: null, siteLayoutVersion: null, frozenAt: null, frozenLayout: null, frozenLayoutVersion: null, sentTo: null, createdBy: null, createdAt: '2026-12-23T00:00:00Z', updatedBy: null, updatedAt: '2026-12-23T00:00:00Z', ...change,
});

describe('the checks', () => {
  test('a good CV passes them all', () => {
    expect(blocks(run())).toEqual([]);
    expect(warns(run())).toEqual([]);
  });

  test('a text that does not build, or was not drawn yet, is blocked', () => {
    const error = { file: 'main', line: 3, column: 1, severity: 'error', message: 'unknown variable: x' } as const;
    expect(blocks(run({ problems: [error], page: null }))).toMatchObject([{ id: 'builds', found: [{ message: 'unknown variable: x', line: 3 }] }]);
    expect(blocks(run({ page: null }))).toHaveLength(1);
  });

  test('two pages, a bad link and a private name are blocked', () => {
    expect(ids(blocks(run({ page: { ...PAGE, pages: 2 } })))).toEqual(['pages']);
    for (const url of ['htps:/example.com', 'example.com', 'javascript:alert(1)', 'mailto:me']) expect(ids(blocks(run({ page: { ...PAGE, links: [url] } })))).toEqual(['links']);
    expect(blocks(run({ content: TEXT.replace('Acme', 'secret client') }))).toMatchObject([{ id: 'never', found: [{ line: 19 }] }]);
    // From the layout, or split over two lines of the page.
    expect(ids(blocks(run({ page: { ...PAGE, lines: [...PAGE.lines, 'for Secret', 'Client'] } })))).toEqual(['never']);
    expect(blocks(run({ content: TEXT.replace('Acme', 'Secret Clients') }))).toEqual([]);
  });

  test('an empty list of names is a warning, not a pass', () => {
    expect(ids(warns(run({ rules: { never: [], companies: [] } })))).toEqual(['never']);
  });

  test(`a company's words only matter where it's named, and "shipped" beside upcoming games`, () => {
    expect(warns(run({ content: TEXT.replace('Designed the shop', 'Coded the shop') }))).toMatchObject([{ id: 'company star', label: 'What it says about Star Studio follows its rules', found: [{ line: 11 }] }]);
    expect(warns(run({ content: TEXT.replace('Designed the shop', 'Shipped the shop') }))).toMatchObject([{ id: 'shipped', found: [{ line: 11 }] }]);
    expect(entriesOf(TEXT).map((entry) => entry[0]!.line)).toEqual([8, 13, 19]);
  });

  test('the name first, the sections in order, and no long dashes', () => {
    expect(ids(warns(run({ page: { ...PAGE, lines: ['Summary', 'Roger Egito', ...PAGE.lines.slice(2)] } })))).toEqual(['order']);
    expect(ids(warns(run({ page: { ...PAGE, lines: ['Roger Egito', 'Projects', 'Summary', 'Experience'] } })))).toEqual(['order']);
    expect(ids(warns(run({ content: TEXT.replace('Tested', 'Tested \u2014') })))).toEqual(['dashes']);
    expect(ids(warns(run({ content: TEXT.replace('Tested', 'Tested ---') })))).toEqual(['dashes']);
  });
});

describe('the text', () => {
  const found = (shown: string, nth = 0) => {
    const place = findInSource(TEXT, shown, nth);
    return place && TEXT.slice(place.from, place.to);
  };

  test('finds where words on the page were written', () => {
    expect(found('Tested games.')).toBe('Tested games.');
    expect(found('games@home, and it\u2019s fun.')).toBe("games\\@home, and it's fun.");
    // Bold in the middle: the longest part written in one go.
    expect(found('Designed ten levels.')).toBe('Designed');
    expect(findInSource(TEXT, 'Farm', 1)!.from).toBe(TEXT.indexOf('Sun Farm') + 4);
    expect(found('+55 21 0000')).toBeNull();
  });

  test('gives the words of a line to find on the page', () => {
    expect(shownOf('  - Designed the shop.')).toBe('Designed the shop.');
    expect(shownOf('= Projects')).toBe('Projects');
    expect(shownOf('#import "layout.typ": *')).toBe('');
    expect(shownOf('#project("Moon Farm", "https://example.com/moon", "Designer",')).toBe('Moon Farm');
  });

  test('adds a project between two, never inside one', () => {
    expect(placeBlock(TEXT, TEXT.indexOf('Designed the shop'))).toBe(TEXT.indexOf('#project("Sun Farm"'));
    expect(placeBlock(TEXT, 0)).toBe(TEXT.indexOf('= Summary'));
    expect(placeBlock(TEXT, TEXT.indexOf('Tested games'))).toBe(TEXT.length);
  });

  test('adds a bullet under the one the cursor is on, or first in its entry', () => {
    const after = (words: string) => {
      const { at, indent } = placeBullet(TEXT, TEXT.indexOf(words));
      return [TEXT.slice(0, at).split('\n').at(-1), indent];
    };
    expect(after('Designed *ten*')).toEqual(['  - Designed *ten* levels.', '  ']);
    expect(after('Moon Farm')).toEqual(['  "Star Games | Steam, upcoming | Unity", "2026")[', '  ']);
    expect(after('Tester')).toEqual(['#job("Tester", "Acme", "2024")[', '  ']);
  });

  test('offers only the blocks a CV can use', () => {
    expect(blocksFor([]).map((block) => block.name)).toEqual(['link', 'box']);
    expect(blocksFor(['cv', 'job', 'labels']).map((block) => block.name)).toEqual(['job', 'link', 'labels', 'box']);
  });

  test('blocks come filled with their hints, the first one selected', () => {
    for (const block of BLOCKS) {
      const { text, select } = blockText(block.code);
      expect(text).not.toContain('${');
      expect(text.slice(...select)).toBe(/\$\{([^}]*)\}/.exec(block.code)![1]);
    }
    expect(isLayoutText('// Shared\n#let cv(title: "", body) = {}')).toBe(true);
    expect(isLayoutText(blankFor('cv', 'look'))).toBe(false);
    expect(isLayoutText(PLAIN_LETTER_LAYOUT)).toBe(true);
  });
});

describe('writing Typst', () => {
  test('the outline has the headings with what is under them, and a layout its names', () => {
    expect(outlineOf(TEXT, false).map(({ label, line, level }) => `${level} ${label} ${line}`)).toEqual(['1 Summary 4', '1 Projects 7', '2 Moon Farm 8', '2 Sun Farm 13', '1 Experience 18', '2 Tester 19']);
    expect(outlineOf('#let small = 1pt\n#let cv(a, body) = body\nx', true).map(({ label }) => label)).toEqual(['small', 'cv']);
    expect(countWords(["I make games@home, and it\u2019s fun.", 'C# | 2026 - now'])).toBe(10);
  });

  test('knows the names a layout defines and the call the cursor is in', () => {
    expect(definitions('#let small = 1pt\n#let job(title, dates: none, body) = x\n  #let no = 1')).toEqual([{ name: 'small', takes: [] }, { name: 'job', takes: ['title', 'dates', 'body'] }]);
    expect(callAt('#text(fill: rgb("#(1'.slice(0, 8))).toBe('text');
    expect(callAt('#text(fill: rgb("a(b"), ')).toBe('text');
    expect(callAt('#grid(columns: (1fr, ')).toBe('');
    expect(callAt('#box[some (words')).toBe('');
    expect(callAt('#link("https://x")[words ')).toBeNull();
    expect(callAt('plain text')).toBeNull();
  });

  // The messages and places are the ones Typst 0.15.1 gives for these texts.
  test.each([
    ['#link("https://a.b"[x]', 1, 5, 'unclosed delimiter', '#link("https://a.b")[x]'],
    ['#box[a]]', 1, 7, 'unexpected closing bracket', '#box[a]'],
    ['Skills: C# and more', 1, 10, 'expected expression', 'Skills: C\\# and more'],
    ['me@home.com', 1, 2, 'label `<home.com>` does not exist in the document', 'me\\@home.com'],
    ['Costs $5 a month', 1, 6, 'unclosed delimiter', 'Costs \\$5 a month'],
    ['*bold and more\n\nnext', 1, 0, 'unclosed delimiter', '*bold and more*\n\nnext'],
    ['#sm[One\n\n= Next\n', 1, 3, 'unclosed delimiter', '#sm[One\n\n]\n= Next\n'],
    ['#text(sze: 12pt)[a]', 1, 6, 'unexpected argument: sze', '#text(size: 12pt)[a]'],
    ['#projct("a")[b]', 1, 1, 'unknown variable: projct', '#project("a")[b]'],
    ['#emph("a)', 1, 6, 'unclosed string', '#emph("a")'],
  ])('fixes %j', (text, line, column, message, fixed) => {
    expect(guess(text, { line, column, message }, [{ name: 'project', takes: [] }]).map((fix) => applyFix(text, fix))[0]).toBe(fixed);
  });

  test('a fix has to take the error away without another in its place', () => {
    const error = (line: number) => ({ file: 'main', line, column: 0, severity: 'error', message: 'x' }) as const;
    expect(helped(error(3), [error(3)], [])).toBe(true);
    expect(helped(error(3), [error(3)], [error(5), { ...error(1), severity: 'warning' }, { ...error(1), file: 'layout' }])).toBe(true);
    expect(helped(error(3), [error(3)], [error(3)])).toBe(false);
    // Two mistakes in one line are fixed one at a time.
    expect(helped(error(3), [error(3), error(3)], [error(3)])).toBe(true);
  });
});

describe('community templates', () => {
  const entry = (name: string, body: string, type = '0', prefix = '') => {
    const head = new Uint8Array(512);
    const put = (at: number, text: string) => head.set(new TextEncoder().encode(text), at);
    put(0, name); put(124, `${body.length.toString(8).padStart(11, '0')}\0`); put(156, type); put(257, 'ustar'); put(345, prefix);
    const data = new Uint8Array(Math.ceil(body.length / 512) * 512);
    data.set(new TextEncoder().encode(body));
    return [...head, ...data];
  };

  test('reads a package and starts a CV from its template folder', () => {
    const files = untar(Uint8Array.from([...entry('./typst.toml', 'x'), ...entry('template', '', '5'), ...entry('main.typ', '= Hi\r\n', '0', 'template'), ...entry('PaxHeader', '27 path=template/long/a.png\n', 'x'), ...entry('short', 'png'), ...entry('x', '', '0').fill(0)]));
    expect([...files.keys()]).toEqual(['typst.toml', 'template/main.typ', 'template/long/a.png']);
    const start = startFrom(files, 'template', 'main.typ');
    expect(start.content).toBe('= Hi\n');
    expect(start.files.map((file) => file.path)).toEqual(['long/a.png']);
    expect(() => startFrom(files, 'template', 'other.typ')).toThrow('main file');
  });

  test('lists only CV templates, each at its latest version', () => {
    const template = { path: 'template', entrypoint: 'main.typ' };
    const list = [
      { name: 'b', version: '0.9.0', categories: ['cv'], template }, { name: 'b', version: '0.10.0', categories: ['cv'], template, license: 'MIT' },
      { name: 'a', version: '1.0.0', categories: ['cv', 'office'], template }, { name: 'slides', version: '1.0.0', categories: ['presentation'], template }, { name: 'icons', version: '1.0.0', categories: ['cv'] },
    ];
    expect(cvTemplates(list).map(({ name, version, license }) => `${name} ${version} ${license}`)).toEqual(['a 1.0.0 No license given', 'b 0.10.0 MIT']);
  });
});

describe('the library', () => {
  test('folders inside folders', () => {
    const folders = [{ id: 'jobs', name: 'Jobs', parentId: null }, { id: 'acme', name: 'Acme', parentId: 'jobs' }, { id: 'main', name: 'Main', parentId: null }];
    const job = cv({ folderId: 'acme' });
    expect(pathName(folders, 'acme')).toBe('Jobs / Acme');
    expect(pathName(folders, null)).toBe('No folder');
    expect(['all', 'acme', 'jobs', 'main', 'none', 'archived'].map((place) => isIn(job, place, folders, true))).toEqual([true, true, true, false, false, false]);
    expect(isIn(job, 'jobs', folders, false)).toBe(false);
    expect(isIn(cv({}), 'none', folders, false)).toBe(true);
    expect(['all', 'acme', 'none', 'trashed'].map((place) => isIn({ ...job, status: 'trashed' }, place, folders, true))).toEqual([false, false, false, true]);
  });

  test('search and tags', () => {
    const sent = cv({ name: 'Unity Dev', tags: ['remote'], sentTo: 'São Games' });
    expect(matches(sent, 'sao REMOTE moon')).toBe(true);
    expect(matches(sent, 'remote paris')).toBe(false);
    expect(matches(sent, 'developer moon', 'Developer')).toBe(true);
    expect(matches({ ...sent, name: 'Sun', content: 'Moon' }, 'moon', '', '')).toBe(false);
    expect(readTags(' Unity, game design,, unity ')).toEqual(['unity', 'game design']);
  });

  test("an uploaded file keeps its name, and says its category when it's one of ours", () => {
    const files = ['Roger_Egito_CV_Designer.typ', 'Roger_Egito_CV.typ', 'Acme level designer.typ', 'Designers.typ'];
    const categories = ['General', 'Designer'].map((name) => ({ id: name, name, icon: 'pen', siteRole: null }));
    expect(files.map(nameOfFile)).toEqual(['Roger Egito CV Designer', 'Roger Egito CV', 'Acme level designer', 'Designers']);
    expect(files.map((file) => categoryOfFile(file, categories)?.id)).toEqual(['Designer', 'General', 'Designer', undefined]);
  });

  test('sorts by a column either way, with the empty ones last', () => {
    const cvs = [cv({ id: 'b', name: 'b', categoryId: 'x' }), cv({ id: 'a', name: 'A' }), cv({ id: 'c', name: 'c', categoryId: 'y', createdAt: '2026-12-25T00:00:00Z' })];
    const names = { category: (item: CvDocument) => item.categoryId ?? undefined, folder: () => undefined, layout: () => undefined };
    const order = (by: Parameters<typeof inOrder>[1]['by'], down: boolean) => inOrder(cvs, { by, down }, names).map((item) => item.id).join('');
    expect([order('name', false), order('name', true), order('category', false), order('category', true), order('created', true)[0]]).toEqual(['abc', 'cba', 'bca', 'cba', 'c']);
  });

  test('says when the site is behind, by the text or by the layout', () => {
    const layout = cv({ id: 'layout', kind: 'layout', version: 3 });
    const live = cv({ sitePath: 'public/Roger_Egito_CV.pdf', siteVersion: 1, siteLayoutId: 'layout', siteLayoutVersion: 3 });
    expect(siteIsBehind(live, layout)).toBe(false);
    expect(siteIsBehind({ ...live, version: 2 }, layout)).toBe(true);
    expect(siteIsBehind(live, { ...layout, version: 4 })).toBe(true);
    expect(siteIsBehind({ ...live, layoutId: 'another' }, { ...layout, id: 'another' })).toBe(true);
    expect(siteIsBehind(cv({}), layout)).toBe(false);
  });

  test('a downloaded file knows its CV and version, whatever line endings it comes back with', () => {
    const file = stamp(cv({ version: 7 }));
    expect(readStamp(file)).toEqual({ content: TEXT, id: cv({}).id, version: 7 });
    expect(readStamp(file.replace(/\n/g, '\r\n'))).toEqual({ content: TEXT, id: cv({}).id, version: 7 });
    // One for a role says which, to build it with the same links.
    const forRole = stamp(cv({ version: 7, role: 'developer' }));
    expect(forRole.split('\n')[0]).toBe(`// From the CV library: ${cv({}).id}, version 7, role=developer`);
    expect(readStamp(forRole)).toEqual({ content: TEXT, id: cv({}).id, version: 7 });
    expect(readStamp(TEXT)).toEqual({ content: TEXT });
  });

  test('downloads each layout with its CVs, and a sent CV with the layout it went with', () => {
    const files = libraryFiles([
      cv({ id: 'layout', kind: 'layout', name: 'One: page', layoutId: null, content: 'new look' }),
      cv({ name: 'Layout' }),
      cv({ name: 'layout' }),
      cv({ name: 'Old', status: 'trashed' }),
      cv({ name: 'Job', frozenAt: '2026-12-23', frozenLayout: 'old look', frozenLayoutVersion: 1 }),
    ], []);
    expect(files.map((file) => file.name)).toEqual(['One page/layout.typ', 'One page/Layout (2).typ', 'One page/layout (3).typ', 'Sent/Job/cv.typ', 'Sent/Job/layout.typ']);
    expect(files[4]).toMatchObject({ data: 'old look' });
  });

  test('a CV with files, or with no layout, gets a folder that builds as it is', () => {
    const file = (change: Partial<CvFile>): CvFile => ({ id: '1', documentId: 'layout', path: 'logo.png', object: 'layout/files/a', size: 1, addedIn: 1, addedAt: '', addedBy: null, removedIn: null, ...change });
    const files = libraryFiles(
      [
        cv({ id: 'layout', kind: 'layout', name: 'One page', layoutId: null, content: 'look' }),
        cv({ id: 'plain', name: 'Plain' }),
        cv({ id: 'photo', name: 'Photo' }),
        cv({ id: 'own', name: 'Own look', layoutId: null }),
        cv({ id: 'sent', name: 'Sent one', frozenAt: '2026-12-23', frozenLayout: 'old', frozenLayoutVersion: 2 }),
      ],
      [
        file({}),
        file({ id: '2', path: 'old.png', object: 'layout/files/b', removedIn: 3 }),
        file({ id: '3', documentId: 'photo', path: 'me.png', object: 'photo/files/c' }),
        file({ id: '4', documentId: 'photo', path: 'logo.png', object: 'photo/files/d' }),
      ],
    );
    expect(files.map((item) => ('object' in item ? `${item.name} = ${item.object}` : item.name))).toEqual([
      'One page/layout.typ', 'One page/Plain.typ', 'One page/logo.png = layout/files/a',
      'Photo/cv.typ', 'Photo/layout.typ', 'Photo/me.png = photo/files/c', 'Photo/logo.png = photo/files/d',
      'Own look/cv.typ',
      'Sent/Sent one/cv.typ', 'Sent/Sent one/layout.typ', 'Sent/Sent one/logo.png = layout/files/a', 'Sent/Sent one/old.png = layout/files/b',
    ]);
  });

  test('file names a CV can use', () => {
    for (const path of ['photo.png', 'parts/skills.typ', 'São Paulo.jpg']) expect(pathProblem(path)).toBeNull();
    for (const path of ['', ' ', '../x', '/x', 'a//b', 'a/./b', 'a\\b', 'main.typ', 'Layout.typ', 'a\nb']) expect(pathProblem(path)).not.toBeNull();
    expect([useOf('a.png'), useOf('b.typ'), useOf('c.yml'), useOf('d.txt')]).toEqual(['#image("a.png", width: 3cm)', '#include "b.typ"', '#yaml("c.yml")', '#read("d.txt")']);
  });

  test('names are safe as files and never repeat', () => {
    expect(fileNames(['a/b', 'A b', '..', 'x?'], '.typ')).toEqual(['a b.typ', 'A b (2).typ', 'CV.typ', 'x.typ']);
  });

  test('the zip holds what went in', () => {
    const bytes = zip([{ name: 'a/São.typ', data: 'olá' }, { name: 'b.typ', data: '' }], new Date(2026, 11, 23));
    const view = new DataView(bytes.buffer);
    expect(view.getUint32(0, true)).toBe(0x04034b50);
    // CRC-32 of "123456789" is a published check value.
    const check = zip([{ name: 'x', data: '123456789' }]);
    expect(new DataView(check.buffer).getUint32(14, true)).toBe(0xcbf43926);
    const end = bytes.length - 22;
    expect(view.getUint32(end, true)).toBe(0x06054b50);
    expect(view.getUint16(end + 10, true)).toBe(2);
    expect(view.getUint32(view.getUint32(end + 16, true), true)).toBe(0x02014b50);
    expect(new TextDecoder().decode(bytes)).toContain('a/São.typ');
  });
});

describe('putting a CV on the site', () => {
  const site = (cvs: Record<string, string>) => {
    const saved: Record<string, unknown> = {};
    return {
      saved,
      schema: { roles: [{ id: 'writer', label: 'Writer' }], cvVersions: ['general', 'writer'] } as never,
      textOf: () => JSON.stringify(cvs),
      saveText: async (path: string, text: string) => void (saved[path] = JSON.parse(text)),
    };
  };

  test('keeps the address a CV already has', async () => {
    const at = site({ general: '/Roger_Egito_CV.pdf' });
    await putCv(at, 'general', async (path) => void (at.saved[path] = 'pdf'));
    expect(at.saved).toEqual({ 'public/Roger_Egito_CV.pdf': 'pdf' });
  });

  test('lists one the site did not have', async () => {
    const at = site({ general: '/Roger_Egito_CV.pdf' });
    await putCv(at, 'writer', async (path) => void (at.saved[path] = 'pdf'));
    expect(at.saved).toEqual({ 'public/Roger_Egito_CV_Writer.pdf': 'pdf', 'src/config/cvs.json': { general: '/Roger_Egito_CV.pdf', writer: '/Roger_Egito_CV_Writer.pdf' } });
    expect(cvFile({}, 'general', 'General')).toBe('Roger_Egito_CV.pdf');
  });

  test('names a PDF by the CV it is, and tells which ones a list adds', () => {
    expect(['public/Roger_Egito_CV.pdf', 'public/Roger_Egito_CV_Level_Designer.pdf', 'public/Other.pdf'].map(cvTitle)).toEqual(['General CV', 'Level Designer CV', 'Other.pdf']);
    const list = (...files: string[]) => JSON.stringify(Object.fromEntries(files.map((file) => [file, `/${file}`])));
    expect(newlyListed(list('a.pdf', 'b.pdf'), list('a.pdf', 'c.pdf'))).toEqual(['public/c.pdf']);
    expect(newlyListed(list('a.pdf'), undefined)).toEqual([]);
  });
});

describe('undoing the edits to a CV', () => {
  test('brings back the files it had and takes out the ones it did not', () => {
    const file = (id: string, path: string, addedIn: number, removedIn: number | null): CvFile => ({ id, documentId: 'live', path, object: `object ${id}`, size: 1, addedIn, addedAt: '', addedBy: null, removedIn });
    const files = [file('kept', 'a.png', 1, null), file('old', 'b.png', 1, 3), file('new', 'b.png', 3, null), file('removed', 'c.png', 1, 2), file('added', 'd.png', 2, null)];
    const { remove, put } = filesToUndo(files, 1);
    expect(remove.map(({ id }) => id)).toEqual(['added']);
    expect(put.map(({ file: { id }, replaces }) => [id, replaces])).toEqual([['old', 'new'], ['removed', undefined]]);
  });
});

describe('the code that defines a name', () => {
  const code = (source: string, name: string) => definitionOf(source, name)?.code;

  test('is its whole #let, however many lines it takes', () => {
    const layout = '#let small = 9pt\n#let entry(left, body) = item(6pt)[\n  *#left* (a smile :( and a "quote\n  #body\n]\n#let last(x) = {\n  // a } here\n  link("https://a.b/)", [#x])\n}\nWords';
    expect(code(layout, 'small')).toBe('#let small = 9pt');
    expect(code(layout, 'entry')).toBe('#let entry(left, body) = item(6pt)[\n  *#left* (a smile :( and a "quote\n  #body\n]');
    expect(code(layout, 'last')).toBe('#let last(x) = {\n  // a } here\n  link("https://a.b/)", [#x])\n}');
    expect(code(layout, 'body')).toBeUndefined();
  });

  test('has comments, escapes, and an end when a bracket is missing', () => {
    expect(code('#let a = [\n  x \\] /* ] */ y // ]\n]\nz', 'a')).toBe('#let a = [\n  x \\] /* ] */ y // ]\n]');
    expect(code('#let a = (1,\n2', 'a')).toBe('#let a = (1,\n2');
    expect(code('#let a = 1 // the end', 'a')).toBe('#let a = 1 // the end');
    expect(code('#let a = 1 /* no end', 'a')).toBe('#let a = 1 /* no end');
  });

  test('says where the name is, and the last one counts', () => {
    const source = '#let a = 1\n#let a-b = 2\n#let a = 3';
    const found = definitionOf(source, 'a')!;
    expect(found.code).toBe('#let a = 3');
    expect(source.slice(0, found.from)).toBe('#let a = 1\n#let a-b = 2\n#let ');
    expect(source.slice(found.from, found.to)).toBe('a');
  });
});

describe('the words to avoid', () => {
  test('are added once, whatever their capitals', () => {
    expect(addWords(['  Moon   Farm ', 'moon farm', ''])(['Sun'])).toEqual(['Sun', 'Moon Farm']);
    expect(wordsIn('- One\r\n* two words\n\nthree\none')).toEqual(['One', 'two words', 'three']);
  });

  test('change in their place, and go when emptied', () => {
    expect(renameWord('b', 'B 2')(['a', 'b', 'c'])).toEqual(['a', 'B 2', 'c']);
    expect(renameWord('b', 'B')(['a', 'b'])).toEqual(['a', 'B']);
    expect(renameWord('b', 'A')(['a', 'b', 'c'])).toEqual(['A', 'c']);
    expect(renameWord('b', ' ')(['a', 'b'])).toEqual(['a']);
    expect(removeWord('B')(['a', 'b'])).toEqual(['a']);
  });
});
