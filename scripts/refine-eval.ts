/**
 * Validates the image-based refinement: residual rotations are measured with one set of sphere
 * directions, the corrected video is evaluated with a disjoint set (so the score is not the
 * estimator grading itself).
 *   npx tsx scripts/refine-eval.ts <video.MP4> [maxFrames] [sigma frames,…]
 */
import { execFileSync } from 'node:child_process';
import { NodeFileReader } from './nodeReader';
import { readMadvMetadata } from '../src/core/madv/madvMetadata';
import { DEFAULT_STABILIZATION, OrientationTrack } from '../src/core/imu/orientationTrack';
import { apply, DEG, type Vec3 } from '../src/core/math/mat3';
import { DEFAULT_RIG, rigMatrices, sampleRig } from '../src/core/sphere/fisheye';
import { sampleBilinear, type GrayImage } from '../src/core/stitch/autoAlign';
import { refinementPath, registerRotation, sphereDirections } from '../src/core/stabilize/refine';

const [video, maxArg, sigmaArg] = process.argv.slice(2);
const W = 480, H = 240;
const reader = await NodeFileReader.open(video!);
const meta = (await readMadvMetadata(reader))!;
const track = new OrientationTrack(meta.orientations, 30);
const raw = execFileSync('ffmpeg', ['-v', 'error', '-i', video!, '-vf', `scale=${W}:${H},gblur=sigma=1.5,format=gray`, '-frames:v', String(maxArg ?? 600), '-f', 'rawvideo', '-'], { maxBuffer: 1 << 30 });
const frames: GrayImage[] = [];
for (let o = 0; o + W * H <= raw.length; o += W * H) frames.push({ width: W, height: H, data: Float32Array.from(raw.subarray(o, o + W * H)) });
const lens = rigMatrices(DEFAULT_RIG);
const settings = { ...DEFAULT_STABILIZATION, mode: 'full' as const };
const all = sphereDirections(2400, -0.45, 0.85);
const dirsA = all.filter((_, i) => i % 2 === 0), dirsB = all.filter((_, i) => i % 2 === 1);

function sampler(f: number, refinement?: readonly Vec3[]) {
  const C = track.correction(f, settings, refinement), spin = track.spin(f, settings), image = frames[f]!;
  return (d: Vec3) => {
    const s = sampleRig(apply(C, d), DEFAULT_RIG, lens, spin);
    const p = s.weightA >= 0.5 ? s.a : s.b;
    return sampleBilinear(image, p.u, p.v);
  };
}
const residualsWith = (dirs: Vec3[], refinement?: readonly Vec3[]) => frames.slice(0, -1).map((_, f) => {
  const ref = sampler(f, refinement);
  return registerRotation(dirs.map(ref), sampler(f + 1, refinement), dirs, { iterations: 5 });
});
const stats = (r: Vec3[]) => {
  const deg = r.map((v) => Math.hypot(...v) / DEG).sort((a, b) => a - b);
  return `moyenne ${(deg.reduce((a, b) => a + b, 0) / deg.length).toFixed(3)}°  médiane ${deg[deg.length >> 1]!.toFixed(3)}°  p90 ${deg[Math.floor(deg.length * 0.9)]!.toFixed(3)}°`;
};

const t0 = Date.now();
const measured = residualsWith(dirsA);
console.log(`${frames.length} images, analyse ${((Date.now() - t0) / frames.length).toFixed(0)} ms/image`);
console.log('gyro seul       (directions B)', stats(residualsWith(dirsB)));
for (const sigma of (sigmaArg ?? '3,8,20').split(',').map(Number)) {
  const corr = refinementPath(measured, sigma);
  console.log(`gyro + image σ=${String(sigma).padEnd(3)}(directions B)`, stats(residualsWith(dirsB, corr)));
  if (process.env.EVAL_A) console.log(`gyro + image σ=${String(sigma).padEnd(3)}(directions A)`, stats(residualsWith(dirsA, corr)));
}
await reader.close();
