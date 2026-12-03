import { beforeEach, describe, expect, it } from 'vitest';
import { createContext, createRoot, createSignal, flush, useContext } from '@surgijs/core';
import { createComponent, el, insert } from '@surgijs/core/internal';
import { Counter, log, runs, type CounterProps } from './fixtures/hooks.react';

function mount(props: Record<string, () => unknown>) {
  const container = document.body.appendChild(document.createElement('div'));
  const dispose = createRoot((d) => {
    insert(container, createComponent(Counter, props as never));
    return d;
  });
  flush();
  const button = container.querySelector('button')!;
  const click = () => {
    button.click();
    flush();
  };
  return { container, button, click, dispose };
}

beforeEach(() => {
  log.length = 0;
  runs.body = 0;
  runs.hook = 0;
});

describe('React hooks compiled to signals', () => {
  it('keeps uncontrolled state in a signal: the component runs once and its nodes stay', () => {
    const { container, button, click } = mount({});
    expect(button.textContent).toBe('count: 0');
    const span = container.querySelector('span')!;
    click();
    click();
    expect(button.textContent).toBe('count: 2');
    expect(span.textContent).toBe('4');
    expect(button.getAttribute('data-doubled')).toBe('4');
    expect(container.querySelector('button')).toBe(button);
    expect(container.querySelector('span')).toBe(span);
    expect(runs).toEqual({ body: 1, hook: 1 });
  });

  it('starts from defaultValue and applies functional updates to the latest state', () => {
    const { button, click } = mount({ defaultValue: () => 5 });
    expect(button.textContent).toBe('count: 5');
    click();
    click();
    click();
    expect(button.textContent).toBe('count: 8');
  });

  it('follows a controlled value and reports changes without keeping its own', () => {
    const value = createSignal(1);
    const seen: number[] = [];
    const { container, button, click } = mount({ value: value[0], onChange: () => (n: number) => seen.push(n) });
    expect(button.textContent).toBe('count: 1');
    click();
    expect(seen).toEqual([2]);
    expect(button.textContent).toBe('count: 1');
    value[1](10);
    flush();
    expect(button.textContent).toBe('count: 10');
    click();
    expect(seen).toEqual([2, 11]);
    expect(container.querySelector('button')).toBe(button);
    expect(runs.body).toBe(1);
  });

  it('calls the latest callback after props change', () => {
    const onChange = createSignal<CounterProps['onChange']>(undefined);
    const calls: string[] = [];
    const { click } = mount({ onChange: onChange[0] });
    onChange[1](() => (n: number) => calls.push(`a${n}`));
    flush();
    click();
    onChange[1](() => (n: number) => calls.push(`b${n}`));
    flush();
    click();
    expect(calls).toEqual(['a1', 'b2']);
  });

  it('runs an effect when its dependencies change and cleans up before the next run and on dispose', () => {
    const { click, dispose } = mount({});
    expect(log).toEqual(['effect 0']);
    click();
    expect(log).toEqual(['effect 0', 'cleanup 0', 'effect 1']);
    dispose();
    expect(log).toEqual(['effect 0', 'cleanup 0', 'effect 1', 'cleanup 1']);
  });

  it('does not rerun an effect while its dependencies stay the same', () => {
    const label = createSignal('a');
    const { container } = mount({ label: label[0] });
    label[1]('b');
    flush();
    expect(container.querySelector('button')!.textContent).toBe('b: 0');
    expect(log).toEqual(['effect 0']);
  });
});

describe('runtime pieces the dialect relies on', () => {
  it('shows a provided value to what the children return lazily, in arrays and in nested functions', () => {
    const Theme = createContext('light');
    const Reader = () => () => useContext(Theme)();
    const host = document.createElement('div');
    createRoot(() =>
      insert(
        host,
        createComponent(Theme.Provider, { value: () => 'dark', children: (() => [() => () => el(Reader, {}), () => el(Reader, {})]) as never }),
      ),
    );
    flush();
    expect(host.textContent).toBe('darkdark');
  });

  it('runs the cleanup a ref callback returns when its owner is disposed', () => {
    const calls: string[] = [];
    const host = document.createElement('div');
    const dispose = createRoot((d) => {
      insert(host, el('i', { ref: () => () => calls.push('cleanup') }));
      return d;
    });
    flush();
    expect(calls).toEqual([]);
    dispose();
    expect(calls).toEqual(['cleanup']);
  });

  it('assigns a read-only property such as input.form as an attribute', () => {
    const host = document.createElement('div');
    createRoot(() => insert(host, el('input', { form: () => 'f1' })));
    expect(host.querySelector('input')!.getAttribute('form')).toBe('f1');
  });
});
