import { clamp } from '../math/angles';
import { apply, DEG, expRotation, fromYawPitchRoll, multiply, rotationZ, transpose, type Mat3, type Vec3 } from '../math/mat3';

/**
 * Dual-fisheye model of the Mi Sphere: two back-to-back lenses, each drawn in one square half
 * of the frame (lens A on the left looks along +X, lens B on the right looks along −X).
 * Lenses follow the equidistant model r = θ / (fov / 2) · radius.
 *
 * Lens geometry is expressed in "cell" units: the square half of the frame is [0, 1]²,
 * origin top-left, so the default centre is (0.5, 0.5) and the default radius 0.5.
 */
export interface LensCalibration {
  centerX: number;
  centerY: number;
  radius: number;
  /** Full field of view of the lens, in degrees. */
  fov: number;
  /** Fine orientation correction of the lens, in degrees. */
  yaw: number;
  pitch: number;
  roll: number;
}

export interface RigCalibration {
  lenses: readonly [LensCalibration, LensCalibration];
  /** Half-width, in degrees, of the band around the seam where both lenses are cross-faded. */
  blend: number;
}

/** fov 196°: what auto-alignment converges to on Mi Sphere footage with the image circle filling its cell. */
export const DEFAULT_LENS: LensCalibration = { centerX: 0.5, centerY: 0.5, radius: 0.5, fov: 196, yaw: 0, pitch: 0, roll: 0 };

export const DEFAULT_RIG: RigCalibration = { lenses: [DEFAULT_LENS, DEFAULT_LENS], blend: 3 };

const LENS_MOUNTS: readonly [Mat3, Mat3] = [rotationZ(0), rotationZ(Math.PI)];

/** Matrix taking a ray from the camera frame into the frame of `lens` (its axis becomes +X). */
export function lensFromCamera(lensIndex: 0 | 1, lens: LensCalibration): Mat3 {
  const cameraFromLens = multiply(LENS_MOUNTS[lensIndex], fromYawPitchRoll(lens.yaw, lens.pitch, lens.roll));
  return transpose(cameraFromLens);
}

export interface LensSample {
  /** Texture coordinates in the full frame, (0, 0) = top-left. */
  u: number;
  v: number;
  /** Angle between the ray and the lens axis, in degrees. */
  theta: number;
  /** Whether the lens actually captured this direction. */
  visible: boolean;
}

/** Where a ray (already in the lens frame) lands in the frame. */
export function projectToLens(rayInLens: Vec3, lensIndex: 0 | 1, lens: LensCalibration): LensSample {
  const [x, y, z] = rayInLens;
  const theta = Math.acos(clamp(x / Math.hypot(x, y, z), -1, 1));
  const lateral = Math.hypot(y, z);
  const r = (theta / ((lens.fov / 2) * DEG)) * lens.radius;
  const cellU = lens.centerX + (lateral > 1e-12 ? (-y / lateral) * r : 0);
  const cellV = lens.centerY - (lateral > 1e-12 ? (z / lateral) * r : 0);
  const visible = theta <= (lens.fov / 2) * DEG && cellU >= 0 && cellU <= 1 && cellV >= 0 && cellV <= 1;
  return { u: (lensIndex + cellU) / 2, v: cellV, theta: theta / DEG, visible };
}

/** Weight of a lens for a ray at `theta` degrees from its axis: 1 inside, 0 behind the seam. */
export function lensWeight(theta: number, blend: number): number {
  if (blend <= 0) return theta <= 90 ? 1 : 0;
  const t = clamp((theta - (90 - blend)) / (2 * blend), 0, 1);
  return 1 - t * t * (3 - 2 * t);
}

export interface RigSample {
  a: LensSample;
  b: LensSample;
  /** Share of lens A in the final colour (lens B gets 1 − weightA). */
  weightA: number;
}

/**
 * Full stitching model for one ray in the camera frame (mirrors the fragment shader).
 * `spin` compensates the rolling shutter: the ray is first located in the lens, then turned by
 * the camera rotation between the middle row and the row it landed on, and located again.
 */
export function sampleRig(rayInCamera: Vec3, rig: RigCalibration, lensMatrices = rigMatrices(rig), spin?: Vec3): RigSample {
  const locate = (index: 0 | 1) => {
    const first = projectToLens(apply(lensMatrices[index], rayInCamera), index, rig.lenses[index]);
    if (!spin || (spin[0] === 0 && spin[1] === 0 && spin[2] === 0)) return first;
    const s = first.v - 0.5;
    const turned = apply(expRotation([spin[0] * s, spin[1] * s, spin[2] * s]), rayInCamera);
    return projectToLens(apply(lensMatrices[index], turned), index, rig.lenses[index]);
  };
  const a = locate(0);
  const b = locate(1);
  const wa = a.visible ? lensWeight(a.theta, rig.blend) : 0;
  const wb = b.visible ? lensWeight(b.theta, rig.blend) : 0;
  const weightA = wa + wb > 0 ? wa / (wa + wb) : a.theta <= b.theta ? 1 : 0;
  return { a, b, weightA };
}

export function rigMatrices(rig: RigCalibration): readonly [Mat3, Mat3] {
  return [lensFromCamera(0, rig.lenses[0]), lensFromCamera(1, rig.lenses[1])];
}

/** Inverse of {@link projectToLens}: the ray (lens frame) seen at cell coordinates (cellU, cellV). */
export function unprojectFromLens(cellU: number, cellV: number, lens: LensCalibration): Vec3 | undefined {
  const dx = (cellU - lens.centerX) / lens.radius;
  const dy = (lens.centerY - cellV) / lens.radius;
  const rho = Math.hypot(dx, dy);
  const theta = rho * (lens.fov / 2) * DEG;
  if (theta > (lens.fov / 2) * DEG) return undefined;
  if (rho < 1e-12) return [1, 0, 0];
  const s = Math.sin(theta) / rho;
  return [Math.cos(theta), -dx * s, dy * s];
}
