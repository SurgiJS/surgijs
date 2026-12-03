import { describe, expect, it } from 'vitest';
import { createRoot, createSignal, flush } from '@surgijs/core';
import { bag, box, change, createRef, dyn, el, forwardRef, insert, isElement, lazy, persist, prevented, prop, rest, restArg, stopped, str, thunks, tup, unbag, field, list, none, values, type PropsBag } from '@surgijs/core/internal';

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

describe('hook helpers', () => {
  it('hands a literal argument over as the getters of its parts', () => {
    const a = createSignal(1);
    const arg = bag({ a: a[0], b: () => 2 });
    expect(arg()).toEqual({ a: 1, b: 2 });
    expect(field(arg, 'a')).toBe(a[0]);
    expect(field(arg, 'missing')()).toBeUndefined();
    expect(field(arg, 'missing', () => 'd')()).toBe('d');
    expect(field(arg)).toBe(arg);
    const pair = tup([a[0], () => 'x']);
    expect(pair()).toEqual([1, 'x']);
    expect(field(pair, 1)()).toBe('x');
    a[1](5);
    expect(arg().a).toBe(5);
  });

  it('reads a part of an argument that is not a literal through a memo that follows it', () => {
    const value = createSignal<{ a?: number }>({});
    const a = field(value[0], 'a', () => 7);
    expect(a()).toBe(7);
    value[1]({ a: 1 });
    expect(a()).toBe(1);
    expect(none()).toBeUndefined();
  });

  it('keeps the rest of an argument and the list of rest arguments live', () => {
    const arg = bag({ a: () => 1, b: () => 2 });
    expect(restArg(arg, ['a']).b()).toBe(2);
    expect(restArg(arg, ['a']).a).toBeUndefined();
    const s = createSignal(1);
    expect(list([s[0], () => 2])).toEqual([1, 2]);
    expect(values({ ref: createRef() as never, a: () => 1 }).a).toBe(1);
  });

  it('writes booleans as text and reads React synthetic event state from the native event', () => {
    expect(str(true)).toBe('true');
    expect(str(false)).toBe('false');
    expect(str(null)).toBe(null);
    const e = new Event('click', { cancelable: true });
    expect(stopped(e)).toBe(false);
    e.stopPropagation();
    e.preventDefault();
    expect(stopped(e)).toBe(true);
    expect(prevented(e)).toBe(true);
    expect(persist()).toBeUndefined();
  });
});

describe('React onChange listeners', () => {
  function mount(handler: (e: Event) => void) {
    const form = document.body.appendChild(document.createElement('form'));
    const input = form.appendChild(document.createElement('input'));
    const box = form.appendChild(document.createElement('input'));
    box.type = 'checkbox';
    createRoot(() => {
      const listeners = change(handler);
      for (const k in listeners) form.addEventListener(k.slice(3), listeners[k] as EventListener, true);
    });
    return { form, input, box };
  }

  it('fires once per changed value for text and checkboxes, and ignores events that do not bubble', () => {
    const seen: string[] = [];
    const { input, box } = mount((e) => seen.push((e.target as HTMLInputElement).type));
    input.value = 'a';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
    input.dispatchEvent(new Event('input', { bubbles: true }));
    box.click();
    box.dispatchEvent(new Event('click', { bubbles: false }));
    expect(seen).toEqual(['text', 'checkbox']);
  });

  it('reports a change a descendant stops from bubbling', () => {
    const seen: boolean[] = [];
    const { box } = mount((e) => seen.push((e.target as HTMLInputElement).checked));
    box.addEventListener('click', (e) => e.stopPropagation());
    box.click();
    expect(seen).toEqual([true]);
  });

  it('unbag turns an onChange getter into the same listeners', () => {
    const out = unbag({ onChange: () => () => {} });
    expect(out.onChange).toBeUndefined();
    expect(Object.keys(out).sort()).toEqual(['on:change', 'on:click', 'on:input', 'onChange']);
  });
});

describe('react-dom and Children helpers', () => {
  it('pair returns a tuple whose parts are getters', async () => {
    const { pair, isFn } = await import('@surgijs/core/internal');
    const [get, set] = createSignal(1);
    expect(typeof pair([get, set] as [() => unknown, unknown])).toBe('function');
    expect(isFn(() => 1)).toBe(true);
    expect(isFn(el('div', {}))).toBe(false);
  });

  it('Children.only accepts one element and flushSync flushes', async () => {
    const { Children, isValidElement, cloneElement } = await import('@surgijs/core/react');
    const { flushSync } = await import('@surgijs/core/react-dom');
    const e = el('div', { id: () => 'a' });
    expect(isValidElement(e)).toBe(true);
    expect(Children.only(() => e)).toBe(e);
    expect(() => Children.only(() => [e, e])).toThrow();
    expect(Children.count(() => [e, null, e])).toBe(2);
    expect(cloneElement(e, { id: 'b' }).props.id()).toBe('b');
    let ran = false;
    flushSync(() => (ran = true));
    expect(ran).toBe(true);
  });
});
