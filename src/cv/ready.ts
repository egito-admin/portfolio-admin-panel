/** A CV, a letter or an email as it goes out, without opening it: its PDF, a letter's words, or an email with its look. */
import { ApiError } from '../api.ts';
import { keptPdf, loadCv, presentSource, type CvDocument } from './api.ts';
import { LETTER_PDF_NAME, PDF_NAME } from './download.ts';
import { emailHtml, emailOf, plainBody } from './email.ts';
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

/** An email as Outlook takes it, and without its look. */
export async function readyEmail(id: string): Promise<{ html: string; text: string }> {
  const { content } = await open(id);
  const body = emailOf(content)?.body ?? content;
  return { html: emailHtml(body), text: plainBody(body) };
}

export async function readyWords(id: string): Promise<string> {
  const cv = await open(id);
  return cv.isText ? cv.content : wordsOf(await sourceOf(cv));
}
