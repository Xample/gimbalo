import { clamp, unwrapDegrees } from '../math/angles';
import { chain, DEG, expRotation, IDENTITY, logRotation, multiply, orthonormalize, rotationZ, slerpRotation, transpose, type Mat3, type Vec3 } from '../math/mat3';

/**
 * How the camera's matrices map to our camera frame (+X lens A, +Y left, +Z up).
 * `worldFromCamera = axes · (transpose ? Mᵀ : M) · axesᵀ`.
 */
export interface ImuConvention {
  transpose: boolean;
  axes: Mat3;
}

/**
 * Convention of the Mi Sphere: matrices are camera-from-world with X and Y swapped and negated.
 * Found by scripts/score-imu.ts (best overlap of stabilized frames among all 96 signed axis
 * permutations × transpose) and confirmed visually with scripts/calibrate-imu.ts.
 */
export const MI_SPHERE_CONVENTION: ImuConvention = { transpose: true, axes: [0, -1, 0, -1, 0, 0, 0, 0, 1] };

export type StabilizationMode = 'off' | 'horizon' | 'full';

export interface StabilizationSettings {
  mode: StabilizationMode;
  /** In `horizon` mode, how slowly the view follows the camera heading (Gaussian σ, seconds). */
  headingSmoothing: number;
  /** Shift between video frames and sensor samples, in frames (fractional values interpolate). */
  frameOffset: number;
  /**
   * Sensor readout time, in frames: rows lower in the image were captured later. Compensated
   * by turning each row by the rotation that happened in the meantime (0 = off).
   */
  rollingShutter: number;
  /** Image-based refinement: Gaussian σ (seconds) of the path the image is pulled onto; 0 = off. */
  imageSmoothing: number;
}

/** Defaults measured with scripts/residual-jitter.ts on Mi Sphere footage. */
export const DEFAULT_STABILIZATION: StabilizationSettings = { mode: 'horizon', headingSmoothing: 1, frameOffset: -0.1, rollingShutter: 1, imageSmoothing: 0.4 };

/** Sensor orientation for every frame, with the derived quantities the player needs. */
export class OrientationTrack {
  readonly worldFromCamera: readonly Mat3[];
  /** Unwrapped heading (degrees) of lens A's axis projected on the horizontal plane. */
  readonly headings: readonly number[];
  private smoothedCache = new Map<number, number[]>();

  constructor(rawMatrices: readonly Mat3[], readonly fps: number, convention: ImuConvention = MI_SPHERE_CONVENTION) {
    const axesT = transpose(convention.axes);
    this.worldFromCamera = rawMatrices.map((m) => orthonormalize(chain(convention.axes, convention.transpose ? transpose(m) : m, axesT)));
    this.headings = unwrapDegrees(computeHeadings(this.worldFromCamera));
  }

  get length(): number {
    return this.worldFromCamera.length;
  }

  sampleIndex(frame: number, frameOffset = 0): number {
    return clamp(Math.round(frame + frameOffset), 0, Math.max(0, this.length - 1));
  }

  /** Orientation at a fractional sample position, interpolated at constant angular speed. */
  orientationAt(position: number): Mat3 {
    const p = clamp(position, 0, Math.max(0, this.length - 1));
    const i = Math.floor(p), f = p - i;
    const a = this.worldFromCamera[i]!;
    const b = this.worldFromCamera[Math.min(i + 1, this.length - 1)]!;
    return f < 1e-6 ? a : slerpRotation(a, b, f);
  }

  private headingAt(headings: readonly number[], position: number): number {
    const p = clamp(position, 0, Math.max(0, this.length - 1));
    const i = Math.floor(p), f = p - i;
    return headings[i]! + (headings[Math.min(i + 1, this.length - 1)]! - headings[i]!) * f;
  }

  /**
   * Rotation taking a ray of the stabilized reference frame to the camera frame.
   * The view is built on top of it: rayInCamera = correction · viewRotation · rayInView.
   * `refinement` (per video frame, from the image analysis) nudges the world frame onto a
   * smoothed path; see core/stabilize/refine.ts.
   */
  correction(frame: number, settings: StabilizationSettings, refinement?: readonly Vec3[]): Mat3 {
    if (settings.mode === 'off' || this.length === 0) return IDENTITY;
    const position = frame + settings.frameOffset;
    const cameraFromWorld = transpose(this.orientationAt(position));
    const heading = settings.mode === 'full' ? this.headings[0]! : this.headingAt(this.smoothedHeadings(settings.headingSmoothing), position);
    const nudge = refinement && refinement.length > 0 ? interpolateVector(refinement, frame) : undefined;
    // the nudge lives in the stabilized reference frame (where it was measured), hence last
    return nudge ? chain(cameraFromWorld, rotationZ(heading * DEG), expRotation(nudge)) : multiply(cameraFromWorld, rotationZ(heading * DEG));
  }

  /**
   * Rotation vector (camera frame) the camera turns by while the sensor is read out: a row at
   * height v (0 top, 1 bottom) is seen through expRotation(spin · (v − 0.5)) relative to the
   * middle row.
   */
  spin(frame: number, settings: StabilizationSettings): Vec3 {
    if (settings.mode === 'off' || settings.rollingShutter === 0 || this.length < 2) return [0, 0, 0];
    const position = frame + settings.frameOffset;
    const before = this.orientationAt(position - 0.5), after = this.orientationAt(position + 0.5);
    // camera(t) → camera(t + 1 frame): cameraFromWorld(after) · worldFromCamera(before)
    const perFrame = logRotation(multiply(transpose(after), before));
    return [perFrame[0] * settings.rollingShutter, perFrame[1] * settings.rollingShutter, perFrame[2] * settings.rollingShutter];
  }

  smoothedHeadings(sigmaSeconds: number): readonly number[] {
    const sigma = Math.max(0, sigmaSeconds * this.fps);
    const key = Math.round(sigma * 100);
    let cached = this.smoothedCache.get(key);
    if (!cached) {
      cached = gaussianSmooth(this.headings, sigma);
      this.smoothedCache.set(key, cached);
    }
    return cached;
  }

  /** Rotation speed in degrees per second for each frame (0 for the last one). */
  angularSpeeds(): number[] {
    return this.worldFromCamera.map((m, i) => {
      const next = this.worldFromCamera[i + 1];
      return next ? (rotationAngle(multiply(transpose(m), next)) / DEG) * this.fps : 0;
    });
  }
}

function computeHeadings(matrices: readonly Mat3[]): number[] {
  let previous = 0;
  return matrices.map((m) => {
    // Lens A axis in world coordinates is the first column.
    const x = m[0], y = m[3];
    if (Math.hypot(x, y) > 0.15) previous = Math.atan2(y, x) / DEG;
    return previous;
  });
}

function interpolateVector(values: readonly Vec3[], position: number): Vec3 {
  const p = clamp(position, 0, values.length - 1);
  const i = Math.floor(p), f = p - i;
  const a = values[i]!, b = values[Math.min(i + 1, values.length - 1)]!;
  return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f];
}

/** Angle (radians) of a rotation matrix. */
export function rotationAngle(m: Mat3): number {
  return Math.acos(clamp((m[0] + m[4] + m[8] - 1) / 2, -1, 1));
}

/** Gaussian blur of a signal, renormalized at the edges. */
export function gaussianSmooth(values: readonly number[], sigma: number): number[] {
  if (sigma < 0.5) return [...values];
  const radius = Math.ceil(sigma * 3);
  const kernel = Array.from({ length: 2 * radius + 1 }, (_, i) => Math.exp(-((i - radius) ** 2) / (2 * sigma * sigma)));
  return values.map((_, center) => {
    let sum = 0, weight = 0;
    for (let k = -radius; k <= radius; k++) {
      const value = values[center + k];
      if (value === undefined) continue;
      const w = kernel[k + radius]!;
      sum += value * w;
      weight += w;
    }
    return sum / weight;
  });
}
