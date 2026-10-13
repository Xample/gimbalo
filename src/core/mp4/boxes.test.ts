import { describe, expect, it } from 'vitest';
import { BytesReader, CountingReader } from '../io/reader';
import { concat, ascii } from '../test-helpers';
import { decodeBoxHeader, encodeBox, findBoxPath, listBoxes, Mp4FormatError } from './boxes';

describe('boxes', () => {
  it('encodes and decodes a box header', () => {
    const box = encodeBox('free', new Uint8Array(10));
    expect(decodeBoxHeader(box, 0, 0, box.byteLength)).toEqual({ type: 'free', offset: 0, size: 18, headerSize: 8 });
  });

  it('decodes 64-bit sizes', () => {
    const bytes = new Uint8Array(16);
    const view = new DataView(bytes.buffer);
    view.setUint32(0, 1);
    bytes.set(ascii('mdat'), 4);
    view.setBigUint64(8, 5_000_000_000n);
    expect(decodeBoxHeader(bytes, 0, 0, 1e12)).toMatchObject({ type: 'mdat', size: 5_000_000_000, headerSize: 16 });
  });

  it('treats size 0 as "until the end"', () => {
    const bytes = concat(new Uint8Array([0, 0, 0, 0]), ascii('mdat'), new Uint8Array(20));
    expect(decodeBoxHeader(bytes, 0, 0, 28).size).toBe(28);
  });

  it('rejects impossible sizes', () => {
    const bytes = concat(new Uint8Array([0, 0, 0, 4]), ascii('free'));
    expect(() => decodeBoxHeader(bytes, 0, 0, 8)).toThrow(Mp4FormatError);
  });

  it('lists sibling boxes', () => {
    const bytes = concat(encodeBox('ftyp', new Uint8Array(4)), encodeBox('moov', new Uint8Array(2)));
    expect(listBoxes(bytes).map((b) => b.type)).toEqual(['ftyp', 'moov']);
  });

  it('finds a nested box by hopping headers, without reading the payloads it skips', async () => {
    const file = concat(
      encodeBox('ftyp', new Uint8Array(4)),
      encodeBox('mdat', new Uint8Array(3_000_000)),
      encodeBox('moov', concat(encodeBox('mvhd', new Uint8Array(4)), encodeBox('udta', encodeBox('madv', new Uint8Array(8))))),
    );
    const reader = new CountingReader(new BytesReader(file));
    const madv = await findBoxPath(reader, ['moov', 'udta', 'madv']);
    expect(madv).toMatchObject({ type: 'madv', size: 16 });
    expect(reader.reads.length).toBeLessThanOrEqual(6);
    expect(reader.bytesRead).toBeLessThanOrEqual(6 * 16);
  });

  it('returns undefined for a missing path', async () => {
    const file = encodeBox('moov', encodeBox('mvhd', new Uint8Array(4)));
    expect(await findBoxPath(new BytesReader(file), ['moov', 'udta'])).toBeUndefined();
  });
});
