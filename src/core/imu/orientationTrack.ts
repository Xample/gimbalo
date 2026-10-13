import { clamp, unwrapDegrees } from '../math/angles';
import { chain, DEG, IDENTITY, multiply, orthonormalize, rotationZ, transpose, type Mat3 } from '../math/mat3';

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
  /** Shift between video frames and sensor samples, in frames. */
  frameOffset: number;
}

export const DEFAULT_STABILIZATION: StabilizationSettings = { mode: 'horizon', headingSmoothing: 1, frameOffset: 0 };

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

  /**
   * Rotation taking a ray of the stabilized reference frame to the camera frame.
   * The view is built on top of it: rayInCamera = correction · viewRotation · rayInView.
   */
  correction(frame: number, settings: StabilizationSettings): Mat3 {
    if (settings.mode === 'off' || this.length === 0) return IDENTITY;
    const index = this.sampleIndex(frame, settings.frameOffset);
    const cameraFromWorld = transpose(this.worldFromCamera[index]!);
    const heading = settings.mode === 'full' ? this.headings[0]! : this.smoothedHeadings(settings.headingSmoothing)[index]!;
    return multiply(cameraFromWorld, rotationZ(heading * DEG));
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
