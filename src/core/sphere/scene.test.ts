import { describe, expect, it } from 'vitest';
import { DEFAULT_VIEW } from '../keyframes/keyframes';
import { IDENTITY, rotationZ } from '../math/mat3';
import { DEFAULT_RIG } from './fisheye';
import { sceneUniforms, traceScene, type SceneInput } from './scene';

const input = (patch: Partial<SceneInput> = {}): SceneInput => ({ mode: 'view', view: DEFAULT_VIEW, correction: IDENTITY, rig: DEFAULT_RIG, aspect: 16 / 9, ...patch });

describe('scene', () => {
  it('the centre of the default view is the centre of lens A', () => {
    const s = traceScene(input(), 0, 0);
    expect(s.weightA).toBe(1);
    expect(s.a.u).toBeCloseTo(0.25);
    expect(s.a.v).toBeCloseTo(0.5);
  });

  it('turning around shows lens B', () => {
    const s = traceScene(input({ view: { ...DEFAULT_VIEW, yaw: 180 } }), 0, 0);
    expect(s.weightA).toBe(0);
    expect(s.b.u).toBeCloseTo(0.75);
  });

  it('stabilization is applied before the view', () => {
    // camera turned 90° left: the correction brings the view back to the world forward
    const s = traceScene(input({ correction: rotationZ(-Math.PI / 2) }), 0, 0);
    expect(s.a.theta).toBeCloseTo(90);
  });

  it('the equirectangular mode ignores pitch and roll to keep the horizon flat', () => {
    const tilted = sceneUniforms(input({ mode: 'equirectangular', view: { ...DEFAULT_VIEW, pitch: 30, roll: 10 } }));
    expect(tilted.cameraFromView).toEqual(sceneUniforms(input({ mode: 'equirectangular' })).cameraFromView);
    expect(tilted.mode).toBe(1);
  });
});
