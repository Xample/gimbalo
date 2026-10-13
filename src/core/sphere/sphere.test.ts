import { describe, expect, it } from 'vitest';
import { apply, DEG, fromYawPitchRoll, normalize, transpose, type Vec3 } from '../math/mat3';
import { equirectangularRay, maxFov, perspectivePoint, perspectiveRay, planeRadius, rayAngle } from './projection';
import { DEFAULT_LENS, DEFAULT_RIG, lensFromCamera, lensWeight, projectToLens, sampleRig, unprojectFromLens } from './fisheye';

describe('projection', () => {
  it('rayAngle inverts planeRadius for every distortion', () => {
    for (const d of [0, 0.3, 1]) for (const theta of [0.1, 0.7, 1.4]) {
      expect(rayAngle(planeRadius(theta, d), d)).toBeCloseTo(theta, 9);
    }
  });

  it('rectilinear cannot exceed 180°, stereographic can reach almost 360°', () => {
    expect(maxFov(0)).toBeCloseTo(178);
    expect(maxFov(1)).toBeCloseTo(358);
  });

  it('screen edges match the field of view', () => {
    const p = { fov: 90, distortion: 0, aspect: 16 / 9 };
    const ray = perspectiveRay(1, 0, p);
    expect(Math.atan2(-ray[1], ray[0]) / DEG).toBeCloseTo(45); // right edge, 45° to the right
    expect(perspectiveRay(0, 0, p)).toEqual([1, 0, 0]);
  });

  it('perspectivePoint inverts perspectiveRay', () => {
    const p = { fov: 140, distortion: 0.6, aspect: 1.5 };
    for (const [x, y] of [[0.3, -0.4], [-0.9, 0.5], [0, 0.66]] as const) {
      const back = perspectivePoint(perspectiveRay(x, y, p), p)!;
      expect(back.x).toBeCloseTo(x, 9);
      expect(back.y).toBeCloseTo(y, 9);
    }
  });

  it('equirectangular covers the sphere with forward at the centre', () => {
    expect(equirectangularRay(0, 0)[0]).toBeCloseTo(1);
    expect(equirectangularRay(0, 1)[2]).toBeCloseTo(1); // top = zenith
    expect(equirectangularRay(0.5, 0)[1]).toBeCloseTo(-1); // right of centre = right (−Y)
  });
});

describe('fisheye', () => {
  it('lens A centre sees +X, lens B centre sees −X', () => {
    const a = projectToLens([1, 0, 0], 0, DEFAULT_LENS);
    expect([a.u, a.v]).toEqual([0.25, 0.5]);
    const toB = lensFromCamera(1, DEFAULT_LENS);
    const b = projectToLens(apply(toB, [-1, 0, 0]), 1, DEFAULT_LENS);
    expect(b.u).toBeCloseTo(0.75);
    expect(b.v).toBeCloseTo(0.5);
  });

  it('up is at the top of both lenses', () => {
    const up = normalize([1, 0, 1]);
    expect(projectToLens(up, 0, DEFAULT_LENS).v).toBeLessThan(0.5);
  });

  it('a 190° lens sees 5° past its side', () => {
    const side: Vec3 = [Math.cos(94 * DEG), Math.sin(94 * DEG), 0];
    expect(projectToLens(side, 0, DEFAULT_LENS).visible).toBe(true);
    expect(projectToLens([-1, 0.01, 0], 0, DEFAULT_LENS).visible).toBe(false);
  });

  it('unprojectFromLens inverts projectToLens', () => {
    const lens = { ...DEFAULT_LENS, centerX: 0.48, radius: 0.49, fov: 194 };
    const ray = normalize([0.3, -0.5, 0.6]);
    const p = projectToLens(ray, 0, lens);
    const back = unprojectFromLens(p.u * 2, p.v, lens)!;
    back.forEach((v, i) => expect(v).toBeCloseTo(ray[i]!, 9));
  });

  it('cross-fades around the seam', () => {
    expect(lensWeight(80, 3)).toBe(1);
    expect(lensWeight(90, 3)).toBeCloseTo(0.5);
    expect(lensWeight(100, 3)).toBe(0);
    const seam = sampleRig([0, 1, 0], DEFAULT_RIG);
    expect(seam.weightA).toBeCloseTo(0.5);
    expect(sampleRig([1, 0, 0], DEFAULT_RIG).weightA).toBe(1);
  });

  it('lens adjustments rotate what the lens sees', () => {
    const turned = { ...DEFAULT_LENS, yaw: 10 };
    const toLens = lensFromCamera(0, turned);
    const axis = apply(transpose(toLens), [1, 0, 0]);
    const expected = apply(fromYawPitchRoll(10, 0, 0), [1, 0, 0]);
    axis.forEach((v, i) => expect(v).toBeCloseTo(expected[i]!, 9));
  });
});
