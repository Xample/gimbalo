import type { RandomAccessReader } from '../io/reader';
import { boxEnd, findBoxPath, payloadStart, readBoxHeader, type BoxHeader } from '../mp4/boxes';
import type { Mat3 } from '../math/mat3';

/**
 * Metadata written by the Xiaomi Mi Sphere (Madventure firmware) in `moov/udta/madv`.
 *
 * The `madv` box is a container of sub-boxes:
 *   cutl, fltr, caif (capture info, starts with the date), gpsx, lutz (stitching LUT), tlyd.
 * `tlyd` holds one orientation matrix per video frame: 9 little-endian float32 (row-major 3×3),
 * followed by zero padding up to the fixed box size.
 */
export interface MadvMetadata {
  /** Sub-box types found in `madv`, in file order. */
  boxes: string[];
  /** Capture date `YYYY-MM-DD` read from `caif`, when present. */
  captureDate?: string;
  /** Orientation matrices, one per frame, as written by the camera. */
  orientations: Mat3[];
}

const MATRIX_BYTES = 9 * 4;

export async function readMadvMetadata(reader: RandomAccessReader): Promise<MadvMetadata | undefined> {
  const madv = await findBoxPath(reader, ['moov', 'udta', 'madv']);
  if (!madv) return undefined;

  const boxes = await listChildren(reader, madv);
  const tlyd = boxes.find((b) => b.type === 'tlyd');
  const caif = boxes.find((b) => b.type === 'caif');

  const orientations = tlyd ? parseOrientations(await reader.read(payloadStart(tlyd), tlyd.size - tlyd.headerSize)) : [];
  const captureDate = caif ? parseCaptureDate(await reader.read(payloadStart(caif), 8)) : undefined;
  return { boxes: boxes.map((b) => b.type), captureDate, orientations };
}

async function listChildren(reader: RandomAccessReader, parent: BoxHeader): Promise<BoxHeader[]> {
  const children: BoxHeader[] = [];
  let offset = payloadStart(parent);
  const end = boxEnd(parent);
  while (end - offset >= 8) {
    const box = await readBoxHeader(reader, offset, end);
    children.push(box);
    offset = boxEnd(box);
  }
  return children;
}

/** Decodes consecutive matrices until the zero padding (or any non-rotation data) starts. */
export function parseOrientations(payload: Uint8Array): Mat3[] {
  const view = new DataView(payload.buffer, payload.byteOffset, payload.byteLength);
  const matrices: Mat3[] = [];
  for (let offset = 0; offset + MATRIX_BYTES <= payload.byteLength; offset += MATRIX_BYTES) {
    const m: number[] = [];
    for (let i = 0; i < 9; i++) m.push(view.getFloat32(offset + i * 4, true));
    if (!looksLikeRotation(m as unknown as Mat3)) break;
    matrices.push(m as unknown as Mat3);
  }
  return matrices;
}

/**
 * A rotation matrix has unit rows; the padding is all zeros, which fails this check. The
 * tolerance is generous on purpose: sensor matrices drift a bit and are re-orthonormalized later,
 * and stopping early would silently drop the end of the track.
 */
export function looksLikeRotation(m: Mat3, tolerance = 0.3): boolean {
  for (let row = 0; row < 3; row++) {
    const a = m[row * 3]!, b = m[row * 3 + 1]!, c = m[row * 3 + 2]!;
    if (Math.abs(Math.hypot(a, b, c) - 1) > tolerance) return false;
  }
  return true;
}

function parseCaptureDate(bytes: Uint8Array): string | undefined {
  const text = String.fromCharCode(...bytes);
  return /^\d{8}$/.test(text) ? `${text.slice(0, 4)}-${text.slice(4, 6)}-${text.slice(6, 8)}` : undefined;
}
