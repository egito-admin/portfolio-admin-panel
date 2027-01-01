/** Copying something that takes a moment to make. The browser only allows a copy at the click, so it gets a promise of the words. */
type Words = () => Promise<string>;

/** `html` is the same with its look, for where that can be pasted. */
export async function copyWords(text: string | Words, html?: Words): Promise<void> {
  let failure: Error | null = null;
  try {
    if (typeof text === 'string') return await navigator.clipboard.writeText(text);
    const words = text().catch((problem: Error) => {
      failure = problem;
      throw problem;
    });
    const as = (type: string, found: Promise<string>) => ({ [type]: found.then((content) => new Blob([content], { type })) });
    await navigator.clipboard.write([new ClipboardItem({ ...as('text/plain', words), ...(html && as('text/html', html())) })]);
  } catch {
    throw failure ?? new Error('The browser blocked copying. Select the text and copy it yourself.');
  }
}
