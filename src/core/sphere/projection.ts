import { clamp } from '../math/angles';
import { DEG, type Vec3 } from '../math/mat3';

/**
 * Output projections. A screen point is (x, y) in [-1, 1]², x to the right and y upwards.
 * View rays are expressed in the view frame: +X forward, +Y left, +Z up.
 *
 * `perspective` is the "general perspective" family: the sphere is projected from a point
 * located `distortion` radii behind its centre. distortion = 0 is a classic rectilinear lens,
 * distortion = 1 is the stereographic projection ("little planet" when looking down).
 * Animating it gives a smooth zoom-out from a normal view to a little planet.
 */
export type ProjectionKind = 'perspective' | 'equirectangular';

export interface PerspectiveParams {
  /** Horizontal field of view in degrees. */
  fov: number;
  /** 0 = rectilinear, 1 = stereographic. */
  distortion: number;
  /** width / height of the output. */
  aspect: number;
}

/** Largest usable horizontal FOV for a given distortion (the projection diverges beyond). */
export function maxFov(distortion: number): number {
  return (2 * Math.acos(-clamp(distortion, 0, 1))) / DEG - 2;
}

export function clampFov(fov: number, distortion: number): number {
  return clamp(fov, 5, maxFov(distortion));
}

/** Radius on the projection plane of a ray making angle `theta` with the view axis. */
export function planeRadius(theta: number, distortion: number): number {
  return ((distortion + 1) * Math.sin(theta)) / (distortion + Math.cos(theta));
}

/** Inverse of {@link planeRadius}. */
export function rayAngle(radius: number, distortion: number): number {
  const k = distortion + 1;
  return Math.atan2(radius, k) + Math.asin((radius * distortion) / Math.hypot(k, radius));
}

export function perspectiveRay(x: number, y: number, p: PerspectiveParams): Vec3 {
  const halfWidth = planeRadius((clampFov(p.fov, p.distortion) / 2) * DEG, p.distortion);
  const px = x * halfWidth;
  const py = (y * halfWidth) / p.aspect;
  const r = Math.hypot(px, py);
  if (r < 1e-12) return [1, 0, 0];
  const theta = rayAngle(r, p.distortion);
  const s = Math.sin(theta) / r;
  return [Math.cos(theta), -px * s, py * s];
}

/** Projects a view ray back to the screen, or undefined when it is outside the projectable range. */
export function perspectivePoint(ray: Vec3, p: PerspectiveParams): { x: number; y: number } | undefined {
  const theta = Math.acos(clamp(ray[0] / Math.hypot(...ray), -1, 1));
  if (theta >= Math.acos(-p.distortion) - 1e-6) return undefined;
  const halfWidth = planeRadius((clampFov(p.fov, p.distortion) / 2) * DEG, p.distortion);
  const lateral = Math.hypot(ray[1], ray[2]);
  if (lateral < 1e-12) return { x: 0, y: 0 };
  const r = planeRadius(theta, p.distortion);
  return { x: (-ray[1] / lateral) * r / halfWidth, y: ((ray[2] / lateral) * r * p.aspect) / halfWidth };
}

/** Equirectangular output: x spans 360° of longitude (centre = forward), y spans 180° of latitude. */
export function equirectangularRay(x: number, y: number): Vec3 {
  const longitude = -x * Math.PI;
  const latitude = (y * Math.PI) / 2;
  return [Math.cos(latitude) * Math.cos(longitude), Math.cos(latitude) * Math.sin(longitude), Math.sin(latitude)];
}
