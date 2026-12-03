import { describe, expect, it } from 'vitest';
import { createRoot, createSignal, flush } from '@surgijs/core';
import { box, createRef, dyn, el, forwardRef, insert, isElement, lazy, prop, rest, thunks, unbag, type PropsBag } from '@surgijs/core/internal';

describe('dialect helpers', () => {
  it('reads a prop through its getter and falls back while it is undefined', () => {
    const value = createSignal<string | undefined>(undefined);
    const bag: PropsBag = { label: value[0] };
    const label = prop(bag, 'label', () => 'none');
    expect(label()).toBe('none');
    value[1]('x');
    expect(label()).toBe('x');
    expect(prop(bag, 'missing')()).toBeUndefined();
  });

  it('hands ref over as is', () => {
    const ref = createRef();
    expect(prop({ ref }, 'ref')()).toBe(ref);
    expect(thunks({ ref, a: 1 }).ref).toBe(ref);
    expect(lazy(() => ({ ref })).ref).toBe(ref);
  });

  it('keeps the remaining getters of a bag', () => {
    const a = () => 1;
    const b = () => 2;
    expect(rest({ a, b }, ['a'])).toEqual({ b });
  });

  it('turns an object into getters and a getter of an object into a live bag', () => {
    expect(thunks({ a: 1 }).a()).toBe(1);
    const obj = createSignal<Record<string, number>>({ a: 1 });
    const bag = lazy(obj[0]);
    expect(bag.a()).toBe(1);
    obj[1]({ a: 2 });
    expect(bag.a()).toBe(2);
  });

  it('calls a handler through its getter', () => {
    const seen: unknown[] = [];
    const handler = createSignal<(v: number) => void>((v) => seen.push(['a', v]));
    const props = unbag({ onClick: handler[0], title: () => 't' });
    (props.onClick as (v: number) => void)(1);
    handler[1](() => (v: number) => seen.push(['b', v]));
    (props.onClick as (v: number) => void)(2);
    expect(seen).toEqual([['a', 1], ['b', 2]]);
  });

  it('passes the ref to a forwardRef component as the second argument', () => {
    const ref = createRef();
    const Comp = forwardRef((props: PropsBag, forwarded) => [props.a(), forwarded]);
    expect(Comp({ a: () => 1, ref })).toEqual([1, ref]);
    expect(Comp({ a: () => 1 })).toEqual([1, null]);
  });

  it('wraps a value in a getter', () => {
    expect(box(3)()).toBe(3);
  });

  it('renders an element through insert and exposes its type and props', () => {
    const props = { id: () => 'x', children: () => 'hi' };
    const element = el('p', props);
    expect(isElement(element)).toBe(true);
    expect(element.type).toBe('p');
    expect(element.props).toBe(props);
    expect(isElement(() => 1)).toBe(false);
    const host = document.createElement('div');
    createRoot(() => insert(host, element));
    expect(host.innerHTML).toBe('<p id="x">hi</p>');
  });

  it('renders a component element and calls handlers through getters', () => {
    const host = document.createElement('div');
    const Inner = (props: PropsBag) => el('b', { children: props.text });
    createRoot(() => insert(host, el(Inner, { text: () => 'a' })));
    expect(host.innerHTML).toBe('<b>a</b>');
  });

  it('switches the rendered type of a dyn component', () => {
    const tag = createSignal<string>('a');
    const Comp = dyn(tag[0]);
    const host = document.createElement('div');
    createRoot(() => insert(host, () => Comp({ title: () => 't', children: () => 'x' })));
    expect(host.innerHTML).toBe('<a title="t">x</a>');
    tag[1]('b');
    flush();
    expect(host.innerHTML).toBe('<b title="t">x</b>');
  });
});
