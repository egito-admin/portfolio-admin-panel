/**
 * A zip of small files, for downloading the whole library or a CV's pages. Stored without
 * compression, which every unzipper reads, so it needs no library.
 */
const TABLE = Uint32Array.from({ length: 256 }, (_, index) => {
  let value = index;
  for (let bit = 0; bit < 8; bit++) value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
  return value;
});

const crc32 = (bytes: Uint8Array) => {
  let crc = 0xffffffff;
  for (const byte of bytes) crc = TABLE[(crc ^ byte) & 0xff]! ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
};

const numbers = (...fields: [value: number, bytes: 2 | 4][]) => {
  const view = new DataView(new ArrayBuffer(fields.reduce((sum, [, bytes]) => sum + bytes, 0)));
  let at = 0;
  for (const [value, bytes] of fields) {
    if (bytes === 2) view.setUint16(at, value, true);
    else view.setUint32(at, value, true);
    at += bytes;
  }
  return new Uint8Array(view.buffer);
};

/** Names in a zip are paths, and two files can't share one: the second "CV.typ" becomes "CV (2).typ". */
export function fileNames(names: string[], extension: string): string[] {
  const taken = new Set<string>();
  return names.map((name) => {
    const clean = name.replace(/[<>:"/\\|?*\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').replace(/^[. ]+|[. ]+$/g, '') || 'CV';
    let candidate = `${clean}${extension}`;
    for (let copy = 2; taken.has(candidate.toLowerCase()); copy++) candidate = `${clean} (${copy})${extension}`;
    taken.add(candidate.toLowerCase());
    return candidate;
  });
}

export function zip(files: { name: string; data: string | Uint8Array }[], now = new Date()): Uint8Array<ArrayBuffer> {
  const encode = new TextEncoder();
  const time = (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1);
  const date = ((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate();
  const parts: Uint8Array[] = [];
  const directory: Uint8Array[] = [];
  let offset = 0;
  for (const file of files) {
    const name = encode.encode(file.name);
    const data = typeof file.data === 'string' ? encode.encode(file.data) : file.data;
    // Version 2.0, names in UTF-8, stored, and the same fields twice as the format wants.
    const shared = numbers([20, 2], [0x0800, 2], [0, 2], [time, 2], [date, 2], [crc32(data), 4], [data.length, 4], [data.length, 4], [name.length, 2], [0, 2]);
    parts.push(numbers([0x04034b50, 4]), shared, name, data);
    directory.push(numbers([0x02014b50, 4], [20, 2]), shared, numbers([0, 2], [0, 2], [0, 2], [0, 4], [offset, 4]), name);
    offset += 4 + shared.length + name.length + data.length;
  }
  const size = directory.reduce((sum, part) => sum + part.length, 0);
  const all = [...parts, ...directory, numbers([0x06054b50, 4], [0, 2], [0, 2], [files.length, 2], [files.length, 2], [size, 4], [offset, 4], [0, 2])];
  const result = new Uint8Array(offset + size + 22);
  let at = 0;
  for (const part of all) {
    result.set(part, at);
    at += part.length;
  }
  return result;
}
