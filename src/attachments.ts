/**
 * Files someone sends along with a request to Claude (Attachments.tsx). They reach Claude
 * through its connector, which reads one at a time, so each has to fit in one answer: a text goes
 * as it is, and an image is made smaller until it fits. A clip goes in a bucket until Claude adds it to the media.
 */
import { ApiError } from './api.ts';
import { CLAUDE_BUCKET, MAX_CLIP_BYTES } from './config.ts';
import { IN_PORTFOLIO, type SentFile } from './content/claude.ts';
import { toWebp } from './content/images.ts';
import { isClip } from './content/media.ts';
import { inGames } from './content/paths.ts';
import { supabase } from './supabase.ts';

export const MAX_FILES = 5;
/** A request from a chat takes more, since it's for everything asked there. */
export const MAX_CHAT_FILES = 20;
/** Characters of one file. A connector's answer holds about 150,000 (claude.com/docs/connectors/building). */
const ROOM = 120_000;
/** The longest side an image starts from. */
const SIDE = 1600;

/** Characters of a picture as it goes in the media, so five of them fit in a request (the check on `files` in egito-backend). */
const FULL_ROOM = 1_400_000;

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

/** An image small enough for one of Claude's answers. */
export async function imageFile(name: string, file: Blob): Promise<SentFile> {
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

/** A picture as the panel would upload it. Undefined where this browser can't make one: Claude still sees it then, and can't add it to the media. */
async function fullPicture(file: File): Promise<string | undefined> {
  for (const quality of [0.86, 0.7, 0.5]) {
    const blob = await toWebp(file, undefined, quality).catch(() => null);
    if (!blob) return undefined;
    const content = await encoded(blob);
    if (content.length <= FULL_ROOM) return content;
  }
  return undefined;
}

const waiting = () => supabase.storage.from(CLAUDE_BUCKET);

async function clipFile(name: string, file: File): Promise<SentFile> {
  if (file.type !== 'video/mp4') throw new Error(`${name} isn't an MP4, and clips have to be.`);
  if (file.size > MAX_CLIP_BYTES) throw new Error(`${name} is ${(file.size / 1048576).toFixed(1)} MB. Clips go up to ${MAX_CLIP_BYTES / 1048576} MB, so convert it smaller first (npm run preview:make in the portfolio).`);
  const object = `${crypto.randomUUID()}.mp4`;
  const { error } = await waiting().upload(object, file, { contentType: file.type });
  if (error) throw new ApiError(`Uploading ${name}: ${error.message}`);
  return { name, type: file.type, content: '', object };
}

/** Deletes clips no request has. One that stays behind is found by dropOldClips. */
export const dropClips = async (objects: string[]) => void (objects.length && (await waiting().remove(objects).catch(() => {})));

/** Deletes the clips that were uploaded for a request that was never sent, or is gone. */
export async function dropOldClips(): Promise<void> {
  const { data } = await supabase.rpc('claude_old_files');
  await dropClips((data ?? []) as string[]);
}

/** An SVG is a drawing written as text, and Claude reads it as one. */
export async function readAttachment(file: File, name = file.name): Promise<SentFile> {
  if (file.type.startsWith('video/')) return clipFile(name, file);
  return file.type.startsWith('image/') && file.type !== 'image/svg+xml' ? { ...(await imageFile(name, file)), full: await fullPicture(file) } : textFile(name, file);
}

/** A reference to a file the portfolio already has, by its path in the repo and an address that shows it. */
export async function mediaReference(path: string, url: string | null): Promise<SentFile> {
  const name = inGames(path);
  if (isClip(path)) return { name, type: IN_PORTFOLIO.clip, content: '' };
  const response = url ? await fetch(url).catch(() => null) : null;
  if (!response?.ok) throw new Error(`${name} couldn't be read. Try again.`);
  const { type, content } = await imageFile(name, await response.blob());
  return { name, type: IN_PORTFOLIO.picture, content: `data:${type};base64,${content}` };
}
