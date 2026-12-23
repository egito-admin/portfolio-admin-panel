/** What a drawn CV says: its pages, its text in reading order and its links. */
export interface DrawnPage {
  pages: number;
  lines: string[];
  links: string[];
}

export function readPage(svg: string): DrawnPage {
  const root = new DOMParser().parseFromString(svg, 'text/html');
  return {
    pages: root.querySelectorAll('.typst-page').length,
    lines: [...root.querySelectorAll('.tsel')].map((element) => element.textContent ?? ''),
    links: [...new Set([...root.querySelectorAll('a')].map((link) => link.getAttribute('xlink:href') ?? link.getAttribute('href') ?? '').filter(Boolean))],
  };
}
