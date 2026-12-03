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
    expect(out).toContain('_$bind(_el$2, tone, _s$3)');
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
    expect(out).toContain('_$bind(_el$2, double, _s$3)');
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
});
