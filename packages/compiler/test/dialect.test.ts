import { describe, expect, it } from 'vitest';
import { compile } from '../src/index.ts';

const react = (code: string): string => compile(code, { filename: 'test.tsx', dialect: 'react' }).code;

describe('dialect: react', () => {
  it('leaves files without components alone', () => {
    const code = 'export const sum = (a: number, b: number) => a + b;\n';
    expect(compile(code, { filename: 'a.ts', dialect: 'react' })).toEqual({ code, changed: false, warnings: [] });
  });

  it('turns destructured props into getters with defaults and a rest bag', () => {
    const out = react(`
      export const Badge = ({ tone = 'info', label, ...rest }: Props) => <span data-tone={tone} {...rest}>{label}</span>;
    `);
    expect(out).toContain('$prop(');
    expect(out).toMatch(/tone = \$prop\(\$props, "tone", \(\) => \('info'\)\)/);
    expect(out).toContain('$rest($props, ["tone","label"])');
    expect(out).toContain('_$bind(_el$2, () => $str(tone()), _s$3)');
    expect(out).toContain('_$insert(_el$2, label)');
    expect(out).toContain('_$spread(_el$2, $unbag(rest))');
    expect(out).toContain('import { prop as $prop, rest as $rest');
  });

  it('reads props of a bag through optional getter calls and hands ref to the element as is', () => {
    const out = react(`
      const Box = React.forwardRef((props, forwardedRef) => <div ref={forwardedRef} title={props.title} />);
    `);
    expect(out).toContain('props.title?.()');
    expect(out).toContain('_$use(forwardedRef, _el$2)');
  });

  it('memoizes a constant that reads props', () => {
    const out = react(`
      function Box({ size }) {
        const double = size * 2;
        const label = useLabel();
        return <div data-size={double} title={label} />;
      }
    `);
    expect(out).toContain('const double = $memo(() => (size() * 2))');
    expect(out).toContain('const label = useLabel()');
    expect(out).toContain('_$bind(_el$2, () => $str(double()), _s$3)');
  });

  it('renders a constant tag through dyn', () => {
    const out = react(`
      const Box = ({ asChild, ...rest }) => {
        const Comp = asChild ? Slot : 'div';
        return <Comp {...rest} />;
      };
    `);
    expect(out).toContain('const Comp = $dyn(() => (asChild() ? Slot : \'div\'))');
  });

  it('spreads getters onto components and unpacks bags for elements', () => {
    const out = react(`
      function Row({ items, ...rest }) {
        const [extra] = useState({});
        return <><Cell {...extra} /><Cell {...{ a: 1 }} /><li {...rest} /></>;
      }
    `);
    expect(out).toContain('...$lazy(extra)');
    expect(out).toContain('...$thunks({ a: 1 })');
    expect(out).toContain('$unbag(rest)');
  });

  it('makes the only element child of a component an element descriptor', () => {
    const out = react(`const view = () => <Button asChild><a href="/x" /></Button>;`);
    expect(out).toContain('children: () => _$el("a", { href: () => "/x" })');
    expect(out).toContain('import { el as _$el');
  });

  it('reads typeof children === "function" through isFn', () => {
    const out = react(`
      import * as React from 'react';
      function Box({ children }) { return typeof children === 'function' ? children(1) : children; }
    `);
    expect(out).toContain('$isFn');
    expect(out).not.toContain("typeof");
  });

  it('rewrites react-dom imports to the core module', () => {
    const out = react(`import { createPortal } from 'react-dom'; export const p = createPortal;`);
    expect(out).toContain('@surgijs/core/react-dom');
  });

  it('keeps several children and control flow as they are', () => {
    const out = react(`const view = () => <><Button><a /><b /></Button><Show when={x}><a /></Show></>;`);
    expect(out).not.toContain('_$el(');
  });

  it('keeps an element child that spreads a bag a bag of getters', () => {
    const out = react(`
      const Wrap = forwardRef((props, ref) => <Slot><a {...props} ref={ref} /></Slot>);
    `);
    expect(out).toContain('_$el("a", { ...props, ref: ref })');
  });

  it('turns a reassigned prop into a constant getter', () => {
    const out = react(`
      function Unwrap({ children }) {
        children = unwrap(children);
        return <div>{children}</div>;
      }
    `);
    expect(out).toContain('children = $box(unwrap(children()))');
  });

  it('rejects patterns it cannot lower', () => {
    expect(() => react('const A = ({ a: { b } }) => <i>{b}</i>;')).toThrow(SyntaxError);
  });

  describe('hooks', () => {
    const header = "import * as React from 'react';\n";
    const run = (code: string) => compile(header + code, { filename: 'test.tsx', dialect: 'react' });

    it('imports React from the runtime entry that has the hooks as signals', () => {
      const out = react(`import * as React from 'react';\nimport { useState } from 'react';\nconst A = () => <i />;`);
      expect(out).toContain('import * as React from "@surgijs/core/react"');
      expect(out).toContain('import { useState } from "@surgijs/core/react"');
    });

    it('passes hook arguments as getters and reads a custom hook result through its parts', () => {
      const out = run(`
        function useTwice({ n, label = 'x' }) { return [n * 2, label]; }
        const A = ({ n }) => { const [twice, label] = useTwice({ n, label: 'y' }); return <i title={label}>{twice}</i>; };
      `);
      expect(out.code).toContain('function useTwice($a0 /*arg*/ = $none)');
      expect(out.code).toContain('n = $field($a0, "n")');
      expect(out.code).toContain('label = $field($a0, "label", () => (\'x\'))');
      expect(out.code).toContain('return $tup([');
      expect(out.code).toContain('useTwice($bag({ n, label: () => (\'y\') }))');
      expect(out.code).toMatch(/twice = \$field\(\$h\d+, 0\)/);
    });

    it('turns useCallback into the function itself and effect dependencies into a tracked thunk', () => {
      const out = run(`
        const A = ({ a }) => {
          const f = React.useCallback((x) => x + a, [a]);
          React.useEffect(() => { f(1); }, [a]);
          return <i />;
        };
      `);
      expect(out.code).toContain('const f = (x) => x + a()');
      expect(out.code).toContain('() => ([a()])');
    });

    it('lets a cleanup see the values of the run that registered it', () => {
      const out = run(`
        const A = ({ a }) => {
          React.useEffect(() => { const id = a; return () => { use(a, id); }; }, [a]);
          return <i />;
        };
      `);
      expect(out.code).toContain('const a$e = a();');
      expect(out.code).toContain('use(a$e, id)');
    });

    it('writes boolean aria and data attributes as text and React onChange as listeners', () => {
      const out = run(`const A = ({ on }) => <input aria-checked={on} data-on={on} onChange={(e) => e.isDefaultPrevented()} />;`);
      expect(out.code).toContain('$str(on())');
      expect(out.code).toContain('$onChange((e) => $prevented(e))');
    });

    it('calls a hook picked from React by a computed key like React does', () => {
      const out = run(`const useReactId = (React as any)[' useId '.trim()] || (() => undefined);\nfunction useX() { return useReactId(); }`);
      expect(out.code).toContain('return () => (useReactId())');
    });

    it('renders the argument of render() as an element descriptor inside the root the call creates', () => {
      expect(react(`const t = () => render(<App a={1} />);`)).toContain('render(/*el*/_$el(App, { a: () => (1) }))');
    });

    it('reports what it cannot support and keeps compiling', () => {
      const out = run(`
        import { useTransition } from 'react';
        const A = ({ ok }) => {
          if (ok) return null;
          const [p] = React.useTransition();
          return <i />;
        };
      `);
      const messages = out.warnings.map((w) => w.message);
      expect(messages.some((m) => m.includes('early return'))).toBe(true);
      expect(messages.some((m) => m.includes('useTransition'))).toBe(true);
    });

    it('rejects a hook result pattern it cannot lower', () => {
      expect(() => react('function useX() { return {}; }\nconst A = () => { const { a: { b } } = useX(); return <i>{b}</i>; };')).toThrow(SyntaxError);
    });
  });
});

describe('render props', () => {
  it('reads the destructured argument of a render prop through fields of a live argument', () => {
    const out = react(`
      const view = () => <Box render={({ open }) => <><A />{open && <B />}</>} />;
    `);
    expect(out).toContain('$renderArg($a0)');
    expect(out).toContain('$field($d0, "open")');
    expect(out).toContain('_$memo(() => open() &&');
  });

  it('hands a memoized object to a prop function as a live object', () => {
    const out = react(`
      function Root({ render, a }) {
        const ctx = { a, b: 1 };
        return <div>{render(ctx)}</div>;
      }
    `);
    expect(out).toContain('$live(ctx)');
  });

  it('leaves event handlers with destructured events alone', () => {
    const out = react(`const view = () => <Button onClick={({ target }) => target} />;`);
    expect(out).not.toContain('$renderArg');
  });
});
