import type { ViewState } from '../keyframes/keyframes';
import { apply, DEG, fromYawPitchRoll, multiply, type Mat3, type Vec3 } from '../math/mat3';
import { rigMatrices, sampleRig, type RigCalibration, type RigSample } from './fisheye';
import { clampFov, equirectangularRay, perspectiveRay, planeRadius } from './projection';

/** What the screen shows: the virtual camera, the whole sphere unrolled, or the raw sensor image. */
export type OutputMode = 'view' | 'equirectangular' | 'fisheye';

const MODE_INDEX: Record<OutputMode, 0 | 1 | 2> = { view: 0, equirectangular: 1, fisheye: 2 };

/** Everything the fragment shader needs for one frame; computed on the CPU, mirrored in GLSL. */
export interface SceneUniforms {
  mode: 0 | 1 | 2;
  /** Ray in the view frame → ray in the camera frame (stabilization · view orientation). */
  cameraFromView: Mat3;
  lensFromCamera: readonly [Mat3, Mat3];
  /** Per lens: centerX, centerY, radius (cell units), half field of view (radians). */
  lenses: readonly [readonly [number, number, number, number], readonly [number, number, number, number]];
  blend: number;
  /** Rolling-shutter rotation vector, see {@link OrientationTrack.spin}. */
  spin: Vec3;
  /** Plane radius reached at the right edge of the screen (perspective mode). */
  halfWidth: number;
  distortion: number;
  aspect: number;
}

export interface SceneInput {
  mode: OutputMode;
  view: ViewState;
  /** From {@link OrientationTrack.correction}. */
  correction: Mat3;
  rig: RigCalibration;
  aspect: number;
  /** From {@link OrientationTrack.spin}; omitted = no rolling-shutter compensation. */
  spin?: Vec3;
}

export function sceneUniforms({ mode, view, correction, rig, aspect, spin = [0, 0, 0] }: SceneInput): SceneUniforms {
  // In the unrolled view only the heading matters: pitch/roll would bend the horizon.
  const viewRotation = mode === 'equirectangular' ? fromYawPitchRoll(view.yaw, 0, 0) : fromYawPitchRoll(view.yaw, view.pitch, view.roll);
  const lens = (i: 0 | 1) => {
    const l = rig.lenses[i];
    return [l.centerX, l.centerY, l.radius, (l.fov / 2) * DEG] as const;
  };
  return {
    mode: MODE_INDEX[mode],
    cameraFromView: multiply(correction, viewRotation),
    lensFromCamera: rigMatrices(rig),
    lenses: [lens(0), lens(1)],
    blend: rig.blend,
    spin,
    halfWidth: planeRadius((clampFov(view.fov, view.distortion) / 2) * DEG, view.distortion),
    distortion: view.distortion,
    aspect,
  };
}

/**
 * CPU reference of the fragment shader for screen point (x, y) ∈ [-1, 1]² (y up): which lens
 * pixels end up there. Used by tests, scripts and the auto-alignment preview.
 */
export function traceScene(input: SceneInput, x: number, y: number): RigSample {
  const viewRay: Vec3 = input.mode === 'equirectangular'
    ? equirectangularRay(x, y)
    : perspectiveRay(x, y, { fov: input.view.fov, distortion: input.view.distortion, aspect: input.aspect });
  const u = sceneUniforms(input);
  return sampleRig(apply(u.cameraFromView, viewRay), input.rig, u.lensFromCamera, u.spin);
}
