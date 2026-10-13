import { describe, expect, it } from 'vitest';
import { apply, transpose, type Vec3 } from '../math/mat3';
import { DEFAULT_RIG, lensFromCamera, unprojectFromLens, type RigCalibration } from '../sphere/fisheye';
import { autoAlign, normalizedCrossCorrelation, sampleBilinear, toGray, type GrayImage } from './autoAlign';

/** A smooth but textured "world", so that misalignments are visible along the seam. */
const world = ([x, y, z]: Vec3) => 128 + 40 * Math.sin(9 * x + 2 * z) + 35 * Math.cos(11 * y - 3 * x) + 30 * Math.sin(13 * z + 5 * y);

/** Renders what a rig with the given calibration would record. */
function renderDualFisheye(rig: RigCalibration, width = 640, height = 320, gain = [1, 1]): GrayImage {
  const data = new Float32Array(width * height);
  const cameraFromLens = [transpose(lensFromCamera(0, rig.lenses[0])), transpose(lensFromCamera(1, rig.lenses[1]))] as const;
  for (let py = 0; py < height; py++) for (let px = 0; px < width; px++) {
    const lensIndex = px < width / 2 ? 0 : 1;
    const cellU = ((px + 0.5) / width) * 2 - lensIndex, cellV = (py + 0.5) / height;
    const ray = unprojectFromLens(cellU, cellV, rig.lenses[lensIndex]);
    data[py * width + px] = ray ? world(apply(cameraFromLens[lensIndex], ray)) * gain[lensIndex]! : 0;
  }
  return { width, height, data };
}

describe('autoAlign', () => {
  it('recovers the orientation offset of lens B, despite different exposures', () => {
    const truth: RigCalibration = { ...DEFAULT_RIG, lenses: [DEFAULT_RIG.lenses[0], { ...DEFAULT_RIG.lenses[1], yaw: 1.5, pitch: -1, roll: 2 }] };
    const frame = renderDualFisheye(truth, 640, 320, [1, 0.8]);
    const result = autoAlign([frame], DEFAULT_RIG);
    expect(result.after).toBeLessThan(result.before);
    expect(result.rig.lenses[1].yaw).toBeCloseTo(1.5, 0);
    expect(result.rig.lenses[1].pitch).toBeCloseTo(-1, 0);
    expect(result.rig.lenses[1].roll).toBeCloseTo(2, 0);
  });

  it('leaves an aligned rig alone', () => {
    const frame = renderDualFisheye(DEFAULT_RIG);
    const result = autoAlign([frame], DEFAULT_RIG);
    expect(Math.abs(result.rig.lenses[1].yaw)).toBeLessThan(0.3);
    expect(result.after).toBeLessThanOrEqual(result.before);
  });
});

describe('image helpers', () => {
  it('NCC is 1 for affine-related signals and -1 for opposite ones', () => {
    expect(normalizedCrossCorrelation([1, 2, 3], [10, 20, 30])).toBeCloseTo(1);
    expect(normalizedCrossCorrelation([1, 2, 3], [3, 2, 1])).toBeCloseTo(-1);
  });

  it('samples bilinearly and converts to luma', () => {
    const img = { width: 2, height: 1, data: new Float32Array([0, 10]) };
    expect(sampleBilinear(img, 0.5, 0.5)).toBeCloseTo(5);
    expect(toGray(new Uint8Array([255, 255, 255, 255]), 1, 1).data[0]).toBeCloseTo(255);
  });
});
