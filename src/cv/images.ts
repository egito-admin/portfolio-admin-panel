/** A drawn CV as image files, one per page. */
export interface PageImage {
  svg: string;
  /** In points, 72 to the inch. */
  width: number;
  height: number;
}

/** Each page as an SVG of its own. The invisible text for selecting words stays out: other programs can't read it. */
export function pageImages(drawn: string): PageImage[] {
  const root = new DOMParser().parseFromString(drawn, 'text/html').querySelector('svg');
  if (!root) return [];
  for (const layer of root.querySelectorAll('foreignObject')) layer.remove();
  const pages = [...root.querySelectorAll<SVGGElement>('.typst-page')];
  return pages.map((page) => {
    const width = Number(page.getAttribute('data-page-width'));
    const height = Number(page.getAttribute('data-page-height'));
    const copy = root.cloneNode(true) as SVGSVGElement;
    [...copy.querySelectorAll('.typst-page')].forEach((other, index) => {
      if (index !== pages.indexOf(page)) other.remove();
      else other.removeAttribute('transform');
    });
    copy.setAttribute('viewBox', `0 0 ${width} ${height}`);
    copy.setAttribute('width', `${width}pt`);
    copy.setAttribute('height', `${height}pt`);
    const paper = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
    for (const [name, value] of Object.entries({ width, height, fill: '#fff' })) paper.setAttribute(name, String(value));
    copy.prepend(paper);
    return { svg: new XMLSerializer().serializeToString(copy), width, height };
  });
}

const svgBlob = (svg: string) => new Blob([svg], { type: 'image/svg+xml' });

/** Dots per inch of an exported PNG: sharp in print, and about 2 MB at most. */
const DPI = 300;

export async function toPng({ svg, width, height }: PageImage, dpi = DPI): Promise<Blob> {
  const image = new Image();
  image.src = URL.createObjectURL(svgBlob(svg));
  try {
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = Math.round((width / 72) * dpi);
    canvas.height = Math.round((height / 72) * dpi);
    canvas.getContext('2d')!.drawImage(image, 0, 0, canvas.width, canvas.height);
    return await new Promise((resolve, reject) => canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('The image could not be made.'))), 'image/png'));
  } finally {
    URL.revokeObjectURL(image.src);
  }
}
