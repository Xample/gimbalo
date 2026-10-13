/**
 * Small 3D toolkit. Matrices are row-major 3×3 tuples; vectors are [x, y, z].
 *
 * Camera frame used across the app (right-handed):
 *   +X = optical axis of lens A (the left half of the frame), +Y = left, +Z = up.
 */
export type Vec3 = readonly [number, number, number];
export type Mat3 = readonly [number, number, number, number, number, number, number, number, number];

export const IDENTITY: Mat3 = [1, 0, 0, 0, 1, 0, 0, 0, 1];

export const DEG = Math.PI / 180;

export function multiply(a: Mat3, b: Mat3): Mat3 {
  const out = new Array<number>(9);
  for (let r = 0; r < 3; r++) {
    for (let c = 0; c < 3; c++) {
      out[r * 3 + c] = a[r * 3]! * b[c]! + a[r * 3 + 1]! * b[3 + c]! + a[r * 3 + 2]! * b[6 + c]!;
    }
  }
  return out as unknown as Mat3;
}

/** Multiplies left to right: `chain(a, b, c)` = a·b·c. */
export function chain(...matrices: Mat3[]): Mat3 {
  return matrices.reduce(multiply, IDENTITY);
}

export function transpose(m: Mat3): Mat3 {
  return [m[0], m[3], m[6], m[1], m[4], m[7], m[2], m[5], m[8]];
}

export function apply(m: Mat3, v: Vec3): Vec3 {
  return [
    m[0] * v[0] + m[1] * v[1] + m[2] * v[2],
    m[3] * v[0] + m[4] * v[1] + m[5] * v[2],
    m[6] * v[0] + m[7] * v[1] + m[8] * v[2],
  ];
}

export function rotationX(angle: number): Mat3 {
  const c = Math.cos(angle), s = Math.sin(angle);
  return [1, 0, 0, 0, c, -s, 0, s, c];
}

export function rotationY(angle: number): Mat3 {
  const c = Math.cos(angle), s = Math.sin(angle);
  return [c, 0, s, 0, 1, 0, -s, 0, c];
}

export function rotationZ(angle: number): Mat3 {
  const c = Math.cos(angle), s = Math.sin(angle);
  return [c, -s, 0, s, c, 0, 0, 0, 1];
}

/**
 * Orientation of a view, in degrees: yaw turns left (around +Z), pitch looks up, roll banks
 * the camera clockwise around its line of sight. Applied as yaw, then pitch, then roll (intrinsic).
 */
export function fromYawPitchRoll(yawDeg: number, pitchDeg: number, rollDeg: number): Mat3 {
  return chain(rotationZ(yawDeg * DEG), rotationY(-pitchDeg * DEG), rotationX(rollDeg * DEG));
}

/** Inverse of {@link fromYawPitchRoll}, in degrees. */
export function toYawPitchRoll(m: Mat3): { yaw: number; pitch: number; roll: number } {
  const yaw = Math.atan2(m[3], m[0]);
  const pitch = Math.asin(Math.max(-1, Math.min(1, m[6])));
  const roll = Math.atan2(m[7], m[8]);
  return { yaw: yaw / DEG, pitch: pitch / DEG, roll: roll / DEG };
}

export function normalize(v: Vec3): Vec3 {
  const n = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / n, v[1] / n, v[2] / n];
}

export function dot(a: Vec3, b: Vec3): number {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

/** Re-orthonormalizes a nearly-rotation matrix (sensor data drifts slightly from SO(3)). */
export function orthonormalize(m: Mat3): Mat3 {
  const x = normalize([m[0], m[3], m[6]]);
  const yRaw: Vec3 = [m[1], m[4], m[7]];
  const d = dot(x, yRaw);
  const y = normalize([yRaw[0] - d * x[0], yRaw[1] - d * x[1], yRaw[2] - d * x[2]]);
  const z: Vec3 = [x[1] * y[2] - x[2] * y[1], x[2] * y[0] - x[0] * y[2], x[0] * y[1] - x[1] * y[0]];
  return [x[0], y[0], z[0], x[1], y[1], z[1], x[2], y[2], z[2]];
}

export function nearlyEqual(a: Mat3, b: Mat3, epsilon = 1e-6): boolean {
  return a.every((value, i) => Math.abs(value - b[i]!) <= epsilon);
}

/** Rotation vector (axis × angle, radians) of a rotation matrix. */
export function logRotation(m: Mat3): Vec3 {
  const cos = Math.max(-1, Math.min(1, (m[0] + m[4] + m[8] - 1) / 2));
  const angle = Math.acos(cos);
  const v: Vec3 = [m[7] - m[5], m[2] - m[6], m[3] - m[1]];
  if (angle < 1e-9) return [v[0] / 2, v[1] / 2, v[2] / 2];
  if (Math.PI - angle < 1e-6) {
    // 180°: axis from the diagonal
    const x = Math.sqrt(Math.max(0, (m[0] + 1) / 2)), y = Math.sqrt(Math.max(0, (m[4] + 1) / 2)), z = Math.sqrt(Math.max(0, (m[8] + 1) / 2));
    const axis = normalize([x, m[1] >= 0 ? y : -y, m[2] >= 0 ? z : -z]);
    return [axis[0] * angle, axis[1] * angle, axis[2] * angle];
  }
  const k = angle / (2 * Math.sin(angle));
  return [v[0] * k, v[1] * k, v[2] * k];
}

/** Rotation matrix of a rotation vector (Rodrigues). */
export function expRotation(r: Vec3): Mat3 {
  const angle = Math.hypot(r[0], r[1], r[2]);
  if (angle < 1e-12) return [1, -r[2], r[1], r[2], 1, -r[0], -r[1], r[0], 1];
  const [x, y, z] = [r[0] / angle, r[1] / angle, r[2] / angle];
  const c = Math.cos(angle), s = Math.sin(angle), t = 1 - c;
  return [
    t * x * x + c, t * x * y - s * z, t * x * z + s * y,
    t * x * y + s * z, t * y * y + c, t * y * z - s * x,
    t * x * z - s * y, t * y * z + s * x, t * z * z + c,
  ];
}

/** Constant-speed interpolation between two rotations (t = 0 → a, t = 1 → b). */
export function slerpRotation(a: Mat3, b: Mat3, t: number): Mat3 {
  const delta = logRotation(multiply(transpose(a), b));
  return multiply(a, expRotation([delta[0] * t, delta[1] * t, delta[2] * t]));
}
