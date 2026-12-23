/**
 * Pictures are converted in the browser before upload, so whoever adds one never needs an
 * image editor: any picture becomes a WebP at most 1920px wide, the size and format the
 * site's art is kept in. Astro makes the smaller versions from it at build time.
 */
import { MAX_IMAGE_WIDTH } from '../config.ts';
import { sideOf, type Crop } from './crop.ts';

export async function toWebp(file: File, maxWidth = MAX_IMAGE_WIDTH, quality = 0.86): Promise<Blob> {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, maxWidth / bitmap.width);
  const width = Math.round(bitmap.width * scale);
  const height = Math.round(bitmap.height * scale);
  const blob = await draw(width, height, quality, (context) => context.drawImage(bitmap, 0, 0, width, height));
  bitmap.close();
  return blob;
}

/** A picture's icon is shown at most this big, twice over for sharp screens. */
const ICON_SIDE = 160;

/** The part of a picture someone chose for their icon, as an address that holds the whole picture. */
export async function iconOf(image: HTMLImageElement, { x, y, zoom }: Crop): Promise<string> {
  const side = sideOf({ width: image.naturalWidth, height: image.naturalHeight }, zoom);
  const blob = await draw(ICON_SIDE, ICON_SIDE, 0.86, (context) => context.drawImage(image, x - side / 2, y - side / 2, side, side, 0, 0, ICON_SIDE, ICON_SIDE));
  return `data:image/webp;base64,${btoa(String.fromCharCode(...new Uint8Array(await blob.arrayBuffer())))}`;
}

async function draw(width: number, height: number, quality: number, paint: (context: OffscreenCanvasRenderingContext2D) => void): Promise<Blob> {
  const canvas = new OffscreenCanvas(width, height);
  const context = canvas.getContext('2d');
  if (!context) throw new Error('This browser can\'t convert pictures.');
  context.imageSmoothingQuality = 'high';
  paint(context);
  const blob = await canvas.convertToBlob({ type: 'image/webp', quality });
  if (blob.type !== 'image/webp') throw new Error('This browser can\'t save WebP pictures. Try Chrome, Edge or Firefox.');
  return blob;
}
