import { existsSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { BytesReader, CountingReader } from '../io/reader';
import { fakeMadvFile, floatMatrices } from '../test-helpers';
import { rotationZ, type Mat3 } from '../math/mat3';
import { looksLikeRotation, parseOrientations, readMadvMetadata } from './madvMetadata';
import { NodeFileReader } from '../../../scripts/nodeReader';

const matrices: Mat3[] = [rotationZ(0), rotationZ(0.1), rotationZ(0.2)];

describe('parseOrientations', () => {
  it('reads float32 matrices and stops at the zero padding', () => {
    const parsed = parseOrientations(floatMatrices(matrices, 72));
    expect(parsed).toHaveLength(3);
    expect(parsed[1]![1]).toBeCloseTo(-Math.sin(0.1), 6);
  });

  it('rejects non-rotation data', () => {
    expect(looksLikeRotation([0, 0, 0, 0, 0, 0, 0, 0, 0])).toBe(false);
    expect(looksLikeRotation([2, 0, 0, 0, 1, 0, 0, 0, 1])).toBe(false);
  });
});

describe('readMadvMetadata', () => {
  it('extracts orientations and capture date from moov/udta/madv', async () => {
    const meta = await readMadvMetadata(new BytesReader(fakeMadvFile(matrices)));
    expect(meta?.boxes).toEqual(['cutl', 'caif', 'lutz', 'tlyd']);
    expect(meta?.captureDate).toBe('2018-04-30');
    expect(meta?.orientations).toHaveLength(3);
  });

  it('is instant: reads headers plus the tlyd payload only, never the video data', async () => {
    const file = fakeMadvFile(matrices, 50_000_000);
    const reader = new CountingReader(new BytesReader(file));
    await readMadvMetadata(reader);
    expect(reader.reads.length).toBeLessThan(20);
    expect(reader.bytesRead).toBeLessThan(2_000);
  });

  it('returns undefined for a regular MP4', async () => {
    const meta = await readMadvMetadata(new BytesReader(fakeMadvFile([]).subarray(0, 40)));
    expect(meta).toBeUndefined();
  });
});

// Integration with real camera files, when they are available on this machine.
const SAMPLE = new URL('../../../../madvViewer/src/assets/test.MP4', import.meta.url).pathname;
describe.skipIf(!existsSync(SAMPLE))('real Mi Sphere file', () => {
  it('finds one orientation per frame in a few reads', async () => {
    const reader = new CountingReader(await NodeFileReader.open(SAMPLE));
    const meta = await readMadvMetadata(reader);
    expect(meta?.boxes).toEqual(['cutl', 'fltr', 'caif', 'gpsx', 'lutz', 'tlyd']);
    expect(meta?.orientations.length).toBeGreaterThanOrEqual(579); // the clip has 579 frames
    expect(reader.reads.length).toBeLessThan(20);
  });
});
