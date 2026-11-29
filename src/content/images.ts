/**
 * Pictures are converted in the browser before upload, so whoever adds one never needs an
 * image editor: any picture becomes a WebP at most 1920px wide, the size and format the
 * site's art is kept in. Astro makes the smaller versions from it at build time.
 */
import { MAX_IMAGE_WIDTH } from '../config.ts';

export async function toWebp(file: File, maxWidth = MAX_IMAGE_WIDTH, quality = 0.86): Promise<Blob> {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, maxWidth / bitmap.width);
  const width = Math.round(bitmap.width * scale);
  const height = Math.round(bitmap.height * scale);
  const canvas = new OffscreenCanvas(width, height);
  const context = canvas.getContext('2d');
  if (!context) throw new Error('This browser can\'t convert pictures.');
  context.drawImage(bitmap, 0, 0, width, height);
  bitmap.close();
  const blob = await canvas.convertToBlob({ type: 'image/webp', quality });
  if (blob.type !== 'image/webp') throw new Error('This browser can\'t save WebP pictures. Try Chrome, Edge or Firefox.');
  return blob;
}
