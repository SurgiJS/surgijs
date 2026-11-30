import { describe, expect, it } from 'vitest';
import { toOriginal, unwrapGetterReads } from '../src/values.ts';

const unwrap = (code: string): string => unwrapGetterReads(code).code;

describe('unwrapGetterReads', () => {
  it('reads signal and memo getters as values', () => {
    expect(unwrap('const [count, setCount] = useState(0); const d = createMemo(() => count * 2); f(count, d);')).toBe(
      'const [count, setCount] = useState(0); const d = createMemo(() => count() * 2); f(count(), d());',
    );
  });

  it('reads the state of useReducer as a getter, not dispatch', () => {
    expect(unwrap('const [s, dispatch] = useReducer(r, 0); f(s, dispatch);')).toBe(
      'const [s, dispatch] = useReducer(r, 0); f(s(), dispatch);',
    );
  });

  it.each(['useState', 'useReducer', 'createSignal'])('rejects destructuring the getter returned by %s', (fn) => {
    expect(() => unwrapGetterReads(`const x = 1;\nconst [{ count }, set] = ${fn}(init);`, 'a.tsx')).toThrow(/a\.tsx:2: .*cannot destructure/);
    expect(() => unwrap(`const [[a], set] = ${fn}(init);`)).toThrow(/cannot destructure/);
    expect(() => unwrap(`const [{ a } = {}, set] = ${fn}(init);`)).toThrow(/cannot destructure/);
  });

  it.each(['useMemo', 'createMemo', 'useContext'])('rejects destructuring the getter returned by %s', (fn) => {
    expect(() => unwrapGetterReads(`const x = 1;\nconst { user } = ${fn}(Ctx);`, 'a.tsx')).toThrow(/a\.tsx:2: .*returns a getter.*cannot destructure/);
    expect(() => unwrap(`const [a, b] = ${fn}(Ctx);`)).toThrow(/cannot destructure/);
    expect(() => unwrap(`const { a = 1 } = ${fn}(() => ({}));`)).toThrow(/cannot destructure/);
  });

  it('rejects destructuring a getter in a loop initializer', () => {
    expect(() => unwrap('for (const { user } = useContext(Ctx); user;) {}')).toThrow(/cannot destructure/);
    expect(unwrap('for (const ctx = useContext(Ctx); ctx();) {}')).toBe('for (const ctx = useContext(Ctx); ctx();) {}');
  });

  it('keeps a rest binding of the tuple', () => {
    expect(unwrap('const [...tuple] = useState(0); tuple[0]();')).toBe('const [...tuple] = useState(0); tuple[0]();');
  });

  it('keeps explicit calls and declarations', () => {
    expect(unwrap('const [a] = createSignal(1); a(); const o = { a: 1 }; o.a;')).toBe(
      'const [a] = createSignal(1); a(); const o = { a: 1 }; o.a;',
    );
  });

  it('expands shorthand properties', () => {
    expect(unwrap('const [a] = useState(1); const o = { a };')).toBe('const [a] = useState(1); const o = { a: a() };');
  });

  it('reports each shorthand property it expands', () => {
    const code = 'const [a] = useState(1);\nconst o = { a, b: a, c: a() };';
    const { shorthand } = unwrapGetterReads(code);
    expect(shorthand).toEqual([{ name: 'a', pos: code.indexOf('{ a,') + 2 }]);
    expect(unwrapGetterReads('const [a] = useState(1); const o = { a: a() };').shorthand).toEqual([]);
  });

  it('reads props destructured from ReactiveProps', () => {
    const code = `const C = (props: ReactiveProps<P>) => { const { title, step } = props; return title ?? props.label + step(); };`;
    expect(unwrap(code)).toBe(
      `const C = (props: ReactiveProps<P>) => { const { title, step } = props; return title() ?? props.label() + step(); };`,
    );
    expect(unwrap('const C = ({ title }: ReactiveProps<P>) => `${title}`;')).toBe('const C = ({ title }: ReactiveProps<P>) => `${title()}`;');
  });

  it('treats the render function of defineComponent as a props bag', () => {
    expect(unwrap("defineComponent('x-a', (props) => props.a);")).toBe("defineComponent('x-a', (props) => props.a());");
  });

  it('calls getters that receive arguments', () => {
    expect(unwrap('const C = (props: ReactiveProps<P>) => { const { onPick } = props; onPick(1); props.render(2); };')).toBe(
      'const C = (props: ReactiveProps<P>) => { const { onPick } = props; onPick()(1); props.render()(2); };',
    );
  });

  it('respects shadowing', () => {
    expect(unwrap('const [a] = useState(1); function f(a) { return a; } const g = () => { const a = 2; return a; }; a;')).toBe(
      'const [a] = useState(1); function f(a) { return a; } const g = () => { const a = 2; return a; }; a();',
    );
  });

  it('leaves JSX names and namespaced attributes alone', () => {
    expect(unwrap('const href = createMemo(() => "#a"); const el = <use xlink:href={href} href={href} />;')).toBe(
      'const href = createMemo(() => "#a"); const el = <use xlink:href={href()} href={href()} />;',
    );
  });

  it('records textual signals', () => {
    const r = unwrapGetterReads('const [a] = useState(0); const [b] = useState<string>(x); const [c] = useState(obj);');
    expect([...r.textual]).toEqual(['a', 'b']);
  });

  it('maps positions back through inserts', () => {
    const r = unwrapGetterReads('const [a] = useState(0);\nf(a, a);');
    expect(r.code).toBe('const [a] = useState(0);\nf(a(), a());');
    const second = r.code.lastIndexOf('a()');
    expect(toOriginal(second, r.inserts)).toBe('const [a] = useState(0);\nf(a, '.length);
    expect(toOriginal(r.code.length, r.inserts)).toBe('const [a] = useState(0);\nf(a, a);'.length);
  });
});
