import { describe, expect, it } from 'vitest';
import { DEFAULT_STABILIZATION } from '../imu/orientationTrack';
import { DEFAULT_RIG } from '../sphere/fisheye';
import { newProject, parseProject, ProjectFormatError, refinementKey } from './project';

describe('project', () => {
  it('round-trips through JSON', () => {
    const project = { ...newProject({ name: 'a.mp4', size: 10 }), refinement: { residuals: [0.001, 0, -0.002], basedOn: 'x' } };
    expect(parseProject(JSON.parse(JSON.stringify(project)))).toEqual(project);
  });

  it('fills settings missing from older saves with defaults', () => {
    const old = { version: 1, video: { name: 'a', size: 1 }, keyframes: [], stabilization: { mode: 'full', headingSmoothing: 2, frameOffset: 0 } };
    const parsed = parseProject(old);
    expect(parsed.stabilization).toEqual({ ...DEFAULT_STABILIZATION, mode: 'full', headingSmoothing: 2, frameOffset: 0 });
    expect(parsed.rig).toEqual(DEFAULT_RIG);
  });

  it('rejects invalid data', () => {
    expect(() => parseProject({ version: 2 })).toThrow(ProjectFormatError);
    expect(() => parseProject({ version: 1, video: { name: 'a', size: 1 }, keyframes: [{ id: 1 }] })).toThrow(ProjectFormatError);
  });

  it('the refinement key ignores settings that do not change the measured frame', () => {
    const base = refinementKey(DEFAULT_STABILIZATION, DEFAULT_RIG);
    expect(refinementKey({ ...DEFAULT_STABILIZATION, imageSmoothing: 2 }, DEFAULT_RIG)).toBe(base);
    expect(refinementKey({ ...DEFAULT_STABILIZATION, rollingShutter: 0.5 }, DEFAULT_RIG)).not.toBe(base);
    expect(refinementKey({ ...DEFAULT_STABILIZATION, mode: 'full', headingSmoothing: 3 }, DEFAULT_RIG))
      .toBe(refinementKey({ ...DEFAULT_STABILIZATION, mode: 'full', headingSmoothing: 1 }, DEFAULT_RIG));
  });
});
