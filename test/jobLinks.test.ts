/** The ID of its job in the portfolio links of a job's CV or letter: in the PDF, where Typst puts it, and in plain words. */
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { CompileFormatEnum, createTypstCompiler, createTypstFontBuilder, type TypstCompiler } from '@myriaddreamin/typst.ts/compiler';
import { beforeAll, describe, expect, it } from 'vitest';
import { asSent, jobLinkOf, LINKED, LINKED_SOURCE, linkId, withJob } from '../src/cv/jobLinks.ts';

const JOB = '3f2a91bc-1111-4111-8111-111111111111';
const ID = 'utm_campaign=3f2a91bc';
const SITE = 'https://roger-egito.github.io';
/** Each link as it's written, and as it goes out. The PDF and the plain words have to agree. */
const LINKS: [string, string][] = [
  [`${SITE}/`, `${SITE}/?utm_source=cv&${ID}`],
  [SITE, `${SITE}?utm_source=cv&${ID}`],
  [`${SITE}/developer/?utm_source=cv`, `${SITE}/developer/?utm_source=cv&${ID}`],
  [`${SITE}/games/hotel-77/?utm_source=cv#developer`, `${SITE}/games/hotel-77/?utm_source=cv&${ID}#developer`],
  [`${SITE}/games/hotel-77/#developer`, `${SITE}/games/hotel-77/?utm_source=cv&${ID}#developer`],
  [`https://www.roger-egito.github.io/about/`, `https://www.roger-egito.github.io/about/?utm_source=cv&${ID}`],
  [`${SITE}/?utm_source=cv&utm_campaign=other`, `${SITE}/?utm_source=cv&utm_campaign=other`],
  ['https://roger-egito.github.io.example.com/', 'https://roger-egito.github.io.example.com/'],
  ['https://github.com/Roger-Egito/roger-egito.github.io', 'https://github.com/Roger-Egito/roger-egito.github.io'],
  ['mailto:me@example.com', 'mailto:me@example.com'],
];

const LAYOUT = `#let cv(title: "", body) = {
  set document(title: title)
  set page(paper: "us-letter", margin: 1in)
  set text(font: "Latin Modern Roman", size: 11pt)
  show link: set text(fill: blue)
  show heading: it => block(width: 100%, stroke: (bottom: 0.4pt), it.body)
  link("${SITE}/from-the-layout/")[Header]
  body
  if "panel" not in sys.inputs { panic("Not in the panel") }
}
`;
const CV = `#import "layout.typ": *
#show: cv.with(title: "A title")

= Links
${LINKS.map(([link], index) => `#link("${link}")[Link ${index}] \\`).join('\n')}
A bare ${SITE}/bare/ too.
`;

let compiler: TypstCompiler;
beforeAll(async () => {
  const wasm = readFileSync(createRequire(import.meta.url).resolve('@myriaddreamin/typst-ts-web-compiler/pkg/typst_ts_web_compiler_bg.wasm'));
  compiler = createTypstCompiler();
  await compiler.init({ getModule: () => wasm, beforeBuild: [] });
  const fonts = createTypstFontBuilder();
  await fonts.init({ getModule: () => wasm });
  await fonts.addFontData(new Uint8Array(readFileSync(new URL('../src/cv/fonts/lmroman10-regular.otf', import.meta.url))));
  await fonts.build(async (resolver) => compiler.setFonts(resolver));
}, 60_000);

async function build(isForJob: boolean, content = CV) {
  compiler.resetShadow();
  compiler.addSource('/main.typ', content);
  compiler.addSource('/layout.typ', LAYOUT);
  if (isForJob) compiler.addSource(LINKED, LINKED_SOURCE);
  const { result, diagnostics } = await compiler.compile({ mainFilePath: isForJob ? LINKED : '/main.typ', format: CompileFormatEnum.pdf, inputs: { panel: '1', role: '', ...(isForJob && { job: linkId(JOB), sent: 'cv' }) }, diagnostics: 'full' });
  const pdf = Buffer.from(result ?? []).toString('latin1');
  return {
    links: [...pdf.matchAll(/\/URI ?\(([^)]*)\)/g)].map(([, link]) => link),
    title: /\/Title ?\(A title\)/.test(pdf) || pdf.includes('A title'),
    pages: pdf.match(/\/Type ?\/Page\b/g)?.length,
    /** Where each link is on the page, which moves when anything does. */
    places: [...pdf.matchAll(/\/Rect ?\[([^\]]*)\]/g)].map(([, place]) => place),
    problems: diagnostics as { path: string; range: string; severity: string }[] | undefined,
  };
}

describe("a job's CV", () => {
  it('has the ID in every link to the portfolio, also the ones its layout makes', async () => {
    expect((await build(true)).links).toEqual([`${SITE}/from-the-layout/?utm_source=cv&${ID}`, ...LINKS.map(([, out]) => out), `${SITE}/bare/?utm_source=cv&${ID}`]);
  });

  it('is the same page as without it', async () => {
    const [plain, linked] = [await build(false), await build(true)];
    expect(plain.links).toEqual([`${SITE}/from-the-layout/`, ...LINKS.map(([link]) => link), `${SITE}/bare/`]);
    expect([linked.places, linked.pages, linked.title]).toEqual([plain.places, plain.pages, plain.title]);
    expect([plain.pages, plain.title, plain.places.length]).toEqual([1, true, LINKS.length + 2]);
  });

  it('still says where its own errors are', async () => {
    const [first] = (await build(true, `${CV}#nothing`)).problems!;
    expect(first).toMatchObject({ path: '/main.typ', severity: 'error' });
    expect(Number(first!.range.split(':')[0]) + 1).toBe(CV.split('\n').length);
  });
});

describe('the ID in plain words', () => {
  it.each(LINKS)('%s', (link, out) => expect(withJob(link, { id: linkId(JOB), sent: 'cv' })).toBe(out));

  it('goes in a sentence without taking its punctuation, and in an address that has no https', () => {
    const letter = { job: JOB, purpose: 'letter' } as const;
    const sent = `${SITE}/?utm_source=letter&${ID}`;
    expect(asSent(letter, `See ${SITE}/. Or my work (${SITE}/), at roger-egito.github.io/.\nMail me@roger-egito.github.io`)).toBe(`See ${sent}. Or my work (${sent}), at ${sent}.\nMail me@roger-egito.github.io`);
  });

  it("isn't there for one that isn't for a job", () => {
    expect(jobLinkOf({ job: null, purpose: 'cv' })).toBeNull();
    expect(asSent({ job: null, purpose: 'letter' }, `${SITE}/`)).toBe(`${SITE}/`);
  });
});
