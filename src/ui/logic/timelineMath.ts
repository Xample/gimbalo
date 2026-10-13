import type { Keyframe } from '../../core/keyframes/keyframes';

export const timeToX = (time: number, duration: number, width: number) => (duration > 0 ? (time / duration) * width : 0);

export const xToTime = (x: number, duration: number, width: number) => (width > 0 ? Math.min(duration, Math.max(0, (x / width) * duration)) : 0);

/** Snaps a time to the start of the frame it falls in. */
export const snapToFrame = (time: number, fps: number) => Math.round(time * fps) / fps;

export interface Segment {
  from: Keyframe;
  to: Keyframe;
  left: number;
  width: number;
}

/** Bars drawn between consecutive keyframes. */
export function segments(keyframes: readonly Keyframe[], duration: number, width: number): Segment[] {
  const sorted = [...keyframes].sort((a, b) => a.time - b.time);
  return sorted.slice(0, -1).map((from, i) => {
    const to = sorted[i + 1]!;
    const left = timeToX(from.time, duration, width);
    return { from, to, left, width: timeToX(to.time, duration, width) - left };
  });
}

/** Times at which to take filmstrip thumbnails: one per `tileWidth` pixels, centred in its tile. */
export function thumbnailTimes(duration: number, width: number, tileWidth: number): number[] {
  const count = Math.max(1, Math.ceil(width / tileWidth));
  return Array.from({ length: count }, (_, i) => Math.min(duration, ((i + 0.5) / count) * duration));
}

export function neighbourKeyframe(keyframes: readonly Keyframe[], time: number, direction: 1 | -1, epsilon = 1e-3): Keyframe | undefined {
  const sorted = [...keyframes].sort((a, b) => a.time - b.time);
  return direction > 0 ? sorted.find((k) => k.time > time + epsilon) : [...sorted].reverse().find((k) => k.time < time - epsilon);
}

export function formatTime(seconds: number): string {
  const s = Math.max(0, seconds);
  const minutes = Math.floor(s / 60);
  const rest = s - minutes * 60;
  return `${String(minutes).padStart(2, '0')}:${rest.toFixed(1).padStart(4, '0')}`;
}
