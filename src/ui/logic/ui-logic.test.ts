import { describe, expect, it } from 'vitest';
import { DEFAULT_VIEW, type Keyframe } from '../../core/keyframes/keyframes';
import { keyToAction, type KeyInput } from './keyboard';
import { formatTime, neighbourKeyframe, segments, snapToFrame, thumbnailTimes, timeToX, xToTime } from './timelineMath';
import { applyDrag, applyNudge, applyPreset, applyRollDrag, applyZoom } from './viewControls';

const k = (id: string, time: number): Keyframe => ({ id, time, view: DEFAULT_VIEW, easing: 'smooth' });

describe('viewControls', () => {
  it('a full-width drag turns by one field of view, dragging right looks left', () => {
    const v = applyDrag({ ...DEFAULT_VIEW, fov: 90 }, 1000, 0, 1000, 500);
    expect(v.yaw).toBeCloseTo(90);
  });

  it('rolls with shift-drag', () => {
    expect(applyRollDrag(DEFAULT_VIEW, 500, 1000).roll).toBeCloseTo(45);
  });

  it('zooms in and out within the projection limits', () => {
    expect(applyZoom({ ...DEFAULT_VIEW, fov: 90 }, -100).fov).toBeLessThan(90);
    let v = { ...DEFAULT_VIEW, fov: 90, distortion: 0 };
    for (let i = 0; i < 40; i++) v = applyZoom(v, 300);
    expect(v.distortion).toBe(1);
    expect(v.fov).toBeGreaterThan(300);
  });

  it('keyboard steps scale with the zoom', () => {
    expect(applyNudge({ ...DEFAULT_VIEW, fov: 100 }, 'yaw', 1).yaw).toBeCloseTo(5);
    expect(applyNudge({ ...DEFAULT_VIEW, fov: 40 }, 'pitch', -1, true).pitch).toBeCloseTo(-10);
  });

  it('presets keep the heading', () => {
    const planet = applyPreset({ ...DEFAULT_VIEW, yaw: 33 }, 'planet');
    expect(planet).toMatchObject({ yaw: 33, pitch: -90, distortion: 1 });
  });
});

describe('timelineMath', () => {
  it('maps time and pixels both ways', () => {
    expect(timeToX(5, 10, 200)).toBe(100);
    expect(xToTime(100, 10, 200)).toBe(5);
    expect(xToTime(-5, 10, 200)).toBe(0);
    expect(xToTime(999, 10, 200)).toBe(10);
  });

  it('snaps to frames', () => {
    expect(snapToFrame(1.016, 30)).toBeCloseTo(1);
    expect(snapToFrame(1.02, 30)).toBeCloseTo(31 / 30);
  });

  it('lays segments between keyframes', () => {
    const s = segments([k('b', 5, ), k('a', 0)], 10, 100);
    expect(s).toHaveLength(1);
    expect(s[0]).toMatchObject({ left: 0, width: 50 });
  });

  it('spreads thumbnails', () => {
    expect(thumbnailTimes(10, 400, 100)).toEqual([1.25, 3.75, 6.25, 8.75]);
  });

  it('finds neighbour keyframes', () => {
    const list = [k('a', 1), k('b', 3)];
    expect(neighbourKeyframe(list, 2, 1)?.id).toBe('b');
    expect(neighbourKeyframe(list, 2, -1)?.id).toBe('a');
    expect(neighbourKeyframe(list, 3, 1)).toBeUndefined();
  });

  it('formats time', () => {
    expect(formatTime(75.34)).toBe('01:15.3');
  });
});

describe('keyboard', () => {
  const press = (code: string, extra: Partial<KeyInput> = {}): KeyInput => ({ key: '', code, shiftKey: false, altKey: false, metaKey: false, ctrlKey: false, ...extra });

  it('maps physical keys, whatever the layout', () => {
    expect(keyToAction(press('KeyW'), 30)).toEqual({ type: 'nudge', axis: 'pitch', direction: 1, large: false });
    expect(keyToAction(press('Space'), 30)).toEqual({ type: 'togglePlay' });
    expect(keyToAction(press('ArrowRight', { shiftKey: true }), 30)).toEqual({ type: 'step', frames: 30 });
    expect(keyToAction(press('KeyK'), 30)).toEqual({ type: 'keyframe' });
  });

  it('leaves browser shortcuts alone', () => {
    expect(keyToAction(press('KeyS', { metaKey: true }), 30)).toBeUndefined();
  });
});
