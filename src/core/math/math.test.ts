import { describe, expect, it } from 'vitest';
import { nearestEquivalent, unwrapDegrees, wrapDegrees } from './angles';
import { apply, fromYawPitchRoll, IDENTITY, multiply, nearlyEqual, orthonormalize, rotationX, toYawPitchRoll, transpose } from './mat3';

describe('angles', () => {
  it('wraps to (-180, 180]', () => {
    expect(wrapDegrees(190)).toBe(-170);
    expect(wrapDegrees(-180)).toBe(180);
    expect(wrapDegrees(720)).toBe(0);
  });

  it('picks the closest equivalent angle', () => {
    expect(nearestEquivalent(-170, 170)).toBe(190);
    expect(nearestEquivalent(10, 350)).toBe(370);
  });

  it('unwraps a sequence crossing ±180°', () => {
    expect(unwrapDegrees([170, 179, -179, -170])).toEqual([170, 179, 181, 190]);
  });
});

describe('mat3', () => {
  it('yaw turns left, pitch looks up, roll banks', () => {
    const [x, y] = apply(fromYawPitchRoll(90, 0, 0), [1, 0, 0]);
    expect(x).toBeCloseTo(0);
    expect(y).toBeCloseTo(1); // +Y is left
    expect(apply(fromYawPitchRoll(0, 90, 0), [1, 0, 0])[2]).toBeCloseTo(1);
    expect(apply(fromYawPitchRoll(0, 0, 90), [0, 0, 1])[1]).toBeCloseTo(-1); // up goes right
  });

  it('round-trips yaw/pitch/roll', () => {
    const angles = { yaw: 35, pitch: -20, roll: 12 };
    const back = toYawPitchRoll(fromYawPitchRoll(angles.yaw, angles.pitch, angles.roll));
    expect(back.yaw).toBeCloseTo(35);
    expect(back.pitch).toBeCloseTo(-20);
    expect(back.roll).toBeCloseTo(12);
  });

  it('a rotation times its transpose is the identity', () => {
    const r = fromYawPitchRoll(10, 20, 30);
    expect(nearlyEqual(multiply(r, transpose(r)), IDENTITY)).toBe(true);
  });

  it('re-orthonormalizes noisy sensor matrices', () => {
    const noisy = rotationX(0.3).map((v, i) => v + (i === 1 ? 0.02 : 0)) as unknown as typeof IDENTITY;
    const fixed = orthonormalize(noisy);
    expect(nearlyEqual(multiply(fixed, transpose(fixed)), IDENTITY, 1e-9)).toBe(true);
  });
});
