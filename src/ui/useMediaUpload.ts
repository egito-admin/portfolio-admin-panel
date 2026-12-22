/**
 * Uploading pictures and clips into a game's folder or the shared one, for the write-up's picture settings
 * and the Media page. Pictures become WebP on the way (images.ts), clips have to be small
 * MP4s, and a name that's taken gets a number. A replacement keeps the old file's name, so
 * every page that uses it shows the new one. An upload is a saved change, like any edit.
 */
import { useState } from 'react';
import { MAX_CLIP_BYTES } from '../config.ts';
import { toWebp } from '../content/images.ts';
import { isClip } from '../content/media.ts';
import { freeName, inGames, mediaFileName, mediaPath } from '../content/paths.ts';
import { useWorkspace } from '../workspace.tsx';

/** A file as the repo takes it, or an error saying why it can't. */
async function prepare(file: File): Promise<{ blob: Blob; type: string; extension: 'webp' | 'mp4' }> {
  if (file.type.startsWith('video/')) {
    if (file.type !== 'video/mp4') throw new Error('Clips have to be MP4.');
    if (file.size > MAX_CLIP_BYTES) throw new Error(`That clip is ${(file.size / 1048576).toFixed(1)} MB. Clips go up to ${MAX_CLIP_BYTES / 1048576} MB, so convert it smaller first (npm run preview:make in the portfolio).`);
    return { blob: file, type: 'video/mp4', extension: 'mp4' };
  }
  if (file.type === 'image/gif') throw new Error('A GIF would be saved as a still picture. Convert it to an MP4 clip first.');
  if (file.type.startsWith('image/')) return { blob: await toWebp(file), type: 'image/webp', extension: 'webp' };
  throw new Error('Choose a picture or an MP4 clip.');
}

export function useMediaUpload(folder: string) {
  const ws = useWorkspace();
  const [busy, setBusy] = useState<string | null>(null);
  const [errors, setErrors] = useState<string[]>([]);

  /** Uploads the files one by one and returns the new paths, as a <Media> tag writes them. One that fails doesn't stop the rest. */
  const send = async (files: File[]): Promise<string[]> => {
    // The workspace this function sees is from before the first upload, so the names given
    // out along the way are kept here.
    const given = new Set<string>();
    const failed: string[] = [];
    setErrors([]);
    for (const [index, file] of files.entries()) {
      setBusy(files.length > 1 ? `Uploading ${index + 1} of ${files.length}…` : 'Uploading…');
      try {
        const { blob, type, extension } = await prepare(file);
        const path = freeName(mediaPath(folder, mediaFileName(file.name, extension)), (candidate) => given.has(candidate) || ws.exists(candidate));
        await ws.upload(path, blob, type);
        given.add(path);
      } catch (failure) {
        failed.push(`${file.name}: ${(failure as Error).message}`);
      }
    }
    setErrors(failed);
    setBusy(null);
    return [...given].map(inGames);
  };

  /** Puts another picture or clip in a file's place, under the same name. */
  const replace = async (path: string, file: File) => {
    setErrors([]);
    setBusy('Replacing…');
    try {
      const { blob, type, extension } = await prepare(file);
      if (!path.endsWith(`.${extension}`)) throw new Error(isClip(path) ? 'A clip can only be replaced by an MP4 clip.' : 'A picture can only be replaced by a picture.');
      await ws.upload(path, blob, type);
    } catch (failure) {
      setErrors([`${file.name}: ${(failure as Error).message}`]);
    }
    setBusy(null);
  };

  return { busy, errors, send, replace };
}
