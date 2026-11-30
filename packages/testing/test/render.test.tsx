import { describe, expect, it, vi } from 'vitest';
import { createSignal, defineComponent, flush, onCleanup, Show, useState, type ReactiveProps } from '@surgijs/core';
import { cleanup, fireEvent, installDomStubs, render, settle } from '../src/index';

const Counter = (props: ReactiveProps<{ label?: string }>) => {
  const [count, setCount] = useState(0);
  return (
    <div>
      <b>{props.label}</b>
      <button onClick={() => setCount((n) => n + 1)}>Add</button>
      <i>{count}</i>
    </div>
  );
};
const TestCounter = defineComponent('test-counter', Counter, { label: String });

describe('render', () => {
  it('mounts a tag with props set before it connects', () => {
    const view = render('test-counter', { props: { label: 'Hits' } });
    expect(view.element).toBeInstanceOf(TestCounter);
    expect(view.container.parentNode).toBe(document.body);
    expect(view.query('b')!.textContent).toBe('Hits');
    expect(view.text()).toBe('HitsAdd0');
  });

  it('turns props the element lacks into attributes', () => {
    const view = render('section', { props: { 'data-id': 7, hidden: true, 'data-off': false, 'data-none': null } });
    expect(view.element.outerHTML).toBe('<section data-id="7" hidden=""></section>');
  });

  it('mounts HTML, nodes and functions', () => {
    expect(render('<p>a</p><p>b</p>').queryAll('p')).toHaveLength(2);
    expect(render(document.createElement('hr')).element.localName).toBe('hr');
    expect(render(() => <span>jsx</span>).text()).toBe('jsx');
  });

  it('mounts JSX into a given container and leaves the container in place', () => {
    const container = document.body.appendChild(document.createElement('main'));
    const view = render(<Counter label="L" />, { container });
    expect(container.querySelector('b')!.textContent).toBe('L');
    view.unmount();
    expect(container.isConnected).toBe(true);
    expect(container.childNodes).toHaveLength(0);
    container.remove();
  });

  it('finds elements inside nested shadow roots', () => {
    const view = render('test-counter');
    expect(view.get('button').textContent).toBe('Add');
    expect(view.queryAll('button, i')).toHaveLength(2);
    expect(view.query('table')).toBeNull();
    expect(() => view.get('table')).toThrow('No element matches "table".');
  });

  it('unmounts one view or all of them', () => {
    const a = render('<a></a>');
    render('<b></b>');
    a.unmount();
    a.unmount();
    expect(document.body.querySelectorAll('a')).toHaveLength(0);
    expect(document.body.querySelectorAll('b')).toHaveLength(1);
    cleanup();
    expect(document.body.children).toHaveLength(0);
  });

  it('mounts a getter returned by a function view and follows its changes', () => {
    const [shown, setShown] = createSignal(false);
    const builds = vi.fn();
    const view = render(() => {
      builds();
      return <Show when={shown()}>{() => <p>shown</p>}</Show>;
    });
    expect(view.query('p')).toBeNull();
    setShown(true);
    flush();
    expect(view.query('p')).not.toBeNull();
    setShown(false);
    flush();
    expect(view.query('p')).toBeNull();
    expect(builds).toHaveBeenCalledOnce();
    view.unmount();
    expect(document.body.querySelectorAll('p')).toHaveLength(0);
  });

  it('disposes the owner of a function view on unmount', () => {
    const onDispose = vi.fn();
    const view = render(() => {
      onCleanup(onDispose);
      return document.createElement('p');
    });
    expect(onDispose).not.toHaveBeenCalled();
    view.unmount();
    expect(onDispose).toHaveBeenCalledOnce();
  });
});

describe('render failures and fragments', () => {
  it('moves the children of a fragment and removes them on unmount', () => {
    const container = document.body.appendChild(document.createElement('main'));
    const fragment = document.createDocumentFragment();
    fragment.append(document.createElement('i'), document.createElement('u'));
    const view = render(fragment, { container });
    expect(container.children).toHaveLength(2);
    view.unmount();
    expect(container.childNodes).toHaveLength(0);
    container.remove();
  });

  it('disposes and removes a view whose setup throws, then rethrows', () => {
    const before = document.body.children.length;
    const onDispose = vi.fn();
    expect(() =>
      render(() => {
        onCleanup(onDispose);
        throw new Error('boom');
      }),
    ).toThrow('boom');
    expect(onDispose).toHaveBeenCalledOnce();
    expect(document.body.children.length).toBe(before);
  });

  it('keeps unmounting the other views when one teardown throws', () => {
    const first = render('<a></a>');
    const bad = render(() => {
      onCleanup(() => {
        throw new Error('cleanup failed');
      });
      return document.createElement('b');
    });
    render('<c></c>');
    expect(() => cleanup()).toThrow('cleanup failed');
    expect(document.body.querySelectorAll('a, b, c')).toHaveLength(0);
    expect(() => first.unmount()).not.toThrow();
    expect(() => bad.unmount()).not.toThrow();
  });
});

describe('fireEvent', () => {
  it('flushes after a click so the DOM is current', () => {
    const view = render('test-counter');
    const button = view.get('button');
    expect(fireEvent.click(button)).toBe(true);
    fireEvent(button, 'click');
    expect(view.get('i').textContent).toBe('2');
  });

  it('reports preventDefault', () => {
    const el = document.createElement('a');
    el.addEventListener('click', (e) => e.preventDefault());
    expect(fireEvent.click(el)).toBe(false);
  });

  it('crosses shadow roots and delivers typed events', () => {
    const view = render('test-counter');
    const seen: string[] = [];
    document.body.addEventListener('keydown', (e) => seen.push(`${e.constructor.name}:${(e as KeyboardEvent).key}`), { once: true });
    fireEvent.keyDown(view.get('button'), 'Enter');
    expect(seen).toEqual(['KeyboardEvent:Enter']);
  });

  it('carries detail on custom events', () => {
    const el = document.createElement('div');
    const seen: unknown[] = [];
    el.addEventListener('s-change', (e) => seen.push((e as CustomEvent).detail));
    fireEvent(el, 's-change', { detail: { value: 3 } });
    expect(seen).toEqual([{ value: 3 }]);
  });

  it('sets the value of a control before input and change', () => {
    const view = render('<input><input type="checkbox"><select><option>a</option><option>b</option></select>');
    const [text, check] = view.queryAll<HTMLInputElement>('input');
    const select = view.get<HTMLSelectElement>('select');
    const log: string[] = [];
    view.container.addEventListener('input', (e) => log.push(`input:${(e.target as HTMLInputElement).value}`));
    view.container.addEventListener('change', (e) => log.push(`change:${(e.target as HTMLInputElement).checked ?? (e.target as HTMLSelectElement).value}`));
    fireEvent.input(text!, 'hi');
    fireEvent.change(check!, true);
    fireEvent.change(select, 'b');
    expect(text!.value).toBe('hi');
    expect(select.value).toBe('b');
    expect(log).toEqual(['input:hi', 'change:true', 'change:b']);
  });

  it('does not bubble focus', () => {
    const outer = document.createElement('div');
    const inner = outer.appendChild(document.createElement('button'));
    const spy = vi.fn();
    outer.addEventListener('focus', spy);
    fireEvent.focus(inner);
    expect(spy).not.toHaveBeenCalled();
  });
});

describe('settle', () => {
  it('runs effects queued by effects', async () => {
    const view = render('test-counter');
    (view.get('button') as HTMLElement).click();
    await settle();
    expect(view.get('i').textContent).toBe('1');
  });
});

describe('installDomStubs', () => {
  it('gives elements working internals, and restores what it replaced', () => {
    const proto = HTMLElement.prototype as unknown as { attachInternals?: unknown };
    const before = proto.attachInternals;
    const restore = installDomStubs({ force: true });
    const form = document.body.appendChild(document.createElement('form'));
    const host = form.appendChild(document.createElement('div'));
    const internals = host.attachInternals() as unknown as { form: unknown; value: unknown; flags: unknown; message: string; states: Set<string> };
    host.attachInternals().setFormValue('v');
    internals.states.add('open');
    expect(internals.form).toBe(form);
    expect(typeof globalThis.matchMedia('(min-width: 1px)').matches).toBe('boolean');
    expect(new ResizeObserver(() => {}).observe).toBeTypeOf('function');
    restore();
    expect(proto.attachInternals).toBe(before);
    form.remove();
  });

  it('restores a property another installation replaced', () => {
    const proto = HTMLElement.prototype as unknown as { scrollIntoView?: unknown };
    const original = proto.scrollIntoView;
    const first = installDomStubs({ force: true });
    const mine = proto.scrollIntoView;
    const second = installDomStubs({ force: true });
    const replaced = proto.scrollIntoView;
    first();
    expect(proto.scrollIntoView).toBe(replaced);
    second();
    expect(proto.scrollIntoView).toBe(original);
    expect(mine).not.toBe(replaced);
  });

  it('leaves existing APIs alone', () => {
    const marker = vi.fn();
    const proto = HTMLElement.prototype as unknown as { attachInternals: unknown };
    const original = proto.attachInternals;
    proto.attachInternals = marker;
    const restore = installDomStubs();
    expect(proto.attachInternals).toBe(marker);
    restore();
    proto.attachInternals = original;
  });
});
