/**
 * Files someone sends along with a request to Claude (ClaudeButton.tsx). They reach Claude
 * through its connector, which reads one at a time, so each has to fit in one answer: a text goes
 * as it is, and an image is made smaller until it fits.
 */
import { IN_PORTFOLIO, type SentFile } from './content/claude.ts';
import { isClip } from './content/media.ts';
import { inGames } from './content/paths.ts';

export const MAX_FILES = 5;
/** Characters of one file. A connector's answer holds about 150,000 (claude.com/docs/connectors/building). */
const ROOM = 120_000;
/** The longest side an image starts from. */
const SIDE = 1600;

const encoded = (blob: Blob) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve((reader.result as string).split(',')[1]!);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });

/** Draws an image no longer than `side`, on white where it's transparent. */
async function drawn(image: ImageBitmap, side: number, quality: number): Promise<Blob> {
  const scale = Math.min(1, side / Math.max(image.width, image.height));
  const canvas = new OffscreenCanvas(Math.max(1, Math.round(image.width * scale)), Math.max(1, Math.round(image.height * scale)));
  const context = canvas.getContext('2d')!;
  context.fillStyle = '#fff';
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  const blob = await canvas.convertToBlob({ type: 'image/webp', quality });
  // Safari can't write WebP, and gives a PNG instead.
  return blob.type === 'image/webp' ? blob : canvas.convertToBlob({ type: 'image/jpeg', quality });
}

async function imageFile(name: string, file: Blob): Promise<SentFile> {
  const image = await createImageBitmap(file).catch(() => {
    throw new Error(`${name} can't be opened as an image here. Try it as a PNG or JPEG.`);
  });
  try {
    for (let side = SIDE; ; side *= 0.75) {
      for (const quality of [0.9, 0.7]) {
        const blob = await drawn(image, side, quality);
        const content = await encoded(blob);
        if (content.length <= ROOM) return { name, type: blob.type, content };
      }
    }
  } finally {
    image.close();
  }
}

async function textFile(name: string, file: File): Promise<SentFile> {
  let content: string;
  try {
    content = new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer());
    if (content.includes('\0')) throw new Error();
  } catch {
    throw new Error(`${name} can't go from here, only images and text files. Add it to the message in Claude, before you send it there.`);
  }
  if (!content.trim()) throw new Error(`${name} is empty.`);
  if (content.length > ROOM) throw new Error(`${name} is too long to go from here. Add it to the message in Claude, before you send it there.`);
  return { name, type: 'text/plain', content };
}

/** An SVG is a drawing written as text, and Claude reads it as one. */
export const readAttachment = (file: File, name = file.name): Promise<SentFile> => (file.type.startsWith('image/') && file.type !== 'image/svg+xml' ? imageFile(name, file) : textFile(name, file));

/** A reference to a file the portfolio already has, by its path in the repo and an address that shows it. */
export async function mediaReference(path: string, url: string | null): Promise<SentFile> {
  const name = inGames(path);
  if (isClip(path)) return { name, type: IN_PORTFOLIO.clip, content: '' };
  const response = url ? await fetch(url).catch(() => null) : null;
  if (!response?.ok) throw new Error(`${name} couldn't be read. Try again.`);
  const { type, content } = await imageFile(name, await response.blob());
  return { name, type: IN_PORTFOLIO.picture, content: `data:${type};base64,${content}` };
}
