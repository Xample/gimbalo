import { encodeBox } from './mp4/boxes';
import type { Mat3 } from './math/mat3';

export const concat = (...parts: Uint8Array[]): Uint8Array => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.byteLength, 0));
  let offset = 0;
  for (const p of parts) { out.set(p, offset); offset += p.byteLength; }
  return out;
};

export const ascii = (text: string): Uint8Array => new TextEncoder().encode(text);

export function floatMatrices(matrices: readonly Mat3[], paddingBytes = 0): Uint8Array {
  const out = new Uint8Array(matrices.length * 36 + paddingBytes);
  const view = new DataView(out.buffer);
  matrices.forEach((m, i) => m.forEach((v, j) => view.setFloat32(i * 36 + j * 4, v, true)));
  return out;
}

/** A minimal file laid out like a Mi Sphere MP4: ftyp, a big mdat, moov/udta/madv. */
export function fakeMadvFile(matrices: readonly Mat3[], mdatPayload = 1_000_000): Uint8Array {
  const madv = encodeBox('madv', concat(
    encodeBox('cutl', new Uint8Array(164)),
    encodeBox('caif', concat(ascii('20180430'), new Uint8Array(120))),
    encodeBox('lutz', new Uint8Array(4000)),
    encodeBox('tlyd', floatMatrices(matrices, 360)),
  ));
  return concat(
    encodeBox('ftyp', ascii('avc1mp42isom')),
    encodeBox('mdat', new Uint8Array(mdatPayload)),
    encodeBox('moov', concat(encodeBox('mvhd', new Uint8Array(100)), encodeBox('udta', madv))),
  );
}
