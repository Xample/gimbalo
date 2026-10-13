import { clamp } from '../../core/math/angles';
import { LITTLE_PLANET_VIEW, normalizeView, type ViewState } from '../../core/keyframes/keyframes';
import { maxFov } from '../../core/sphere/projection';

/**
 * Turns pointer drags, wheel ticks and key presses into view changes. Pure functions: the
 * viewer component only forwards events here.
 */

/** Dragging moves the scene with the cursor: a full-width drag turns by one field of view. */
export function applyDrag(view: ViewState, dx: number, dy: number, width: number, height: number): ViewState {
  const degreesPerPixel = view.fov / Math.max(1, width);
  const scale = view.distortion > 0.6 && view.pitch < -60 ? -1 : 1; // little planet: dragging spins the planet
  return normalizeView({
    ...view,
    yaw: view.yaw + dx * degreesPerPixel * scale,
    pitch: view.pitch + dy * degreesPerPixel * (height > 0 ? 1 : 0),
  });
}

/** Dragging while holding Shift banks the horizon. */
export function applyRollDrag(view: ViewState, dx: number, width: number): ViewState {
  return normalizeView({ ...view, roll: view.roll + (dx / Math.max(1, width)) * 90 });
}

/** One wheel notch zooms by ~8 %; zooming out past a normal lens bends towards a little planet. */
export function applyZoom(view: ViewState, wheelDeltaY: number): ViewState {
  const factor = Math.exp(wheelDeltaY * 0.0015);
  let fov = view.fov * factor;
  let distortion = view.distortion;
  // Beyond ~120° a rectilinear lens stretches the edges: raise the distortion progressively.
  if (fov > 120) distortion = Math.max(distortion, clamp((fov - 120) / 160, 0, 1));
  else if (wheelDeltaY < 0 && distortion > 0.25) distortion = Math.max(0.25, distortion - (view.fov - fov) / 160);
  fov = Math.min(fov, maxFov(distortion));
  return normalizeView({ ...view, fov, distortion });
}

export type NudgeAxis = 'yaw' | 'pitch' | 'roll' | 'fov';

/** Keyboard step: a fraction of the field of view so that it feels the same at any zoom. */
export function applyNudge(view: ViewState, axis: NudgeAxis, direction: 1 | -1, large = false): ViewState {
  const step = (large ? 0.25 : 0.05) * (axis === 'roll' ? 60 : view.fov);
  if (axis === 'fov') return applyZoom(view, direction * (large ? 400 : 100));
  return normalizeView({ ...view, [axis]: view[axis] + direction * step });
}

export const PRESETS: Record<'normal' | 'wide' | 'planet' | 'tunnel', ViewState> = {
  normal: { yaw: 0, pitch: 0, roll: 0, fov: 90, distortion: 0.1 },
  wide: { yaw: 0, pitch: 0, roll: 0, fov: 150, distortion: 0.6 },
  planet: LITTLE_PLANET_VIEW,
  tunnel: { yaw: 0, pitch: 90, roll: 0, fov: 280, distortion: 1 },
};

/** Applies a preset but keeps the current heading so the subject stays in front. */
export function applyPreset(view: ViewState, preset: keyof typeof PRESETS): ViewState {
  return normalizeView({ ...PRESETS[preset], yaw: view.yaw });
}
