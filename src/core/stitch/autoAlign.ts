import { DEG, apply, type Vec3 } from '../math/mat3';
import { projectToLens, rigMatrices, type LensCalibration, type RigCalibration } from '../sphere/fisheye';

/** Single-channel image (luma), values in any range. */
export interface GrayImage {
  width: number;
  height: number;
  data: Float32Array;
}

export interface AlignOptions {
  /** Half-width in degrees of the band around the seam that is compared. */
  band?: number;
  /** Also fit the field of view shared by both lenses. */
  fitFov?: boolean;
  /** Largest correction explored, in degrees. */
  range?: number;
}

export interface AlignResult {
  rig: RigCalibration;
  /** Mismatch along the seam (1 − normalized cross-correlation), before and after. */
  before: number;
  after: number;
}

/**
 * Lines the two hemispheres up: lens B's orientation (and optionally the shared FOV) is tuned so
 * that both lenses agree on what they see in their overlap, using normalized cross-correlation
 * (robust to the exposure difference between the two sensors). Coordinate descent with
 * shrinking steps: cheap, deterministic, and good enough for corrections of a few degrees.
 */
export function autoAlign(frames: readonly GrayImage[], rig: RigCalibration, options: AlignOptions = {}): AlignResult {
  const band = options.band ?? 3;
  const range = options.range ?? 6;
  const rays = seamRays(Math.min(band, rig.lenses[0].fov / 2 - 90.5));
  const cost = (candidate: RigCalibration) => seamMismatch(frames, candidate, rays);

  type Param = { get: (r: RigCalibration) => number; set: (r: RigCalibration, v: number) => RigCalibration; min: number; max: number };
  const lensB = (key: 'yaw' | 'pitch' | 'roll'): Param => ({
    get: (r) => r.lenses[1][key],
    set: (r, v) => withLens(r, 1, { [key]: v }),
    min: rig.lenses[1][key] - range,
    max: rig.lenses[1][key] + range,
  });
  const params: Param[] = [lensB('yaw'), lensB('pitch'), lensB('roll')];
  if (options.fitFov) {
    params.push({
      get: (r) => r.lenses[0].fov,
      set: (r, v) => withLens(withLens(r, 0, { fov: v }), 1, { fov: v }),
      min: 182, max: 204,
    });
  }

  const before = cost(rig);
  let best = rig, bestCost = before;
  for (let step = 2; step >= 0.05; step /= 2) {
    let improved = true;
    while (improved) {
      improved = false;
      for (const param of params) {
        for (const direction of [1, -1]) {
          const value = param.get(best) + direction * step;
          if (value < param.min || value > param.max) continue;
          const candidate = param.set(best, value);
          const c = cost(candidate);
          if (c < bestCost - 1e-9) {
            best = candidate;
            bestCost = c;
            improved = true;
          }
        }
      }
    }
  }
  return { rig: best, before, after: bestCost };
}

function withLens(rig: RigCalibration, index: 0 | 1, patch: Partial<LensCalibration>): RigCalibration {
  const lenses = [...rig.lenses] as [LensCalibration, LensCalibration];
  lenses[index] = { ...lenses[index], ...patch };
  return { ...rig, lenses };
}

/** Rays of the camera frame spread over the band where both lenses see the scene. */
export function seamRays(band: number, rings = 5, perRing = 540): Vec3[] {
  const rays: Vec3[] = [];
  for (let r = 0; r < rings; r++) {
    const theta = (90 - band + (2 * band * r) / Math.max(1, rings - 1)) * DEG;
    for (let i = 0; i < perRing; i++) {
      const phi = (2 * Math.PI * i) / perRing;
      rays.push([Math.cos(theta), Math.sin(theta) * Math.cos(phi), Math.sin(theta) * Math.sin(phi)]);
    }
  }
  return rays;
}

/** 1 − NCC between what lens A and lens B see along the seam, averaged over frames. */
export function seamMismatch(frames: readonly GrayImage[], rig: RigCalibration, rays: readonly Vec3[]): number {
  const [toA, toB] = rigMatrices(rig);
  let total = 0;
  for (const frame of frames) {
    const a: number[] = [], b: number[] = [];
    for (const ray of rays) {
      const pa = projectToLens(apply(toA, ray), 0, rig.lenses[0]);
      const pb = projectToLens(apply(toB, ray), 1, rig.lenses[1]);
      if (!pa.visible || !pb.visible) continue;
      a.push(sampleBilinear(frame, pa.u, pa.v));
      b.push(sampleBilinear(frame, pb.u, pb.v));
    }
    total += 1 - normalizedCrossCorrelation(a, b);
  }
  return total / Math.max(1, frames.length);
}

export function normalizedCrossCorrelation(a: readonly number[], b: readonly number[]): number {
  const n = Math.min(a.length, b.length);
  if (n < 2) return 0;
  let ma = 0, mb = 0;
  for (let i = 0; i < n; i++) { ma += a[i]!; mb += b[i]!; }
  ma /= n; mb /= n;
  let ab = 0, aa = 0, bb = 0;
  for (let i = 0; i < n; i++) {
    const da = a[i]! - ma, db = b[i]! - mb;
    ab += da * db; aa += da * da; bb += db * db;
  }
  return aa > 0 && bb > 0 ? ab / Math.sqrt(aa * bb) : 0;
}

/** Bilinear lookup with (u, v) in [0, 1]², clamped at the borders. */
export function sampleBilinear(image: GrayImage, u: number, v: number): number {
  const x = Math.min(Math.max(u * image.width - 0.5, 0), image.width - 1);
  const y = Math.min(Math.max(v * image.height - 0.5, 0), image.height - 1);
  const x0 = Math.floor(x), y0 = Math.floor(y);
  const x1 = Math.min(x0 + 1, image.width - 1), y1 = Math.min(y0 + 1, image.height - 1);
  const fx = x - x0, fy = y - y0;
  const at = (xx: number, yy: number) => image.data[yy * image.width + xx]!;
  return (at(x0, y0) * (1 - fx) + at(x1, y0) * fx) * (1 - fy) + (at(x0, y1) * (1 - fx) + at(x1, y1) * fx) * fy;
}

/** Converts RGBA pixels (e.g. from a canvas) to luma. */
export function toGray(rgba: Uint8ClampedArray | Uint8Array, width: number, height: number): GrayImage {
  const data = new Float32Array(width * height);
  for (let i = 0; i < data.length; i++) {
    data[i] = 0.299 * rgba[i * 4]! + 0.587 * rgba[i * 4 + 1]! + 0.114 * rgba[i * 4 + 2]!;
  }
  return { width, height, data };
}
