/**
 * Undo/redo stack. Successive changes sharing a `group` (e.g. dragging one slider) within
 * `coalesceMs` become a single undo step.
 */
export interface History<T> {
  past: T[];
  present: T;
  future: T[];
  lastGroup?: string;
  lastAt?: number;
}

export const createHistory = <T,>(present: T): History<T> => ({ past: [], present, future: [] });

export function commit<T>(h: History<T>, next: T, group?: string, now = Date.now(), coalesceMs = 800, limit = 200): History<T> {
  if (next === h.present) return h;
  const coalesce = group !== undefined && group === h.lastGroup && h.lastAt !== undefined && now - h.lastAt < coalesceMs;
  const past = coalesce ? h.past : [...h.past, h.present].slice(-limit);
  return { past, present: next, future: [], lastGroup: group, lastAt: now };
}

export function undo<T>(h: History<T>): History<T> {
  const previous = h.past[h.past.length - 1];
  if (previous === undefined) return h;
  return { past: h.past.slice(0, -1), present: previous, future: [h.present, ...h.future] };
}

export function redo<T>(h: History<T>): History<T> {
  const [next, ...future] = h.future;
  if (next === undefined) return h;
  return { past: [...h.past, h.present], present: next, future };
}
