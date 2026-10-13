/**
 * Renders stabilized equirectangular frames for every candidate IMU axis convention, as one
 * contact sheet per convention. The right convention keeps the horizon flat on every frame.
 *
 *   npx tsx scripts/calibrate-imu.ts <video.MP4> <outDir> [frame ...]
 */
import { execFileSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { NodeFileReader } from './nodeReader';
import { readMadvMetadata } from '../src/core/madv/madvMetadata';
import { MI_SPHERE_CONVENTION, OrientationTrack, type ImuConvention } from '../src/core/imu/orientationTrack';
import { apply, rotationZ, IDENTITY, type Mat3 } from '../src/core/math/mat3';
import { equirectangularRay } from '../src/core/sphere/projection';
import { DEFAULT_RIG, rigMatrices, sampleRig } from '../src/core/sphere/fisheye';

const [video, outDir, ...frameArgs] = process.argv.slice(2);
if (!video || !outDir) throw new Error('usage: calibrate-imu.ts <video> <outDir> [frames]');
mkdirSync(outDir, { recursive: true });

const SRC_W = 1920, SRC_H = 960, OUT_W = 512, OUT_H = 256;
const reader = await NodeFileReader.open(video);
const meta = await readMadvMetadata(reader);
if (!meta) throw new Error('No madv metadata');
const frames = frameArgs.length ? frameArgs.map(Number) : [0, Math.floor(meta.orientations.length / 3), Math.floor((2 * meta.orientations.length) / 3)];

function grab(frame: number): Uint8Array {
  const raw = execFileSync('ffmpeg', ['-v', 'error', '-i', video!, '-vf', `select=eq(n\\,${frame}),scale=${SRC_W}:${SRC_H}`, '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], { maxBuffer: 1 << 28 });
  return new Uint8Array(raw);
}

const images = frames.map(grab);
const lensMatrices = rigMatrices(DEFAULT_RIG);
const candidates: Array<[string, ImuConvention]> = [];
for (const transpose of [false, true]) for (const quarter of [0, 1, 2, 3]) {
  candidates.push([`${transpose ? 'T' : 'N'}-z${quarter * 90}`, { transpose, axes: rotationZ((quarter * Math.PI) / 2) }]);
}
candidates.push(['raw', { transpose: false, axes: IDENTITY }]);
if (process.env.ONLY_BEST) candidates.splice(0, candidates.length, ['best', MI_SPHERE_CONVENTION], ['raw', { transpose: false, axes: IDENTITY }]);


for (const [name, convention] of candidates) {
  const track = new OrientationTrack(meta.orientations, 30, convention);
  const sheet = new Uint8Array(OUT_W * OUT_H * frames.length * 3);
  frames.forEach((frame, f) => {
    const correction: Mat3 = name === 'raw' ? IDENTITY : track.correction(frame, { mode: 'full', headingSmoothing: 0, frameOffset: 0, rollingShutter: 0, imageSmoothing: 0 });
    const src = images[f]!;
    for (let y = 0; y < OUT_H; y++) for (let x = 0; x < OUT_W; x++) {
      const ray = apply(correction, equirectangularRay((x + 0.5) / OUT_W * 2 - 1, 1 - (y + 0.5) / OUT_H * 2));
      const s = sampleRig(ray, DEFAULT_RIG, lensMatrices);
      const pick = s.weightA >= 0.5 ? s.a : s.b;
      const sx = Math.min(SRC_W - 1, Math.floor(pick.u * SRC_W)), sy = Math.min(SRC_H - 1, Math.floor(pick.v * SRC_H));
      const o = ((f * OUT_H + y) * OUT_W + x) * 3, i = (sy * SRC_W + sx) * 3;
      sheet[o] = src[i]!; sheet[o + 1] = src[i + 1]!; sheet[o + 2] = src[i + 2]!;
    }
  });
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-s', `${OUT_W}x${OUT_H * frames.length}`, '-i', '-', `${outDir}/${name}.png`], { input: sheet });
  console.log('wrote', name);
}
await reader.close();
