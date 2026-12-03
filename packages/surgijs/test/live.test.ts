import { describe, expect, it } from 'vitest';
import { createMemo, createRoot, createSignal, flush } from '@surgijs/core';
import { insert, live, renderArg } from '@surgijs/core/internal';

describe('live render arguments', () => {
  it('live follows the memo; renderArg reads a live or a plain argument as a getter', () => {
    const [n, setN] = createSignal(1);
    createRoot(() => {
      const ctx = createMemo(() => ({ n: n() }));
      const arg = live(ctx) as { n: number };
      const read = renderArg(arg);
      expect(read()).toEqual({ n: 1 });
      setN(2);
      expect(arg.n).toBe(2);
      expect({ ...arg }).toEqual({ n: 2 });
      expect(renderArg({ n: 5 })()).toEqual({ n: 5 });
      expect(live(() => 3)).toBe(3);
    });
  });

  it('an item of a returned list that changes does not run the function that created the list', () => {
    const [on, setOn] = createSignal(false);
    let created = 0;
    const host = document.createElement('div');
    createRoot(() => {
      insert(host, () => {
        created++;
        return [document.createElement('i'), () => (on() ? document.createElement('b') : null)];
      });
    });
    expect(host.innerHTML).toBe('<i></i>');
    setOn(true);
    flush();
    expect(host.innerHTML).toBe('<i></i><b></b>');
    expect(created).toBe(1);
  });
});
