import type { NudgeAxis } from './viewControls';

/** Everything the keyboard can do, decoupled from the DOM for testing. */
export type KeyAction =
  | { type: 'togglePlay' }
  | { type: 'step'; frames: number }
  | { type: 'jump'; to: 'start' | 'end' | 'previousKey' | 'nextKey' }
  | { type: 'nudge'; axis: NudgeAxis; direction: 1 | -1; large: boolean }
  | { type: 'keyframe' }
  | { type: 'deleteKeyframe' }
  | { type: 'resetView' }
  | { type: 'mode'; mode: 'view' | 'equirectangular' | 'fisheye' }
  | { type: 'help' };

export interface KeyInput {
  key: string;
  /** Physical key (KeyboardEvent.code), so WASD works as ZQSD on AZERTY keyboards. */
  code: string;
  shiftKey: boolean;
  altKey: boolean;
  metaKey: boolean;
  ctrlKey: boolean;
}

export function keyToAction(e: KeyInput, fps: number): KeyAction | undefined {
  if (e.metaKey || e.ctrlKey) return undefined;
  const large = e.shiftKey;
  switch (e.code) {
    case 'Space': return { type: 'togglePlay' };
    case 'ArrowLeft': return { type: 'step', frames: large ? -Math.round(fps) : -1 };
    case 'ArrowRight': return { type: 'step', frames: large ? Math.round(fps) : 1 };
    case 'ArrowUp': return { type: 'jump', to: 'previousKey' };
    case 'ArrowDown': return { type: 'jump', to: 'nextKey' };
    case 'Home': return { type: 'jump', to: 'start' };
    case 'End': return { type: 'jump', to: 'end' };
    // physical WASD (= ZQSD on AZERTY): pan and tilt; Q/E (= A/E): roll; R/F: zoom
    case 'KeyA': return { type: 'nudge', axis: 'yaw', direction: 1, large };
    case 'KeyD': return { type: 'nudge', axis: 'yaw', direction: -1, large };
    case 'KeyW': return { type: 'nudge', axis: 'pitch', direction: 1, large };
    case 'KeyS': return { type: 'nudge', axis: 'pitch', direction: -1, large };
    case 'KeyQ': return { type: 'nudge', axis: 'roll', direction: -1, large };
    case 'KeyE': return { type: 'nudge', axis: 'roll', direction: 1, large };
    case 'KeyR': return { type: 'nudge', axis: 'fov', direction: -1, large };
    case 'KeyF': return { type: 'nudge', axis: 'fov', direction: 1, large };
    case 'KeyK': case 'Enter': case 'NumpadEnter': return { type: 'keyframe' };
    case 'Delete': case 'Backspace': return { type: 'deleteKeyframe' };
    case 'Digit0': case 'Numpad0': return { type: 'resetView' };
    case 'Digit1': case 'Numpad1': return { type: 'mode', mode: 'view' };
    case 'Digit2': case 'Numpad2': return { type: 'mode', mode: 'equirectangular' };
    case 'Digit3': case 'Numpad3': return { type: 'mode', mode: 'fisheye' };
  }
  if (e.key === '+' || e.key === '=') return { type: 'nudge', axis: 'fov', direction: -1, large };
  if (e.key === '-') return { type: 'nudge', axis: 'fov', direction: 1, large };
  if (e.key === '?') return { type: 'help' };
  return undefined;
}
