// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from 'vitest';
import hydrator from '../src/client.ts';

class Fake extends HTMLElement {
  static observedAttributes = ['step-size', 'open'];
  stepSize: unknown;
  open: unknown;
  items: unknown;
}
customElements.define('x-fake', Fake);

afterEach(() => document.body.replaceChildren());

function island(markup = '<x-fake></x-fake>'): { island: HTMLElement; host: Fake } {
  const el = document.createElement('astro-island');
  el.innerHTML = markup;
  document.body.append(el);
  return { island: el, host: el.querySelector('x-fake') as Fake };
}

const call = (el: HTMLElement, props: Record<string, unknown>, slots: Record<string, string> = {}) =>
  hydrator(el)(Fake, props, slots, { client: 'load' });

describe('client hydration', () => {
  it('leaves server markup alone the first time', async () => {
    const { island: el, host } = island();
    await call(el, { 'step-size': 2 });
    expect(host.stepSize).toBeUndefined();
    expect(el.firstElementChild).toBe(host);
  });

  it('creates the element for client:only with props and slots', async () => {
    const { island: el } = island('');
    await call(el, { 'step-size': 2, 'data-id': 'x', title: 'T', flag: true }, { default: '<b>d</b>', side: '<i>s</i>' });
    const host = el.firstElementChild as Fake;
    expect(host).toBeInstanceOf(Fake);
    expect(host.stepSize).toBe(2);
    expect(host.getAttribute('data-id')).toBe('x');
    expect(host.title).toBe('T');
    expect(host.hasAttribute('flag')).toBe(true);
    expect(host.innerHTML).toBe('<b>d</b><div slot="side" style="display: contents;"><i>s</i></div>');
  });

  it('applies props that change on a later call', async () => {
    const { island: el, host } = island();
    await call(el, { 'step-size': 2, open: true, items: ['a'], title: 'T' });
    await call(el, { 'step-size': 3, open: true, items: ['a'], title: 'U', 'data-id': 'x' });
    expect(host.stepSize).toBe(3);
    expect(host.title).toBe('U');
    expect(host.getAttribute('data-id')).toBe('x');
    expect(host.open).toBeUndefined();
    expect(host.items).toBeUndefined();
  });

  it('clears props that are gone', async () => {
    const { island: el, host } = island('<x-fake title="T" data-id="x"></x-fake>');
    await call(el, { 'step-size': 2, open: true, title: 'T', 'data-id': 'x' });
    await call(el, {});
    expect(host.stepSize).toBeUndefined();
    expect(host.open).toBeUndefined();
    expect(host.hasAttribute('title')).toBe(false);
    expect(host.hasAttribute('data-id')).toBe(false);
  });

  it('updates an element that client:only created', async () => {
    const { island: el } = island('');
    await call(el, { 'step-size': 1 });
    await call(el, { 'step-size': 4 });
    expect(el.children).toHaveLength(1);
    expect((el.firstElementChild as Fake).stepSize).toBe(4);
  });

  it('compares revived collections and BigInt values without throwing', async () => {
    const { island: el, host } = island();
    await call(el, { items: [1n], open: new Map([['n', 1]]) });
    await call(el, { items: [1n], open: new Map([['n', 1]]), stepSize: 1 });
    expect(host.items).toBeUndefined();
    expect(host.open).toBeUndefined();
    await call(el, { items: [1n], open: new Map([['n', 2]]), stepSize: 1 });
    expect(host.open).toEqual(new Map([['n', 2]]));
    expect(host.items).toBeUndefined();
    await call(el, { items: [2n], open: new Map([['n', 2]]), stepSize: 1 });
    expect(host.items).toEqual([2n]);
  });

  it('records the props only after they were applied', async () => {
    const { island: el, host } = island();
    await call(el, { title: 'T' });
    Object.defineProperty(host, 'stepSize', {
      configurable: true,
      get: () => undefined,
      set() {
        throw new Error('rejected');
      },
    });
    await expect(call(el, { 'step-size': 1, title: 'U' })).rejects.toThrow('rejected');
    delete (host as unknown as Record<string, unknown>).stepSize;
    await call(el, { title: 'U' });
    expect(host.title).toBe('U');
  });
});
