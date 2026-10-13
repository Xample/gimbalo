import { describe, expect, it } from 'vitest';
import { DEFAULT_VIEW, evaluateView, moveKeyframe, normalizeView, removeKeyframe, updateKeyframe, upsertKeyframe, type Keyframe, type ViewState } from './keyframes';

const view = (patch: Partial<ViewState>): ViewState => ({ ...DEFAULT_VIEW, ...patch });
const key = (id: string, time: number, patch: Partial<ViewState>, easing: Keyframe['easing'] = 'linear'): Keyframe => ({ id, time, view: view(patch), easing });

describe('keyframe editing', () => {
  it('inserts sorted and updates in place at the same time', () => {
    let list = upsertKeyframe([], 2, view({ yaw: 20 }), 'b');
    list = upsertKeyframe(list, 1, view({ yaw: 10 }), 'a');
    expect(list.map((k) => k.id)).toEqual(['a', 'b']);
    list = upsertKeyframe(list, 1.001, view({ yaw: 15 }), 'c');
    expect(list).toHaveLength(2);
    expect(list[0]!.view.yaw).toBe(15);
  });

  it('new keyframes inherit the easing of the previous one', () => {
    const list = upsertKeyframe([key('a', 0, {}, 'hold')], 1, DEFAULT_VIEW, 'b');
    expect(list[1]!.easing).toBe('hold');
  });

  it('moves without colliding', () => {
    const list = moveKeyframe([key('a', 0, {}), key('b', 1, {})], 'a', 1);
    expect(list[0]!.time).toBeCloseTo(1 - 1 / 30);
  });

  it('removes and updates', () => {
    const list = [key('a', 0, {}), key('b', 1, {})];
    expect(removeKeyframe(list, 'a').map((k) => k.id)).toEqual(['b']);
    expect(updateKeyframe(list, 'b', { easing: 'hold' })[1]!.easing).toBe('hold');
  });

  it('normalizes views', () => {
    const v = normalizeView({ yaw: 370, pitch: 120, roll: -190, fov: 300, distortion: 0 });
    expect(v).toMatchObject({ yaw: 10, pitch: 90, roll: 170 });
    expect(v.fov).toBeLessThan(180);
  });
});

describe('evaluateView', () => {
  it('is undefined without keyframes and constant outside the range', () => {
    expect(evaluateView([], 1)).toBeUndefined();
    const list = [key('a', 1, { yaw: 10 }), key('b', 2, { yaw: 20 })];
    expect(evaluateView(list, 0)!.yaw).toBe(10);
    expect(evaluateView(list, 5)!.yaw).toBe(20);
  });

  it('interpolates linearly', () => {
    const list = [key('a', 0, { yaw: 0, fov: 60 }), key('b', 2, { yaw: 40, fov: 100 })];
    expect(evaluateView(list, 1)).toMatchObject({ yaw: 20, fov: 80 });
  });

  it('takes the shortest way across ±180°', () => {
    const list = [key('a', 0, { yaw: 170 }), key('b', 1, { yaw: -170 })];
    expect(evaluateView(list, 0.5)!.yaw).toBeCloseTo(180);
  });

  it('holds and eases', () => {
    expect(evaluateView([key('a', 0, { yaw: 0 }, 'hold'), key('b', 1, { yaw: 50 })], 0.9)!.yaw).toBe(0);
    const eased = evaluateView([key('a', 0, { yaw: 0 }, 'ease'), key('b', 1, { yaw: 100 })], 0.25)!.yaw;
    expect(eased).toBeLessThan(25);
    expect(eased).toBeCloseTo(15.625);
  });

  it('smooth passes through keyframes and keeps moving through the middle one', () => {
    const list = [key('a', 0, { yaw: 0 }, 'smooth'), key('b', 1, { yaw: 30 }, 'smooth'), key('c', 2, { yaw: 60 }, 'smooth')];
    expect(evaluateView(list, 1)!.yaw).toBeCloseTo(30);
    // constant velocity through b: symmetric samples average to b
    const before = evaluateView(list, 0.95)!.yaw, after = evaluateView(list, 1.05)!.yaw;
    expect((before + after) / 2).toBeCloseTo(30, 1);
    expect(after - before).toBeGreaterThan(2.5);
  });
});
