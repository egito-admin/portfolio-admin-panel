/** Hands the browser a file to save. */
export function download(name: string, content: BlobPart, type = 'text/plain;charset=utf-8') {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const link = Object.assign(document.createElement('a'), { href: url, download: name });
  link.click();
  // The browser has its own copy a moment after the click.
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/** Every PDF has the same name, so an employer never sees what a CV is called in here. */
export const PDF_NAME = 'Roger_Egito_CV.pdf';
export const LETTER_PDF_NAME = 'Roger_Egito_Cover_Letter.pdf';
