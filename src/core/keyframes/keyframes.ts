import { clamp, lerp, nearestEquivalent, wrapDegrees } from '../math/angles';
import { clampFov } from '../sphere/projection';

/** What the virtual camera looks at. Angles in degrees, `distortion` in [0, 1]. */
export interface ViewState {
  yaw: number;
  pitch: number;
  roll: number;
  /** Horizontal field of view. */
  fov: number;
  /** 0 = rectilinear lens, 1 = stereographic ("little planet" when looking down). */
  distortion: number;
}

/** How the camera travels from a keyframe to the next one. */
export type Easing = 'smooth' | 'linear' | 'ease' | 'hold';

export interface Keyframe {
  id: string;
  /** Seconds from the start of the video. */
  time: number;
  view: ViewState;
  /** Applies to the segment that starts at this keyframe. */
  easing: Easing;
}

export const DEFAULT_VIEW: ViewState = { yaw: 0, pitch: 0, roll: 0, fov: 100, distortion: 0.25 };
export const LITTLE_PLANET_VIEW: ViewState = { yaw: 0, pitch: -90, roll: 0, fov: 280, distortion: 1 };

export function normalizeView(view: ViewState): ViewState {
  const distortion = clamp(view.distortion, 0, 1);
  return {
    yaw: wrapDegrees(view.yaw),
    pitch: clamp(view.pitch, -90, 90),
    roll: wrapDegrees(view.roll),
    fov: clampFov(view.fov, distortion),
    distortion,
  };
}

const byTime = (a: Keyframe, b: Keyframe) => a.time - b.time;

/**
 * Adds a keyframe at `time`, or updates the one already there (within `tolerance` seconds,
 * typically half a frame). Returns a new sorted list.
 */
export function upsertKeyframe(keyframes: readonly Keyframe[], time: number, view: ViewState, id: string, tolerance = 1 / 60): Keyframe[] {
  const existing = keyframes.find((k) => Math.abs(k.time - time) <= tolerance);
  if (existing) return keyframes.map((k) => (k === existing ? { ...k, view: normalizeView(view) } : k));
  const easing = keyframesBefore(keyframes, time).at(-1)?.easing ?? 'smooth';
  return [...keyframes, { id, time: Math.max(0, time), view: normalizeView(view), easing }].sort(byTime);
}

export function removeKeyframe(keyframes: readonly Keyframe[], id: string): Keyframe[] {
  return keyframes.filter((k) => k.id !== id);
}

/** Moves a keyframe in time; dropped onto another one, it stays `gap` away on the side it came from. */
export function moveKeyframe(keyframes: readonly Keyframe[], id: string, time: number, gap = 1 / 30): Keyframe[] {
  const moving = keyframes.find((k) => k.id === id);
  if (!moving) return [...keyframes];
  let target = Math.max(0, time);
  for (const other of keyframes) {
    if (other !== moving && Math.abs(other.time - target) < gap) target = moving.time < other.time ? other.time - gap : other.time + gap;
  }
  return keyframes.map((k) => (k.id === id ? { ...k, time: Math.max(0, target) } : k)).sort(byTime);
}

export function updateKeyframe(keyframes: readonly Keyframe[], id: string, patch: Partial<Omit<Keyframe, 'id' | 'time'>>): Keyframe[] {
  return keyframes.map((k) => (k.id === id ? { ...k, ...patch, view: normalizeView(patch.view ?? k.view) } : k));
}

function keyframesBefore(keyframes: readonly Keyframe[], time: number): Keyframe[] {
  return keyframes.filter((k) => k.time <= time);
}

const VIEW_KEYS = ['yaw', 'pitch', 'roll', 'fov', 'distortion'] as const;

/**
 * View at `time`. Yaw and roll take the shortest way round; `smooth` segments use a
 * time-aware Catmull-Rom spline (flat at the first and last keyframes), `ease` an S-curve.
 */
export function evaluateView(keyframes: readonly Keyframe[], time: number): ViewState | undefined {
  if (keyframes.length === 0) return undefined;
  const sorted = unwrapAngles([...keyframes].sort(byTime));
  const first = sorted[0]!, last = sorted[sorted.length - 1]!;
  if (time <= first.time) return normalizeView(first.view);
  if (time >= last.time) return normalizeView(last.view);

  const index = sorted.findIndex((k, i) => time >= k.time && time < sorted[i + 1]!.time);
  const k0 = sorted[index]!, k1 = sorted[index + 1]!;
  const u = (time - k0.time) / (k1.time - k0.time);

  if (k0.easing === 'hold') return normalizeView(k0.view);
  const view = {} as Record<(typeof VIEW_KEYS)[number], number>;
  for (const key of VIEW_KEYS) {
    if (k0.easing === 'smooth') {
      const prev = sorted[index - 1], next = sorted[index + 2];
      view[key] = hermite(
        k0.view[key], k1.view[key],
        tangent(prev, k1, key), tangent(k0, next, key),
        k1.time - k0.time, u,
      );
    } else {
      view[key] = lerp(k0.view[key], k1.view[key], k0.easing === 'ease' ? smoothstep(u) : u);
    }
  }
  return normalizeView(view);
}

function unwrapAngles(sorted: Keyframe[]): Keyframe[] {
  const out: Keyframe[] = [];
  for (const k of sorted) {
    const previous = out[out.length - 1];
    out.push(previous ? {
      ...k,
      view: { ...k.view, yaw: nearestEquivalent(k.view.yaw, previous.view.yaw), roll: nearestEquivalent(k.view.roll, previous.view.roll) },
    } : k);
  }
  return out;
}

/** Slope (units per second) at the keyframe between `before` and `after`; zero at the ends of the track. */
function tangent(before: Keyframe | undefined, after: Keyframe | undefined, key: (typeof VIEW_KEYS)[number]): number {
  if (!before || !after) return 0;
  return (after.view[key] - before.view[key]) / (after.time - before.time);
}

function hermite(p0: number, p1: number, m0: number, m1: number, duration: number, u: number): number {
  const u2 = u * u, u3 = u2 * u;
  return (2 * u3 - 3 * u2 + 1) * p0 + (u3 - 2 * u2 + u) * m0 * duration + (-2 * u3 + 3 * u2) * p1 + (u3 - u2) * m1 * duration;
}

export function smoothstep(u: number): number {
  return u * u * (3 - 2 * u);
}
