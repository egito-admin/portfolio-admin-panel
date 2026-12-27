/**
 * Typst in a web worker: takes a CV with its layout and files, gives back the drawn page
 * (SVG) or the PDF, and the errors with their lines. The compiler is a 30 MB file (11 MB to
 * download), so it's kept in the browser's cache storage after the first visit.
 *
 * A CV can only read what it's given here, and community packages from Typst's own server.
 * It has no way to reach any other address or file.
 */
import { initOptions, MemoryAccessModel } from '@myriaddreamin/typst.ts';
import { CompileFormatEnum, createTypstCompiler, createTypstFontBuilder, type DiagnosticsData } from '@myriaddreamin/typst.ts/compiler';
import { createTypstRenderer } from '@myriaddreamin/typst.ts/renderer';
import compilerUrl from '@myriaddreamin/typst-ts-web-compiler/pkg/typst_ts_web_compiler_bg.wasm?url';
import rendererUrl from '@myriaddreamin/typst-ts-renderer/pkg/typst_ts_renderer_bg.wasm?url';
import { isFont, packageName } from './files.ts';
import bold from './fonts/lmroman10-bold.otf?url';
import italic from './fonts/lmroman10-italic.otf?url';
import regular from './fonts/lmroman10-regular.otf?url';
import title from './fonts/lmroman12-bold.otf?url';
import caps from './fonts/lmromancaps10-regular.otf?url';
import { LINKED, LINKED_SOURCE } from './jobLinks.ts';
import { readerFile, readerFiles, WORDS } from './plainText.ts';
import type { Answer, Request } from './typst.ts';

const CACHE = 'typst';

/** A build names its files by their content, so a cached one is never out of date. */
async function cached(url: string): Promise<Response> {
  if (import.meta.env.DEV || !globalThis.caches) return fetch(url);
  const cache = await caches.open(CACHE);
  const hit = await cache.match(url);
  if (hit) return hit;
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Typst could not be downloaded (${response.status})`);
  // With no room to keep it, it's downloaded again next time.
  await cache.put(url, response.clone()).catch(() => {});
  const current = [compilerUrl, rendererUrl].map((path) => new URL(path, self.location.href).href);
  for (const old of await cache.keys()) if (!current.includes(old.url)) await cache.delete(old);
  return response;
}

// ── packages ─────────────────────────────────────────────────────────────────────────

const { withAccessModel, withPackageRegistry } = initOptions;
const access = new MemoryAccessModel();
/** Each package used so far, by "name-version": the file it came in, and its Typst files' text. */
const packages = new Map<string, { bytes: Uint8Array<ArrayBuffer>; source: string }>();

/** Typst asks in the middle of drawing and can't wait, which is what a synchronous request is for. */
function download(name: string): Uint8Array<ArrayBuffer> | null {
  const request = new XMLHttpRequest();
  request.open('GET', `https://packages.typst.org/preview/${name}.tar.gz`, false);
  request.responseType = 'arraybuffer';
  try {
    request.send();
  } catch {
    return null;
  }
  return request.status === 200 ? new Uint8Array(request.response as ArrayBuffer) : null;
}

/** What the compiler lends for unpacking. */
interface Context {
  untar: (data: Uint8Array, each: (path: string, data: Uint8Array, time: number) => void) => void;
}

/** Files of packages that came with a sent CV, waiting to be asked for. */
const kept = new Map<string, Uint8Array<ArrayBuffer>>();

const registry = {
  resolve(spec: { namespace: string; name: string; version: string }, context: Context): string | undefined {
    if (spec.namespace !== 'preview') return undefined;
    const name = `${spec.name}-${spec.version}`;
    const folder = `/@memory/packages/${name}`;
    if (packages.has(name)) return folder;
    const bytes = kept.get(name) ?? download(name);
    if (!bytes) return undefined;
    let source = '';
    context.untar(bytes, (path, data, time) => {
      access.insertFile(`${folder}/${path}`, data, new Date(time));
      if (path.endsWith('.typ')) source += new TextDecoder().decode(data);
    });
    packages.set(name, { bytes, source });
    return folder;
  },
};

/** The packages some Typst text uses, and the ones those use. */
function packagesOf(texts: string[]): Map<string, Uint8Array<ArrayBuffer>> {
  const found = new Map<string, Uint8Array<ArrayBuffer>>();
  for (const left = [...texts]; left.length; ) {
    for (const [, name, version] of left.pop()!.matchAll(/@preview\/([\w-]+):(\d+\.\d+\.\d+)/g)) {
      const known = packages.get(`${name}-${version}`);
      if (!known || found.has(`${name}-${version}`)) continue;
      found.set(`${name}-${version}`, known.bytes);
      left.push(known.source);
    }
  }
  return found;
}

// ── starting ─────────────────────────────────────────────────────────────────────────

async function start() {
  const compiler = createTypstCompiler();
  const renderer = createTypstRenderer();
  const own = Promise.all([regular, bold, italic, title, caps].map(async (url) => new Uint8Array(await (await fetch(url)).arrayBuffer())));
  await Promise.all([
    compiler.init({ getModule: () => cached(compilerUrl), beforeBuild: [withAccessModel(access), withPackageRegistry(registry)] }),
    renderer.init({ getModule: () => cached(rendererUrl), beforeBuild: [] }),
  ]);
  const fonts = await own;
  let using: string | null = null;
  /** Gives Typst our fonts and the CV's own. Building the list again takes a moment, so only when they change. */
  const setFonts = async (extra: { object: string; bytes: Uint8Array }[]) => {
    const key = extra.map((font) => font.object).join();
    if (key === using) return;
    const builder = createTypstFontBuilder();
    await builder.init({ getModule: () => cached(compilerUrl) });
    for (const font of [...fonts, ...extra.map(({ bytes }) => bytes)]) await builder.addFontData(font);
    await builder.build(async (resolver) => compiler.setFonts(resolver));
    using = key;
  };
  return { compiler, renderer, setFonts };
}

let started: ReturnType<typeof start> | undefined;
/** Every file sent so far, by its name in storage. */
const objects = new Map<string, Uint8Array<ArrayBuffer>>();

/** What the compiler says about a file it wasn't given. */
const NO_FILE = /^failed to load file \(access denied\)/;

self.onmessage = async ({ data }: MessageEvent<Request>) => {
  const answer: Answer = { id: data.id, problems: [] };
  try {
    for (const { object, bytes } of data.fresh) objects.set(object, bytes);
    const { compiler, renderer, setFonts } = await (started ??= start());
    const files = data.files.map(({ path, object }) => ({ path, object, bytes: objects.get(object)! }));
    await setFonts(files.filter((file) => isFont(file.path)));
    compiler.resetShadow();
    for (const { path, bytes } of files) {
      const name = packageName(path);
      if (name) kept.set(name, bytes);
      else compiler.mapShadow(`/${path}`, bytes);
    }
    // The layout refuses to build more than one page, except in the panel, which has to
    // show what runs over. The checks count the pages here instead. Its links to the
    // portfolio open the page of this role.
    const inputs = { panel: '1', role: data.role ?? '', ...(data.job && { job: data.job.id, sent: data.job.sent }) };
    const problemsOf = (diagnostics: DiagnosticsData['full'][] | undefined) =>
      (diagnostics ?? []).map((item) => {
        const [line, column] = item.range.split('-')[0]!.split(':').map(Number);
        const file = item.package ? item.package : readerFile(item.path).replace(/^\//, '');
        return { file: file === 'main.typ' ? 'main' : file === 'layout.typ' ? 'layout' : file, line: (line || 0) + 1, column: column || 0, severity: item.severity === 'warning' ? ('warning' as const) : ('error' as const), message: item.message.replace(NO_FILE, "there's no file with this name in Files") };
      });
    if (data.want === 'words') {
      const sources = readerFiles(data);
      for (const [path, text] of sources) compiler.addSource(path, text);
      await compiler.runWithWorld({ mainFilePath: sources[0]![0], inputs }, async (world) => {
        const { diagnostics, hasError } = await world.compile({ diagnostics: 'full' });
        answer.problems = problemsOf(diagnostics);
        if (!hasError) [answer.words] = await world.query<string[]>({ selector: WORDS, field: 'value' });
      });
      return self.postMessage(answer);
    }
    compiler.addSource('/main.typ', data.content);
    if (data.layout !== null) compiler.addSource('/layout.typ', data.layout);
    if (data.job) compiler.addSource(LINKED, LINKED_SOURCE);
    const { result, diagnostics } = await compiler.compile({
      mainFilePath: data.job ? LINKED : '/main.typ',
      format: data.want === 'pdf' ? CompileFormatEnum.pdf : CompileFormatEnum.vector,
      inputs,
      diagnostics: 'full',
    });
    await compiler.evictCache(30);
    answer.problems = problemsOf(diagnostics);
    if (result && data.want === 'pdf') {
      answer.pdf = result;
      answer.packages = packagesOf([data.content, data.layout ?? '', ...files.filter((file) => file.path.endsWith('.typ')).map((file) => new TextDecoder().decode(file.bytes))]);
    } else if (result) answer.svg = await renderer.renderSvg({ format: 'vector', artifactContent: result, data_selection: { body: true, defs: true, css: true, js: false } });
  } catch (failure) {
    answer.crash = String((failure as Error)?.message ?? failure);
  }
  self.postMessage(answer);
};
