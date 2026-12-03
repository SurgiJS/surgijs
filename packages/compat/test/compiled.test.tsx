import { afterEach, expect, it } from 'vitest';
import { act, useState } from '../src/index.ts';
import { createPortal } from '../src/dom.ts';
import { cleanup, render } from './helpers.ts';

afterEach(cleanup);

it('renders static subtrees from templates and keeps them across updates', () => {
  let set!: (n: number) => void;
  function Card() {
    const [n, setN] = useState(0);
    set = setN;
    return (
      <section data-count={n}>
        <header className="title">
          <b>Title</b> &amp; <i>more</i>
        </header>
        <svg viewBox="0 0 10 10" fillRule="evenodd">
          <path d="M0 0L10 10" strokeWidth={2} />
          <circle cx="5" cy="5" r="1" />
        </svg>
        <p>{n}</p>
      </section>
    );
  }
  const { container } = render(<Card />);
  expect(container.innerHTML).toBe(
    '<section data-count="0"><header class="title"><b>Title</b> &amp; <i>more</i></header>' +
      '<svg viewBox="0 0 10 10" fill-rule="evenodd"><path d="M0 0L10 10" stroke-width="2"></path><circle cx="5" cy="5" r="1"></circle></svg>' +
      '<p>0</p></section>',
  );
  const header = container.querySelector('header');
  expect(container.querySelector('path')?.namespaceURI).toBe('http://www.w3.org/2000/svg');
  act(() => set(1));
  expect(container.querySelector('header')).toBe(header);
  expect(container.querySelector('p')?.textContent).toBe('1');
});

it('dispatches events from inside a template and bubbles them through portals', () => {
  const log: string[] = [];
  const target = document.body.appendChild(document.createElement('div'));
  render(
    <div onClick={() => log.push('outer')}>
      {createPortal(
        <button onClick={() => log.push('button')}>
          <span>
            <b>press</b>
          </span>
        </button>,
        target,
      )}
    </div>,
  );
  act(() => target.querySelector('b')!.click());
  expect(log).toEqual(['button', 'outer']);
  target.remove();
});

it('fires onChange for controlled inputs and restores the controlled value', () => {
  const values: string[] = [];
  function Input() {
    const [value, setValue] = useState('a');
    return (
      <input
        value={value}
        onChange={(e: any) => {
          values.push(e.target.value);
          setValue(e.target.value.toUpperCase());
        }}
      />
    );
  }
  const { container } = render(<Input />);
  const input = container.querySelector('input')!;
  // Writes through the prototype setter, as testing-library does: an assignment to `input.value`
  // updates the value tracker, and React fires no onChange for it.
  const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
  act(() => {
    setValue.call(input, 'ab');
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
  expect(values).toEqual(['ab']);
  expect(input.value).toBe('AB');
});
