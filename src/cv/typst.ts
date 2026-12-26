/**
 * The panel's side of the Typst worker. One worker serves every CV on the page, one text
 * at a time. If the compiler itself breaks or never answers, the worker is thrown away and
 * the next text starts a new one, since a broken WebAssembly module stays broken.
 */
import { readObject } from './api.ts';
import type { Source } from './files.ts';
import { tidy } from './plainText.ts';

export interface SourceProblem {
  /** 'main' is the CV and 'layout' its layout. Anything else is one of their files, or a package. */
  file: string;
  /** 1-based. */
  line: number;
  column: number;
  severity: 'error' | 'warning';
  message: string;
}

export interface Request extends Source {
  id: number;
  want: 'svg' | 'pdf' | 'words';
  /** What's in the files the worker hasn't been given yet. */
  fresh: { object: string; bytes: Uint8Array<ArrayBuffer> }[];
}

export interface Answer {
  id: number;
  problems: SourceProblem[];
  svg?: string;
  pdf?: Uint8Array;
  /** A letter's words, not tidied yet (plainText.ts). */
  words?: string;
  /** With a PDF, the community packages it was built with, as downloaded, by "name-version". */
  packages?: Map<string, Uint8Array<ArrayBuffer>>;
  crash?: string;
}

/** Long enough to download the compiler on a slow phone connection the first time. */
const FIRST_WAIT = 180_000;
/** A package or a font of the CV can still have to come down. */
const WAIT = 60_000;

let worker: Worker | null = null;
let ready = false;
let last = 0;
let queue: Promise<unknown> = Promise.resolve();
/** The files this worker already has. */
let given = new Set<string>();

function stop() {
  worker?.terminate();
  worker = null;
  ready = false;
  given = new Set();
}

async function ask(source: Source, want: Request['want']): Promise<Answer> {
  const objects = [...new Set(source.files.map((file) => file.object))].filter((object) => !given.has(object));
  const fresh = await Promise.all(objects.map(async (object) => ({ object, bytes: await readObject(object) })));
  worker ??= new Worker(new URL('./typst.worker.ts', import.meta.url), { type: 'module' });
  const current = worker;
  const id = ++last;
  return new Promise((resolve, reject) => {
    const fail = (message: string) => {
      clearTimeout(timer);
      stop();
      reject(new Error(message));
    };
    const timer = setTimeout(() => fail('Typst took too long to answer.'), ready ? WAIT : FIRST_WAIT);
    current.onerror = (event) => fail(event.message || 'Typst could not start.');
    current.onmessage = ({ data }: MessageEvent<Answer>) => {
      if (data.id !== id) return;
      if (data.crash) return fail(data.crash);
      clearTimeout(timer);
      ready = true;
      resolve(data);
    };
    current.postMessage({ ...source, id, want, fresh } satisfies Request);
    for (const object of objects) given.add(object);
  });
}

function next(source: Source, want: Request['want']): Promise<Answer> {
  const answer = queue.then(() => ask(source, want));
  queue = answer.catch(() => {});
  return answer;
}

/** True once the compiler is loaded, so a page can say when it's still downloading. */
export const typstReady = () => ready;

/** Draws a CV: the page as SVG (missing when the text has an error) and the problems found. */
export const drawCv = (source: Source) => next(source, 'svg');

/** What a problem's file is called on the page, like " of the layout". */
export const inFile = (file: string) => (file === 'main' ? '' : file === 'layout' ? ' of the layout' : ` of ${file}`);

const firstError = (problems: SourceProblem[], otherwise: string) => {
  const error = problems.find((problem) => problem.severity === 'error');
  return new Error(error ? `Line ${error.line}${inFile(error.file)}: ${error.message}` : otherwise);
};

/** A letter as only its words, or throws the first error in the text. */
export async function wordsOf(source: Source): Promise<string> {
  const { words, problems } = await next(source, 'words');
  if (words === undefined) throw firstError(problems, 'The words could not be read.');
  return tidy(words);
}

/** Builds the PDF, or throws the first error in the text. */
export async function buildPdf(source: Source): Promise<{ pdf: Blob; packages: Map<string, Uint8Array<ArrayBuffer>> }> {
  const { pdf, problems, packages } = await next(source, 'pdf');
  if (!pdf) throw firstError(problems, 'The PDF could not be built.');
  return { pdf: new Blob([pdf as Uint8Array<ArrayBuffer>], { type: 'application/pdf' }), packages: packages ?? new Map() };
}
