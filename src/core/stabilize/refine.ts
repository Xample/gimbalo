import { DEG, expRotation, type Vec3 } from '../math/mat3';
import { gaussianSmooth } from '../imu/orientationTrack';

/**
 * Image-based refinement on top of the gyroscope.
 *
 * After gyro stabilization a small rotation is left between consecutive frames (sensor noise,
 * timing, parallax). `registerRotation` measures it by aligning the next frame on the current one;
 * `refinementPath` turns those measurements into per-frame corrections that remove the shaky part
 * while keeping slow, intended motion.
 */

export interface RegistrationOptions {
  iterations?: number;
  /** Finite-difference step, radians. */
  step?: number;
}

/**
 * Rotation vector r (radians) such that moving(rotate(r, d)) ≈ reference[k] for every direction d.
 * Robust Gauss-Newton (Huber weights) on three angles, starting from zero: valid for the small
 * residual rotations left after gyro stabilization (a few degrees at most).
 */
export function registerRotation(reference: readonly number[], moving: (direction: Vec3) => number, directions: readonly Vec3[], options: RegistrationOptions = {}): Vec3 {
  const iterations = options.iterations ?? 6;
  const h = options.step ?? 0.05 * DEG;
  let p: Vec3 = [0, 0, 0];
  const residuals = (q: Vec3) => {
    const R = expRotation(q);
    return directions.map((d, k) => {
      const x = R[0] * d[0] + R[1] * d[1] + R[2] * d[2];
      const y = R[3] * d[0] + R[4] * d[1] + R[5] * d[2];
      const z = R[6] * d[0] + R[7] * d[1] + R[8] * d[2];
      return moving([x, y, z]) - reference[k]!;
    });
  };
  for (let iter = 0; iter < iterations; iter++) {
    const r0 = residuals(p);
    const jacobian = [0, 1, 2].map((axis) => {
      const q: [number, number, number] = [p[0], p[1], p[2]];
      q[axis] = q[axis]! + h;
      return residuals(q).map((v, k) => (v - r0[k]!) / h);
    });
    const scale = median(r0.map(Math.abs)) * 1.4826 + 1e-3;
    const A = [0, 0, 0, 0, 0, 0, 0, 0, 0], b = [0, 0, 0];
    r0.forEach((r, k) => {
      const w = Math.abs(r) < 2 * scale ? 1 : (2 * scale) / Math.abs(r);
      for (let i = 0; i < 3; i++) {
        b[i]! -= w * jacobian[i]![k]! * r;
        for (let j = 0; j < 3; j++) A[i * 3 + j]! += w * jacobian[i]![k]! * jacobian[j]![k]!;
      }
    });
    const dp = solve3(A, b);
    if (!dp) break;
    p = [p[0] + dp[0], p[1] + dp[1], p[2] + dp[2]];
    if (Math.hypot(...dp) < 0.003 * DEG) break;
  }
  return p;
}

/**
 * Per-frame correction (rotation vectors, radians) from the residual rotations measured between
 * frames i and i+1. The residuals are integrated into the path the image still follows, the path
 * is smoothed with a Gaussian of `sigma` frames, and each frame is moved onto the smoothed path.
 * Small-angle (additive) approximation: residuals are tenths of a degree.
 */
export function refinementPath(residuals: readonly Vec3[], sigma: number): Vec3[] {
  const path: Vec3[] = [[0, 0, 0]];
  for (const r of residuals) {
    const last = path[path.length - 1]!;
    path.push([last[0] - r[0], last[1] - r[1], last[2] - r[2]]);
  }
  const smooth = [0, 1, 2].map((axis) => gaussianSmooth(path.map((v) => v[axis]!), sigma));
  return path.map((v, i) => [smooth[0]![i]! - v[0], smooth[1]![i]! - v[1], smooth[2]![i]! - v[2]]);
}

/** Directions spread evenly on the sphere (Fibonacci lattice), optionally restricted in height. */
export function sphereDirections(count: number, minZ = -1, maxZ = 1): Vec3[] {
  const out: Vec3[] = [];
  for (let i = 0; i < count; i++) {
    const z = 1 - (2 * (i + 0.5)) / count;
    if (z < minZ || z > maxZ) continue;
    const r = Math.sqrt(1 - z * z), phi = i * Math.PI * (3 - Math.sqrt(5));
    out.push([r * Math.cos(phi), r * Math.sin(phi), z]);
  }
  return out;
}

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[sorted.length >> 1] ?? 0;
}

function solve3(A: number[], b: number[]): Vec3 | undefined {
  const det = (m: number[]) => m[0]! * (m[4]! * m[8]! - m[5]! * m[7]!) - m[1]! * (m[3]! * m[8]! - m[5]! * m[6]!) + m[2]! * (m[3]! * m[7]! - m[4]! * m[6]!);
  const D = det(A);
  if (Math.abs(D) < 1e-18) return undefined;
  const column = (c: number) => A.map((v, i) => (i % 3 === c ? b[Math.floor(i / 3)]! : v));
  return [det(column(0)) / D, det(column(1)) / D, det(column(2)) / D];
}

/** A grayscale equirectangular panorama, as rendered by the GPU (full sphere, forward at the centre). */
export interface Panorama {
  width: number;
  height: number;
  data: Float32Array;
  /** Rows stored bottom-up, as returned by WebGL readPixels. */
  bottomUp: boolean;
}

/** Bilinear lookup of a direction in a panorama (inverse of `equirectangularRay`). */
export function samplePanorama(image: Panorama, d: Vec3): number {
  const longitude = Math.atan2(d[1], d[0]);
  const latitude = Math.asin(Math.max(-1, Math.min(1, d[2] / Math.hypot(d[0], d[1], d[2]))));
  const sx = -longitude / Math.PI; // screen x in [-1, 1]
  const sy = latitude / (Math.PI / 2); // screen y in [-1, 1], up
  const x = ((sx + 1) / 2) * image.width - 0.5;
  const yUp = ((sy + 1) / 2) * image.height - 0.5;
  const y = image.bottomUp ? yUp : image.height - 1 - yUp;
  const x0 = Math.floor(x), y0 = Math.max(0, Math.min(image.height - 1, Math.floor(y)));
  const y1 = Math.min(image.height - 1, y0 + 1);
  const fx = x - x0, fy = Math.max(0, Math.min(1, y - y0));
  const wrap = (xx: number) => ((xx % image.width) + image.width) % image.width; // longitude wraps
  const at = (xx: number, yy: number) => image.data[yy * image.width + wrap(xx)]!;
  return (at(x0, y0) * (1 - fx) + at(x0 + 1, y0) * fx) * (1 - fy) + (at(x0, y1) * (1 - fx) + at(x0 + 1, y1) * fx) * fy;
}

/** RGBA pixels → luma, with a light 3×3 blur that helps the registration converge. */
export function panoramaFromRgba(rgba: Uint8Array | Uint8ClampedArray, width: number, height: number, bottomUp: boolean): Panorama {
  const luma = new Float32Array(width * height);
  for (let i = 0; i < luma.length; i++) luma[i] = 0.299 * rgba[i * 4]! + 0.587 * rgba[i * 4 + 1]! + 0.114 * rgba[i * 4 + 2]!;
  const data = new Float32Array(width * height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let sum = 0, n = 0;
      for (let dy = -1; dy <= 1; dy++) {
        const yy = y + dy;
        if (yy < 0 || yy >= height) continue;
        for (let dx = -1; dx <= 1; dx++) { sum += luma[yy * width + ((x + dx + width) % width)]!; n++; }
      }
      data[y * width + x] = sum / n;
    }
  }
  return { width, height, data, bottomUp };
}

/** Directions used to compare frames: the band where the scene is (not the hands below, not the zenith). */
export const ANALYSIS_DIRECTIONS = sphereDirections(2400, -0.45, 0.85);

/** Residual rotation between two consecutive stabilized panoramas. */
export function panoramaResidual(previous: Panorama, next: Panorama, directions: readonly Vec3[] = ANALYSIS_DIRECTIONS): Vec3 {
  const reference = directions.map((d) => samplePanorama(previous, d));
  return registerRotation(reference, (d) => samplePanorama(next, d), directions, { iterations: 6 });
}

/**
 * Average shake (radians per frame) in the measured residuals: their deviation from their own
 * smoothed version, so that an intended pan (e.g. the view following the heading) does not count.
 */
export function jitterAmount(residuals: readonly Vec3[], sigma: number): number {
  if (residuals.length === 0) return 0;
  const smooth = [0, 1, 2].map((axis) => gaussianSmooth(residuals.map((v) => v[axis]!), sigma));
  return residuals.reduce((sum, v, i) => sum + Math.hypot(v[0] - smooth[0]![i]!, v[1] - smooth[1]![i]!, v[2] - smooth[2]![i]!), 0) / residuals.length;
}
