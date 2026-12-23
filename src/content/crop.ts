/** The square cut out of a picture for a person's icon: its middle, in the picture's own pixels, and how far it's zoomed in. */
export interface Crop {
  x: number;
  y: number;
  zoom: number;
}
export interface Size {
  width: number;
  height: number;
}

export const MOST_ZOOM = 8;

/** The side of the square. With no zoom it's the biggest one that fits. */
export const sideOf = ({ width, height }: Size, zoom: number) => Math.min(width, height) / zoom;

/** The same crop, moved back inside of the picture. */
export function inside(size: Size, crop: Crop): Crop {
  const zoom = Math.min(MOST_ZOOM, Math.max(1, crop.zoom));
  const half = sideOf(size, zoom) / 2;
  const within = (at: number, room: number) => Math.min(room - half, Math.max(half, at));
  return { x: within(crop.x, size.width), y: within(crop.y, size.height), zoom };
}

export const middleOf = ({ width, height }: Size): Crop => ({ x: width / 2, y: height / 2, zoom: 1 });
