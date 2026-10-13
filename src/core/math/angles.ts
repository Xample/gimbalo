/** Wraps an angle in degrees to (-180, 180]. */
export function wrapDegrees(angle: number): number {
  const wrapped = ((angle + 180) % 360 + 360) % 360 - 180;
  return wrapped === -180 ? 180 : wrapped;
}

/** Returns `target` shifted by multiples of 360° so it is the closest to `reference`. */
export function nearestEquivalent(target: number, reference: number): number {
  return reference + wrapDegrees(target - reference);
}

/** Makes a sequence of angles continuous (no ±360° jumps), keeping the first value. */
export function unwrapDegrees(angles: readonly number[]): number[] {
  const out: number[] = [];
  for (const angle of angles) {
    const previous = out[out.length - 1];
    out.push(previous === undefined ? angle : nearestEquivalent(angle, previous));
  }
  return out;
}

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}
