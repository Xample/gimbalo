import { describe, expect, it, vi } from 'vitest';
import { trackDrag } from './pointer';

/** Minimal window stand-in: an EventTarget we can fire pointer-like events on. */
function fakeWindow() {
  const win = new EventTarget() as unknown as Window;
  const fire = (type: string, props: Record<string, unknown> = {}) => win.dispatchEvent(Object.assign(new Event(type), props));
  return { win, fire };
}

const start = { pointerId: 1, pointerType: 'mouse', currentTarget: null };

describe('trackDrag', () => {
  it('ends on a pointerup anywhere in the window', () => {
    const { win, fire } = fakeWindow();
    const onMove = vi.fn(), onEnd = vi.fn();
    trackDrag(start, { onMove, onEnd }, win);
    fire('pointermove', { pointerId: 1, buttons: 1 });
    fire('pointerup', { pointerId: 1 });
    fire('pointermove', { pointerId: 1, buttons: 1 });
    expect(onMove).toHaveBeenCalledTimes(1);
    expect(onEnd).toHaveBeenCalledTimes(1);
  });

  it('ends when the mouse moves with no button pressed (released outside the window)', () => {
    const { win, fire } = fakeWindow();
    const onMove = vi.fn(), onEnd = vi.fn();
    trackDrag(start, { onMove, onEnd }, win);
    fire('pointermove', { pointerId: 1, buttons: 0 });
    expect(onMove).not.toHaveBeenCalled();
    expect(onEnd).toHaveBeenCalledTimes(1);
  });

  it('ends when the window loses focus, and ignores other pointers', () => {
    const { win, fire } = fakeWindow();
    const onMove = vi.fn(), onEnd = vi.fn();
    trackDrag(start, { onMove, onEnd }, win);
    fire('pointerup', { pointerId: 2 });
    expect(onEnd).not.toHaveBeenCalled();
    fire('blur');
    fire('blur');
    expect(onEnd).toHaveBeenCalledTimes(1);
  });
});
