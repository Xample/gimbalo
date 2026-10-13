import { describe, expect, it } from 'vitest';
import { apply, expRotation, fromYawPitchRoll, IDENTITY, multiply, nearlyEqual, rotationZ, transpose, type Mat3 } from '../math/mat3';
import { gaussianSmooth, OrientationTrack, rotationAngle } from './orientationTrack';

const plain = { transpose: false, axes: IDENTITY };
const settings = (mode: 'off' | 'horizon' | 'full', headingSmoothing = 0) => ({ mode, headingSmoothing, frameOffset: 0, rollingShutter: 0, imageSmoothing: 0 });

describe('OrientationTrack', () => {
  it('applies the axis convention', () => {
    const raw = fromYawPitchRoll(0, 0, 20);
    const track = new OrientationTrack([raw], 30, { transpose: true, axes: IDENTITY });
    expect(nearlyEqual(track.worldFromCamera[0]!, transpose(raw), 1e-9)).toBe(true);
  });

  it('full stabilization cancels the camera rotation', () => {
    const cams: Mat3[] = [fromYawPitchRoll(0, 0, 0), fromYawPitchRoll(30, 15, -20)];
    const track = new OrientationTrack(cams, 30, plain);
    // A fixed direction of the world must always be seen through the same view ray.
    const worldRay = [0.6, 0.8, 0] as const;
    for (let frame = 0; frame < 2; frame++) {
      const cameraRay = apply(transpose(cams[frame]!), worldRay);
      const viewRay = apply(transpose(track.correction(frame, settings('full'))), cameraRay);
      viewRay.forEach((v, i) => expect(v).toBeCloseTo(worldRay[i]!, 9));
    }
  });

  it('horizon mode levels the view but follows the heading', () => {
    const track = new OrientationTrack([fromYawPitchRoll(40, 0, 25)], 30, plain);
    const correction = track.correction(0, settings('horizon'));
    // forward of the stabilized view = camera heading, on the horizon
    const forwardInWorld = apply(track.worldFromCamera[0]!, apply(correction, [1, 0, 0]));
    expect(forwardInWorld[2]).toBeCloseTo(0);
    expect(Math.atan2(forwardInWorld[1], forwardInWorld[0]) * 180 / Math.PI).toBeCloseTo(40);
  });

  it('off mode is the identity', () => {
    const track = new OrientationTrack([fromYawPitchRoll(10, 10, 10)], 30, plain);
    expect(track.correction(0, settings('off'))).toEqual(IDENTITY);
  });

  it('unwraps headings across ±180°', () => {
    const track = new OrientationTrack([170, 179, -179].map((y) => rotationZ((y * Math.PI) / 180)), 30, plain);
    expect(track.headings[2]).toBeCloseTo(181);
  });

  it('clamps frames to the available samples', () => {
    const track = new OrientationTrack([IDENTITY, IDENTITY], 30, plain);
    expect(track.sampleIndex(10)).toBe(1);
    expect(track.sampleIndex(0, -3)).toBe(0);
  });

  it('measures angular speed', () => {
    const track = new OrientationTrack([0, 1, 2].map((d) => rotationZ((d * Math.PI) / 180)), 30, plain);
    expect(track.angularSpeeds()[0]).toBeCloseTo(30); // 1° per frame at 30 fps
    expect(rotationAngle(IDENTITY)).toBe(0);
  });
});

describe('gaussianSmooth', () => {
  it('keeps constants and softens steps', () => {
    gaussianSmooth([5, 5, 5, 5], 2).forEach((v) => expect(v).toBeCloseTo(5, 12));
    const step = gaussianSmooth([0, 0, 0, 10, 10, 10], 1);
    expect(step[2]!).toBeGreaterThan(0);
    expect(step[3]!).toBeLessThan(10);
  });
});

describe('rolling shutter', () => {
  const turning = (degPerFrame: number, n = 10) => Array.from({ length: n }, (_, i) => rotationZ((i * degPerFrame * Math.PI) / 180));
  const on = { mode: 'full' as const, headingSmoothing: 0, frameOffset: 0, rollingShutter: 1, imageSmoothing: 0 };

  it('spin is the rotation per frame, scaled by the readout time, in camera coordinates', () => {
    const track = new OrientationTrack(turning(2), 30, plain);
    const spin = track.spin(4, { ...on, rollingShutter: 0.5 });
    expect(spin[2] * 180 / Math.PI).toBeCloseTo(-1, 6); // the camera turns left: the world turns right in camera coordinates
    expect(track.spin(4, { ...on, rollingShutter: 0 })).toEqual([0, 0, 0]);
    expect(track.spin(4, { ...on, mode: 'off' })).toEqual([0, 0, 0]);
  });

  it('fractional offsets interpolate between samples', () => {
    const track = new OrientationTrack(turning(2), 30, plain);
    const half = track.correction(3, { ...on, frameOffset: 0.5 });
    const expected = transpose(rotationZ((7 * Math.PI) / 180)); // sample 3.5 → 7°
    expect(nearlyEqual(multiply(half, rotationZ(0)), multiply(expected, rotationZ(0)), 1e-9)).toBe(true);
  });

  it('turning a row by the spin matches the orientation at that row time', () => {
    const track = new OrientationTrack(turning(3), 30, plain);
    const ray = [0.6, 0.3, 0.74] as const;
    const s = 0.4; // row offset from the middle, in frame heights
    const exact = apply(track.correction(4 + s, { ...on, rollingShutter: 0 }), apply(transpose(track.correction(4, on)), ray));
    const spin = track.spin(4, on);
    const viaSpin = apply(expRotation([spin[0] * s, spin[1] * s, spin[2] * s]), ray);
    viaSpin.forEach((v, i) => expect(v).toBeCloseTo(exact[i]!, 9));
  });
});
