/**
 * Measures how much rotation is left between consecutive stabilized frames ("jitter"), by
 * registering each frame onto the next one (Gauss-Newton on 3 rotation angles, robust weights).
 * A static scene filmed handheld should give ~0° once stabilization is perfect.
 *
 *   npx tsx scripts/residual-jitter.ts <video.MP4> [step] [maxFrames]
 */
import { execFileSync } from 'node:child_process';
import { NodeFileReader } from './nodeReader';
import { readMadvMetadata } from '../src/core/madv/madvMetadata';
import { OrientationTrack } from '../src/core/imu/orientationTrack';
import { apply, DEG, expRotation, multiply, transpose, type Mat3, type Vec3 } from '../src/core/math/mat3';
import { DEFAULT_RIG, rigMatrices, sampleRig } from '../src/core/sphere/fisheye';
import { sampleBilinear, type GrayImage } from '../src/core/stitch/autoAlign';

const [video, stepArg, maxArg] = process.argv.slice(2);
const STEP = Number(stepArg ?? 3), MAX = Number(maxArg ?? 600);
const W = 480, H = 240;
const reader = await NodeFileReader.open(video!);
const meta = (await readMadvMetadata(reader))!;
const track = new OrientationTrack(meta.orientations, 30);
const raw = execFileSync('ffmpeg', ['-v', 'error', '-i', video!, '-vf', `scale=${W}:${H},gblur=sigma=1.5,format=gray`, '-frames:v', String(MAX), '-f', 'rawvideo', '-'], { maxBuffer: 1 << 30 });
const frames: GrayImage[] = [];
for (let o = 0; o + W * H <= raw.length; o += W * H) frames.push({ width: W, height: H, data: Float32Array.from(raw.subarray(o, o + W * H)) });
console.log(`${frames.length} frames, ${meta.orientations.length} samples`);

// Reference directions: Fibonacci sphere, avoiding the bottom (hands, body) and the very top.
const dirs: Vec3[] = [];
for (let i = 0, n = 2400; i < n; i++) {
  const z = 1 - (2 * (i + 0.5)) / n, r = Math.sqrt(1 - z * z), phi = i * Math.PI * (3 - Math.sqrt(5));
  if (z > -0.45 && z < 0.85) dirs.push([r * Math.cos(phi), r * Math.sin(phi), z]);
}
const lens = rigMatrices(DEFAULT_RIG);

interface Model { offset: number; readout: number; stabilize: boolean }

/** Colour seen in direction `d` of the stabilized world at frame `f`. */
function sample(f: number, d: Vec3, m: Model): number {
  const image = frames[f]!;
  if (!m.stabilize) return pick(image, d);
  const t0 = f + m.offset;
  let cam = apply(transpose(track.orientationAt(t0)), d);
  if (m.readout !== 0) {
    const s = sampleRig(cam, DEFAULT_RIG, lens);
    const v = (s.weightA >= 0.5 ? s.a : s.b).v;
    cam = apply(transpose(track.orientationAt(t0 + m.readout * (v - 0.5))), d);
  }
  return pick(image, cam);
}
function pick(image: GrayImage, cam: Vec3): number {
  const s = sampleRig(cam, DEFAULT_RIG, lens);
  const p = s.weightA >= 0.5 ? s.a : s.b;
  return sampleBilinear(image, p.u, p.v);
}

/** Rotation (degrees) best mapping frame f+1 onto frame f. */
function register(f: number, m: Model): number {
  const ref = dirs.map((d) => sample(f, d, m));
  let p: Vec3 = [0, 0, 0];
  const h = 0.05 * DEG;
  const residuals = (q: Vec3) => { const R = expRotation(q); return dirs.map((d, k) => sample(f + 1, apply(R, d), m) - ref[k]!); };
  for (let iter = 0; iter < 6; iter++) {
    const r0 = residuals(p);
    const J = [0, 1, 2].map((axis) => { const q: [number, number, number] = [p[0], p[1], p[2]]; q[axis] = q[axis]! + h; return residuals(q).map((v, k) => (v - r0[k]!) / h); });
    const mad = median(r0.map(Math.abs)) * 1.4826 + 1e-3;
    const A = [[0, 0, 0], [0, 0, 0], [0, 0, 0]], b = [0, 0, 0];
    r0.forEach((r, k) => {
      const w = Math.abs(r) < 2 * mad ? 1 : (2 * mad) / Math.abs(r); // Huber
      for (let i = 0; i < 3; i++) { b[i]! -= w * J[i]![k]! * r; for (let j = 0; j < 3; j++) A[i]![j]! += w * J[i]![k]! * J[j]![k]!; }
    });
    const dp = solve3(A, b);
    p = [p[0] + dp[0], p[1] + dp[1], p[2] + dp[2]];
    if (Math.hypot(...dp) < 0.005 * DEG) break;
  }
  return Math.hypot(...p) / DEG;
}
const median = (v: number[]) => { const s = [...v].sort((a, b) => a - b); return s[s.length >> 1]!; };
function solve3(A: number[][], b: number[]): Vec3 {
  const det = (m: number[][]) => m[0]![0]! * (m[1]![1]! * m[2]![2]! - m[1]![2]! * m[2]![1]!) - m[0]![1]! * (m[1]![0]! * m[2]![2]! - m[1]![2]! * m[2]![0]!) + m[0]![2]! * (m[1]![0]! * m[2]![1]! - m[1]![1]! * m[2]![0]!);
  const D = det(A) || 1e-12;
  return [0, 1, 2].map((c) => det(A.map((row, r) => row.map((v, j) => (j === c ? b[r]! : v)))) / D) as unknown as Vec3;
}

const pairs: number[] = [];
for (let f = 0; f + 1 < frames.length; f += STEP) pairs.push(f);
// MODELS="offset/readout,…" e.g. "0/0,-0.5/0,0/0.6"; default: raw + a sweep of offsets.
const configs: Array<[string, Model]> = (process.env.MODELS ?? 'raw,-1/0,-0.5/0,0/0,0.5/0').split(',').map((spec) => {
  if (spec === 'raw') return ['brut (sans gyro)', { offset: 0, readout: 0, stabilize: false }];
  const [offset, readout] = spec.split('/').map(Number);
  return [`décalage ${offset} · rolling shutter ${readout}`, { offset: offset!, readout: readout!, stabilize: true }];
});
for (const [name, model] of configs) {
  const values = pairs.map((f) => register(f, model));
  const sorted = [...values].sort((a, b) => a - b);
  const mean = values.reduce((a, b) => a + b, 0) / values.length;
  console.log(`${name.padEnd(36)} moyenne ${mean.toFixed(3)}°  médiane ${sorted[sorted.length >> 1]!.toFixed(3)}°  p90 ${sorted[Math.floor(sorted.length * 0.9)]!.toFixed(3)}°`);
}
void multiply; void (0 as unknown as Mat3);
await reader.close();
