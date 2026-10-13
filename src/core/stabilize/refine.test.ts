import { describe, expect, it } from 'vitest';
import { apply, DEG, expRotation, type Vec3 } from '../math/mat3';
import { equirectangularRay } from '../sphere/projection';
import { jitterAmount, panoramaFromRgba, panoramaResidual, refinementPath, registerRotation, samplePanorama, sphereDirections } from './refine';

/** A smooth textured world sampled by direction. */
const world = ([x, y, z]: Vec3) => 100 + 30 * Math.sin(7 * x + 2 * z) + 25 * Math.cos(9 * y - 3 * x) + 20 * Math.sin(11 * z + 4 * y);

describe('registerRotation', () => {
  it('recovers a small rotation between two views of the same world', () => {
    const truth: Vec3 = [0.3 * DEG, -0.5 * DEG, 0.8 * DEG];
    const R = expRotation(truth);
    const dirs = sphereDirections(1500);
    const reference = dirs.map(world);
    // the moving frame sees the world rotated: moving(R d) = world(d)
    const Rt = [R[0], R[3], R[6], R[1], R[4], R[7], R[2], R[5], R[8]] as const;
    const moving = (d: Vec3) => world(apply(Rt, d));
    const found = registerRotation(reference, moving, dirs);
    found.forEach((v, i) => expect(v / DEG).toBeCloseTo(truth[i]! / DEG, 2));
  });

  it('ignores outliers (a hand moving in front of the lens)', () => {
    const truth: Vec3 = [0, 0, 0.4 * DEG];
    const R = expRotation(truth);
    const Rt = [R[0], R[3], R[6], R[1], R[4], R[7], R[2], R[5], R[8]] as const;
    const dirs = sphereDirections(1500);
    const reference = dirs.map(world);
    const moving = (d: Vec3) => (d[2] < -0.6 ? 255 : world(apply(Rt, d)));
    expect(registerRotation(reference, moving, dirs)[2] / DEG).toBeCloseTo(0.4, 1);
  });
});

describe('refinementPath', () => {
  it('cancels high-frequency jitter but keeps a slow pan', () => {
    const n = 300;
    // the image keeps turning slowly (intended) plus ±0.3° jitter (to remove)
    const residuals: Vec3[] = Array.from({ length: n - 1 }, (_, i) => [0, 0, 0.02 * DEG + 0.3 * DEG * (i % 2 ? 1 : -1)]);
    const corrections = refinementPath(residuals, 6);
    // apply: corrected path = path + correction → only the slow part remains
    let path = 0;
    const corrected: number[] = [];
    for (let i = 0; i < n; i++) {
      corrected.push(path + corrections[i]![2]);
      if (i < n - 1) path -= residuals[i]![2];
    }
    const steps = corrected.slice(20, -20).map((v, i, a) => (i ? Math.abs(v - a[i - 1]!) : 0)).slice(1);
    expect(Math.max(...steps) / DEG).toBeLessThan(0.05);
    expect(Math.abs(corrected[150]! - corrected[100]!) / DEG).toBeGreaterThan(0.5); // the pan survives
  });

  it('is zero without residuals', () => {
    expect(refinementPath([[0, 0, 0], [0, 0, 0]], 5)).toEqual([[0, 0, 0], [0, 0, 0], [0, 0, 0]]);
  });
});

describe('panoramas', () => {
  const render = (rotation: Vec3, bottomUp: boolean, width = 360, height = 180) => {
    const R = expRotation(rotation);
    const Rt = [R[0], R[3], R[6], R[1], R[4], R[7], R[2], R[5], R[8]] as const;
    const data = new Float32Array(width * height);
    for (let row = 0; row < height; row++) for (let x = 0; x < width; x++) {
      const yUp = bottomUp ? row : height - 1 - row;
      const ray = equirectangularRay(((x + 0.5) / width) * 2 - 1, ((yUp + 0.5) / height) * 2 - 1);
      data[row * width + x] = world(apply(Rt, ray));
    }
    return { width, height, data, bottomUp };
  };

  it('samplePanorama inverts the equirectangular projection, both row orders', () => {
    for (const bottomUp of [true, false]) {
      const pano = render([0, 0, 0], bottomUp);
      for (const d of [[1, 0, 0], [0.2, -0.9, 0.3], [-0.7, 0.1, -0.6]] as Vec3[]) {
        const n = Math.hypot(...d);
        expect(samplePanorama(pano, d)).toBeCloseTo(world([d[0] / n, d[1] / n, d[2] / n]), 0);
      }
    }
  });

  it('measures the rotation between two panoramas', () => {
    const truth: Vec3 = [0.2 * DEG, 0.4 * DEG, -0.6 * DEG];
    const found = panoramaResidual(render([0, 0, 0], true), render(truth, true));
    found.forEach((v, i) => expect(v / DEG).toBeCloseTo(truth[i]! / DEG, 1));
  });

  it('converts RGBA to luma', () => {
    const pano = panoramaFromRgba(new Uint8Array([255, 255, 255, 255, 255, 255, 255, 255]), 2, 1, true);
    expect(pano.data[0]).toBeCloseTo(255);
  });
});

describe('jitterAmount', () => {
  it('ignores a steady pan and measures the shake around it', () => {
    const pan: Vec3[] = Array.from({ length: 200 }, () => [0, 0, 1 * DEG]);
    expect(jitterAmount(pan, 10) / DEG).toBeCloseTo(0, 6);
    const shaky: Vec3[] = pan.map((v, i) => [0, 0, v[2] + (i % 2 ? 0.2 : -0.2) * DEG]);
    expect(jitterAmount(shaky, 10) / DEG).toBeCloseTo(0.2, 1);
  });
});
