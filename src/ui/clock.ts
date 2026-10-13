import { useSyncExternalStore } from 'react';

export interface ClockState {
  time: number;
  frame: number;
  playing: boolean;
}

/**
 * Playback position, updated at video frame rate. Kept outside React state so that only the
 * components that display it (playhead, timecode, inspector) re-render on every frame.
 */
export class PlaybackClock {
  private state: ClockState = { time: 0, frame: 0, playing: false };
  private listeners = new Set<() => void>();

  get = (): ClockState => this.state;

  set(patch: Partial<ClockState>): void {
    const next = { ...this.state, ...patch };
    if (next.time === this.state.time && next.frame === this.state.frame && next.playing === this.state.playing) return;
    this.state = next;
    this.listeners.forEach((listener) => listener());
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };
}

export function useClock(clock: PlaybackClock): ClockState {
  return useSyncExternalStore(clock.subscribe, clock.get);
}
