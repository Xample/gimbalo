/**
 * Scores every signed axis permutation (× transpose) by how well fully-stabilized frames of a
 * mostly static scene overlap. Lower = better.
 *   npx tsx scripts/score-imu.ts <video.MP4> [frame ...]
 */
import { execFileSync } from 'node:child_process';
import { NodeFileReader } from './nodeReader';
import { readMadvMetadata } from '../src/core/madv/madvMetadata';
import { MI_SPHERE_CONVENTION, OrientationTrack } from '../src/core/imu/orientationTrack';
import { apply, type Mat3 } from '../src/core/math/mat3';
import { equirectangularRay } from '../src/core/sphere/projection';
import { DEFAULT_RIG, rigMatrices, sampleRig } from '../src/core/sphere/fisheye';

const [video, ...frameArgs] = process.argv.slice(2);
const SRC_W = 960, SRC_H = 480, W = 192, H = 96;
const reader = await NodeFileReader.open(video!);
const meta = (await readMadvMetadata(reader))!;
const frames = frameArgs.map(Number);
const images = frames.map((frame) => new Uint8Array(execFileSync('ffmpeg', ['-v', 'error', '-i', video!, '-vf', `select=eq(n\\,${frame}),scale=${SRC_W}:${SRC_H},format=gray`, '-frames:v', '1', '-f', 'rawvideo', '-'], { maxBuffer: 1 << 26 })));
const lens = rigMatrices(DEFAULT_RIG);

function signedPermutations(): Mat3[] {
  const perms = [[0, 1, 2], [0, 2, 1], [1, 0, 2], [1, 2, 0], [2, 0, 1], [2, 1, 0]];
  const out: Mat3[] = [];
  for (const p of perms) for (let signs = 0; signs < 8; signs++) {
    const m = new Array(9).fill(0);
    p.forEach((col, row) => { m[row * 3 + col] = signs & (1 << row) ? -1 : 1; });
    out.push(m as unknown as Mat3);
  }
  return out;
}

function render(image: Uint8Array, correction: Mat3): Float32Array {
  const out = new Float32Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const s = sampleRig(apply(correction, equirectangularRay((x + 0.5) / W * 2 - 1, 1 - (y + 0.5) / H * 2)), DEFAULT_RIG, lens);
    const p = s.weightA >= 0.5 ? s.a : s.b;
    out[y * W + x] = image[Math.min(SRC_H - 1, Math.floor(p.v * SRC_H)) * SRC_W + Math.min(SRC_W - 1, Math.floor(p.u * SRC_W))]!;
  }
  return out;
}

const results: Array<{ name: string; score: number }> = [];
if (process.env.OFFSETS) {
  const track = new OrientationTrack(meta.orientations, 30, MI_SPHERE_CONVENTION);
  for (let offset = -6; offset <= 6; offset++) {
    const renders = frames.map((f, k) => render(images[k]!, track.correction(f, { mode: 'full', headingSmoothing: 0, frameOffset: offset, rollingShutter: 0, imageSmoothing: 0 })));
    console.log(offset, score(renders).toFixed(2));
  }
  process.exit(0);
}
for (const transpose of [false, true]) signedPermutations().forEach((axes, i) => {
  const track = new OrientationTrack(meta.orientations, 30, { transpose, axes });
  const renders = frames.map((f, k) => render(images[k]!, track.correction(f, { mode: 'full', headingSmoothing: 0, frameOffset: 0, rollingShutter: 0, imageSmoothing: 0 })));
  results.push({ name: `${transpose ? 'T' : 'N'} #${i} ${JSON.stringify(axes)}`, score: score(renders) });
});

function score(renders: Float32Array[]): number {
  let sum = 0, n = 0;
  for (let a = 0; a < renders.length; a++) for (let b = a + 1; b < renders.length; b++) {
    // ignore the poles (|lat| > 60°) where the photographer's hand/body dominate
    for (let y = H / 6; y < (5 * H) / 6; y++) for (let x = 0; x < W; x++) { sum += Math.abs(renders[a]![y * W + x]! - renders[b]![y * W + x]!); n++; }
  }
  return sum / n;
}
results.sort((a, b) => a.score - b.score);
console.log(results.slice(0, 8).map((r) => `${r.score.toFixed(2)}  ${r.name}`).join('\n'));
console.log('worst', results.at(-1)!.score.toFixed(2));
await reader.close();
