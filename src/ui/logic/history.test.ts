import { describe, expect, it } from 'vitest';
import { commit, createHistory, redo, undo } from './history';

describe('history', () => {
  it('undoes and redoes', () => {
    let h = commit(commit(createHistory(1), 2, undefined, 0), 3, undefined, 10_000);
    h = undo(h);
    expect(h.present).toBe(2);
    h = redo(h);
    expect(h.present).toBe(3);
    expect(undo(undo(undo(h))).present).toBe(1);
  });

  it('coalesces a slider drag into one step', () => {
    let h = createHistory(0);
    for (let i = 1; i <= 10; i++) h = commit(h, i, 'fov', i * 50);
    expect(h.past).toEqual([0]);
    expect(undo(h).present).toBe(0);
  });

  it('a new change clears the redo stack', () => {
    const h = commit(undo(commit(createHistory('a'), 'b')), 'c');
    expect(h.future).toEqual([]);
  });
});
