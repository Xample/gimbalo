import { DEFAULT_STABILIZATION, type StabilizationSettings } from '../imu/orientationTrack';
import { normalizeView, type Easing, type Keyframe } from '../keyframes/keyframes';
import { DEFAULT_LENS, DEFAULT_RIG, type LensCalibration, type RigCalibration } from '../sphere/fisheye';

/** Everything the user edits for one video; saved per video and exportable as JSON. */
export interface Project {
  version: 1;
  video: { name: string; size: number };
  keyframes: Keyframe[];
  stabilization: StabilizationSettings;
  rig: RigCalibration;
  /** Result of the image analysis (see core/stabilize/refine.ts), if it was run. */
  refinement?: Refinement;
}

export interface Refinement {
  /** Residual rotation vectors between consecutive frames, flattened (x, y, z, x, y, z…), radians. */
  residuals: number[];
  /** {@link refinementKey} of the settings the analysis was made with. */
  basedOn: string;
}

/**
 * The analysis is measured in the stabilized frame, so it only applies while the settings that
 * define that frame are unchanged.
 */
export function refinementKey(stabilization: StabilizationSettings, rig: RigCalibration): string {
  const { mode, frameOffset, rollingShutter, headingSmoothing } = stabilization;
  return JSON.stringify({ mode, frameOffset, rollingShutter, headingSmoothing: mode === 'horizon' ? headingSmoothing : 0, rig });
}

export function newProject(video: { name: string; size: number }, rig: RigCalibration = DEFAULT_RIG): Project {
  return { version: 1, video, keyframes: [], stabilization: DEFAULT_STABILIZATION, rig };
}

export const storageKey = (video: { name: string; size: number }) => `gimbalo:project:${video.name}:${video.size}`;
export const RIG_STORAGE_KEY = 'gimbalo:rig';

export class ProjectFormatError extends Error {
  override name = 'ProjectFormatError';
}

/**
 * Validates untrusted JSON (local storage, an imported file) into a Project. Unknown fields are
 * dropped and missing optional settings fall back to defaults, so old saves keep loading.
 */
export function parseProject(json: unknown): Project {
  const o = asRecord(json, 'project');
  if (o.version !== 1) throw new ProjectFormatError(`Unsupported project version: ${String(o.version)}`);
  const video = asRecord(o.video, 'video');
  return {
    version: 1,
    video: { name: asString(video.name, 'video.name'), size: asNumber(video.size, 'video.size') },
    keyframes: asArray(o.keyframes, 'keyframes').map(parseKeyframe),
    stabilization: parseStabilization(o.stabilization),
    rig: parseRig(o.rig),
    refinement: parseRefinement(o.refinement),
  };
}

function parseRefinement(value: unknown): Refinement | undefined {
  if (value === undefined) return undefined;
  const r = asRecord(value, 'refinement');
  const residuals = asArray(r.residuals, 'refinement.residuals').map((v) => asNumber(v, 'refinement.residuals[]'));
  return { residuals, basedOn: asString(r.basedOn, 'refinement.basedOn') };
}

const EASINGS: readonly Easing[] = ['smooth', 'linear', 'ease', 'hold'];

function parseKeyframe(value: unknown, index: number): Keyframe {
  const k = asRecord(value, `keyframes[${index}]`);
  const v = asRecord(k.view, `keyframes[${index}].view`);
  const easing = EASINGS.includes(k.easing as Easing) ? (k.easing as Easing) : 'smooth';
  return {
    id: asString(k.id, 'keyframe.id'),
    time: Math.max(0, asNumber(k.time, 'keyframe.time')),
    easing,
    view: normalizeView({
      yaw: asNumber(v.yaw, 'yaw'), pitch: asNumber(v.pitch, 'pitch'), roll: asNumber(v.roll, 'roll'),
      fov: asNumber(v.fov, 'fov'), distortion: asNumber(v.distortion, 'distortion'),
    }),
  };
}

function parseStabilization(value: unknown): StabilizationSettings {
  if (value === undefined) return DEFAULT_STABILIZATION;
  const s = asRecord(value, 'stabilization');
  const mode = s.mode === 'off' || s.mode === 'horizon' || s.mode === 'full' ? s.mode : DEFAULT_STABILIZATION.mode;
  return {
    mode,
    headingSmoothing: optionalNumber(s.headingSmoothing, DEFAULT_STABILIZATION.headingSmoothing),
    frameOffset: optionalNumber(s.frameOffset, DEFAULT_STABILIZATION.frameOffset),
    rollingShutter: optionalNumber(s.rollingShutter, DEFAULT_STABILIZATION.rollingShutter),
    imageSmoothing: optionalNumber(s.imageSmoothing, DEFAULT_STABILIZATION.imageSmoothing),
  };
}

export function parseRig(value: unknown): RigCalibration {
  if (value === undefined) return DEFAULT_RIG;
  const r = asRecord(value, 'rig');
  const lenses = asArray(r.lenses, 'rig.lenses');
  if (lenses.length !== 2) throw new ProjectFormatError('rig.lenses must have two lenses');
  const lens = (l: unknown): LensCalibration => {
    const o = asRecord(l, 'lens');
    const pick = (key: keyof LensCalibration) => optionalNumber(o[key], DEFAULT_LENS[key]);
    return { centerX: pick('centerX'), centerY: pick('centerY'), radius: pick('radius'), fov: pick('fov'), yaw: pick('yaw'), pitch: pick('pitch'), roll: pick('roll') };
  };
  return { lenses: [lens(lenses[0]), lens(lenses[1])], blend: optionalNumber(r.blend, DEFAULT_RIG.blend) };
}

function asRecord(value: unknown, what: string): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) throw new ProjectFormatError(`${what} must be an object`);
  return value as Record<string, unknown>;
}

function asArray(value: unknown, what: string): unknown[] {
  if (!Array.isArray(value)) throw new ProjectFormatError(`${what} must be an array`);
  return value;
}

function asString(value: unknown, what: string): string {
  if (typeof value !== 'string') throw new ProjectFormatError(`${what} must be a string`);
  return value;
}

function asNumber(value: unknown, what: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) throw new ProjectFormatError(`${what} must be a number`);
  return value;
}

function optionalNumber(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}
