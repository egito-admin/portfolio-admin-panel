/** A CV or a letter as it goes in a form, without opening it: its PDF, or a letter's words. */
import { ApiError } from '../api.ts';
import { keptPdf, loadCv, presentSource, type CvDocument } from './api.ts';
import { LETTER_PDF_NAME, PDF_NAME } from './download.ts';
import { buildPdf, wordsOf } from './typst.ts';

async function open(id: string): Promise<CvDocument> {
  const cv = await loadCv(id);
  if (!cv) throw new ApiError('It was deleted.');
  return cv;
}
const sourceOf = async (cv: CvDocument) => presentSource(cv, (cv.layoutId && (await loadCv(cv.layoutId))) || undefined);

/** One that was sent comes as it was sent. */
export async function readyPdf(id: string): Promise<{ name: string; pdf: Blob }> {
  const cv = await open(id);
  const pdf = (cv.frozenAt && (await keptPdf(id, 'sent'))) || (await buildPdf(await sourceOf(cv))).pdf;
  return { name: cv.purpose === 'letter' ? LETTER_PDF_NAME : PDF_NAME, pdf };
}

export async function readyWords(id: string): Promise<string> {
  const cv = await open(id);
  return cv.isText ? cv.content : wordsOf(await sourceOf(cv));
}
