import { describe, expect, it } from 'vitest';
import { BytesReader } from '../io/reader';
import { concat } from '../test-helpers';
import { encodeBox, findBoxPath, listBoxes } from './boxes';
import { appendToUdta } from './edit';

describe('appendToUdta', () => {
  const madv = encodeBox('madv', new Uint8Array(12));

  it('creates udta when missing', async () => {
    const moov = appendToUdta(encodeBox('moov', encodeBox('mvhd', new Uint8Array(4))), madv);
    expect(listBoxes(moov)[0]!.size).toBe(moov.byteLength);
    expect(await findBoxPath(new BytesReader(moov), ['moov', 'udta', 'madv'])).toMatchObject({ size: 20 });
  });

  it('appends to an existing udta and fixes both sizes', async () => {
    const moov = appendToUdta(encodeBox('moov', concat(encodeBox('udta', encodeBox('meta', new Uint8Array(3))), encodeBox('trak', new Uint8Array(5)))), madv);
    const reader = new BytesReader(moov);
    expect(await findBoxPath(reader, ['moov', 'udta', 'meta'])).toBeDefined();
    expect(await findBoxPath(reader, ['moov', 'udta', 'madv'])).toBeDefined();
    expect(await findBoxPath(reader, ['moov', 'trak'])).toMatchObject({ size: 13 });
  });
});
