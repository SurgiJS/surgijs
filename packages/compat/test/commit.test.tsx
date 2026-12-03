import { afterEach, expect, it } from 'vitest';
import { act, Component, createElement, forwardRef, Profiler, useEffect, useLayoutEffect, useState } from '../src/index.ts';
import { jsx } from '../src/jsx-runtime.ts';
import { cleanup, render } from './helpers.ts';

afterEach(cleanup);

it('runs effects in tree order when several subtrees update in one pass', () => {
  const log: string[] = [];
  const setters: Record<string, (n: number) => void> = {};
  function Leaf({ name }: { name: string }) {
    const [n, set] = useState(0);
    setters[name] = set;
    useLayoutEffect(() => {
      log.push(`layout ${name}${n}`);
    });
    useEffect(() => {
      log.push(`effect ${name}${n}`);
    });
    return <i>{n}</i>;
  }
  render(
    <div>
      <Leaf name="a" />
      <Leaf name="b" />
    </div>,
  );
  log.length = 0;
  act(() => {
    setters.b!(1);
    setters.a!(1);
  });
  expect(log).toEqual(['layout a1', 'layout b1', 'effect a1', 'effect b1']);
});

it('mounts nested components and fragments in document order, then inserts new children in place', () => {
  function Pair({ a, b }: { a: string; b: string }) {
    return (
      <>
        <i>{a}</i>
        {b}
      </>
    );
  }
  const List = ({ extra }: { extra?: boolean }) => (
    <ul>
      <li>1</li>
      <Pair a="2" b="3" />
      {extra && <Pair a="x" b="y" />}
      {[4, 5].map((n) => (
        <li key={n}>{n}</li>
      ))}
    </ul>
  );
  const { container, rerender } = render(<List />);
  expect(container.innerHTML).toBe('<ul><li>1</li><i>2</i>3<li>4</li><li>5</li></ul>');
  rerender(<List extra />);
  expect(container.innerHTML).toBe('<ul><li>1</li><i>2</i>3<i>x</i>y<li>4</li><li>5</li></ul>');
});

it('resolves defaultProps in createElement and for classes, not in jsx() for functions', () => {
  const Fn = forwardRef((props: { label?: string }, _ref) => <b>{props.label}</b>) as any;
  Fn.defaultProps = { label: 'default' };
  class Cls extends Component<{ label?: string }> {
    static defaultProps = { label: 'class default' };
    render() {
      return <i>{this.props.label}</i>;
    }
  }
  expect(createElement(Fn, null).props.label).toBe('default');
  expect(jsx(Fn, {}).props.label).toBeUndefined();
  const { container } = render(<Cls />);
  expect(container.textContent).toBe('class default');
});

it('calls Profiler onRender for commits inside its subtree only', () => {
  const commits: Record<string, string[]> = { a: [], b: [] };
  let bump!: () => void;
  function Counter() {
    const [n, set] = useState(0);
    bump = () => set(n + 1);
    return <span>{n}</span>;
  }
  render(
    <div>
      <Profiler id="a" onRender={(id, phase) => void commits[id]!.push(phase)}>
        <Counter />
      </Profiler>
      <Profiler id="b" onRender={(id, phase) => void commits[id]!.push(phase)}>
        <span>static</span>
      </Profiler>
    </div>,
  );
  expect(commits).toEqual({ a: ['mount'], b: ['mount'] });
  act(() => bump());
  expect(commits).toEqual({ a: ['mount', 'update'], b: ['mount'] });
});
