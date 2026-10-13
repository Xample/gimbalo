export interface DragHandlers {
  onMove: (event: PointerEvent) => void;
  onEnd?: () => void;
}

interface DragStart {
  pointerId: number;
  pointerType: string;
  currentTarget: EventTarget | null;
}

/**
 * Follows a drag until the button is released *anywhere*: listeners live on the window, and the
 * drag also ends when the pointer capture or the window focus is lost, or when a mouse moves with
 * no button pressed (release outside the browser window).
 */
export function trackDrag(start: DragStart, handlers: DragHandlers, win: Window = window): () => void {
  const target = start.currentTarget as Element | null;
  try { target?.setPointerCapture?.(start.pointerId); } catch { /* not capturable: window listeners still work */ }
  let active = true;

  const end = () => {
    if (!active) return;
    active = false;
    win.removeEventListener('pointermove', move);
    win.removeEventListener('pointerup', up);
    win.removeEventListener('pointercancel', up);
    win.removeEventListener('blur', end);
    target?.removeEventListener('lostpointercapture', end);
    handlers.onEnd?.();
  };
  const up = (event: PointerEvent) => {
    if (event.pointerId === start.pointerId) end();
  };
  const move = (event: PointerEvent) => {
    if (event.pointerId !== start.pointerId) return;
    if (start.pointerType === 'mouse' && event.buttons === 0) return end();
    handlers.onMove(event);
  };

  win.addEventListener('pointermove', move);
  win.addEventListener('pointerup', up);
  win.addEventListener('pointercancel', up);
  win.addEventListener('blur', end);
  target?.addEventListener('lostpointercapture', end);
  return end;
}
