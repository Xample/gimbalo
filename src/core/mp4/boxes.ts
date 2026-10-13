import type { RandomAccessReader } from '../io/reader';

/** An ISO-BMFF (MP4) box located in a file: `offset` is where its header starts. */
export interface BoxHeader {
  type: string;
  offset: number;
  /** Total size, header included. */
  size: number;
  headerSize: number;
}

export const payloadStart = (box: BoxHeader): number => box.offset + box.headerSize;
export const boxEnd = (box: BoxHeader): number => box.offset + box.size;

export class Mp4FormatError extends Error {
  override name = 'Mp4FormatError';
}

const LARGE_HEADER = 16;

/**
 * Decodes a box header from bytes. `available` bounds the box: a size of 0 means
 * "until the end of the enclosing container", as allowed by the spec.
 */
export function decodeBoxHeader(bytes: Uint8Array, offset: number, absoluteOffset: number, available: number): BoxHeader {
  if (bytes.byteLength - offset < 8) throw new Mp4FormatError(`Truncated box header at ${absoluteOffset}`);
  const view = new DataView(bytes.buffer, bytes.byteOffset + offset);
  let size = view.getUint32(0);
  const type = String.fromCharCode(bytes[offset + 4]!, bytes[offset + 5]!, bytes[offset + 6]!, bytes[offset + 7]!);
  let headerSize = 8;
  if (size === 1) {
    if (bytes.byteLength - offset < LARGE_HEADER) throw new Mp4FormatError(`Truncated 64-bit box header at ${absoluteOffset}`);
    size = Number(view.getBigUint64(8));
    headerSize = LARGE_HEADER;
  } else if (size === 0) {
    size = available;
  }
  if (size < headerSize) throw new Mp4FormatError(`Invalid size ${size} for box '${type}' at ${absoluteOffset}`);
  return { type, offset: absoluteOffset, size, headerSize };
}

/** Reads the header of the box starting at `offset`, never more than 16 bytes. */
export async function readBoxHeader(reader: RandomAccessReader, offset: number, end = reader.size): Promise<BoxHeader> {
  const bytes = await reader.read(offset, Math.min(LARGE_HEADER, end - offset));
  return decodeBoxHeader(bytes, 0, offset, end - offset);
}

/**
 * Finds the first direct child of type `type` in [start, end) by hopping from header to header.
 * Cost: one tiny read per sibling, regardless of how large the siblings (e.g. `mdat`) are.
 */
export async function findChild(reader: RandomAccessReader, type: string, start: number, end: number): Promise<BoxHeader | undefined> {
  let offset = start;
  while (end - offset >= 8) {
    const box = await readBoxHeader(reader, offset, end);
    if (box.type === type) return box;
    offset = boxEnd(box);
  }
  return undefined;
}

/** Resolves a path such as `['moov', 'udta', 'madv']` from the top of the file. */
export async function findBoxPath(reader: RandomAccessReader, path: readonly string[]): Promise<BoxHeader | undefined> {
  let start = 0;
  let end = reader.size;
  let box: BoxHeader | undefined;
  for (const type of path) {
    box = await findChild(reader, type, start, end);
    if (!box) return undefined;
    start = payloadStart(box);
    end = Math.min(boxEnd(box), reader.size);
  }
  return box;
}

/** Synchronously lists the boxes laid out back to back in `bytes` (offsets relative to `bytes`). */
export function listBoxes(bytes: Uint8Array, start = 0, end = bytes.byteLength): BoxHeader[] {
  const boxes: BoxHeader[] = [];
  let offset = start;
  while (end - offset >= 8) {
    const box = decodeBoxHeader(bytes, offset, offset, end - offset);
    boxes.push(box);
    offset = boxEnd(box);
  }
  return boxes;
}

/** Builds a box from a type and its payload. */
export function encodeBox(type: string, payload: Uint8Array): Uint8Array {
  if (type.length !== 4) throw new Error(`Box type must be 4 characters: '${type}'`);
  const out = new Uint8Array(8 + payload.byteLength);
  new DataView(out.buffer).setUint32(0, out.byteLength);
  for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
  out.set(payload, 8);
  return out;
}
