import { parseSync } from 'oxc-parser';
import { describe, expect, it } from 'vitest';
import { compile } from '../src/index.ts';
import { reactAttributeName } from '../src/react.ts';

const react = (code: string, templates = false): string =>
  compile(code, { filename: 'test.tsx', target: 'react', templates, sourceMap: false }).code;

describe('target: react', () => {
  it('emits automatic-runtime calls from <moduleName>/jsx-runtime', () => {
    const out = react('const el = <Button kind="primary" onClick={go}>{label}</Button>;');
    expect(out).toContain('import { jsx as _$jsx } from "react/jsx-runtime";');
    expect(out).toContain('const el = _$jsx(Button, { kind: "primary", onClick: go, children: label });');
    expect(compile('const el = <A />;', { target: 'react', moduleName: '@surgijs/compat' }).code).toContain('from "@surgijs/compat/jsx-runtime"');
  });

  it('uses jsxs for several children and keeps text whitespace rules', () => {
    const out = react(`const el = <Row>
      hello {name}
      <b />
    </Row>;`);
    expect(out).toContain('_$jsxs(Row, { children: ["hello ", name, _el$1] })');
  });

  it('passes key as the third argument unless a spread precedes it', () => {
    expect(react('const a = <Item key={id} {...rest} />;')).toContain('_$jsx(Item, { ...rest }, id)');
    expect(react('const b = <Item {...rest} key={id} />;')).toContain('_$jsx(Item, { ...rest, key: id })');
  });

  it('keeps member, namespaced and hyphenated names, and decodes entities', () => {
    const out = react('const el = <Foo.Bar data-x="a &amp; b" xlink:href="#i" aria-hidden>{"q"}</Foo.Bar>;');
    expect(out).toContain('_$jsx(Foo.Bar, { "data-x": "a & b", "xlink:href": "#i", "aria-hidden": true, children: "q" })');
  });

  it('compiles fragments and JSX nested in expressions', () => {
    const out = react('const el = <>{items.map((i) => <li key={i}>{i}</li>)}</>;');
    expect(out).toContain('_$jsx(_$Fragment, { children: items.map((i) => _$jsx("li", { children: i }, i)) })');
  });

  it('hoists host elements built from literals', () => {
    const out = react('function C({ open }) { return <div className={open ? "a" : "b"}><span className="icon">x</span></div>; }');
    expect(out).toContain('const _el$1 = /*#__PURE__*/ _$jsx("span", { className: "icon", children: "x" });');
    expect(out).toContain('return _$jsx("div", { className: open ? "a" : "b", children: _el$1 });');
  });

  it('does not hoist components, refs, spreads or dynamic values', () => {
    const out = react('const a = <Icon />; const b = <div ref={r} />; const c = <div {...p} />; const d = <div id={x} />;');
    expect(out).not.toContain('_el$');
  });

  it('turns static host subtrees inside host elements into templates', () => {
    const out = react(
      'const el = <section id={id}><header className="t"><b>Title</b> &amp; <i>x</i></header><svg viewBox="0 0 1 1"><path d="M0" fillRule="evenodd" /><circle r={1} /></svg></section>;',
      true,
    );
    expect(out).toContain(
      'const _st$1 = /*#__PURE__*/ _$staticElement("<header class=\\"t\\"><b>Title</b> &amp; <i>x</i></header>");',
    );
    expect(out).toContain(
      'const _st$2 = /*#__PURE__*/ _$staticElement("<svg viewBox=\\"0 0 1 1\\"><path d=\\"M0\\" fill-rule=\\"evenodd\\"></path><circle r=\\"1\\"></circle></svg>");',
    );
    expect(out).toContain('_$jsxs("section", { id: id, children: [_st$1, _st$2] })');
  });

  it('passes the SVG namespace for templates nested in SVG', () => {
    const out = react('const el = <svg className={c}><g><path d="a" /><path d="b" /></g></svg>;', true);
    expect(out).toContain('_$staticElement("<g><path d=\\"a\\"></path><path d=\\"b\\"></path></g>", 1)');
  });

  it('leaves subtrees a template cannot reproduce as elements', () => {
    const cases = [
      '<div id={x}><span>a{"b"}<i /></span></div>', // adjacent texts would merge into one node
      '<div id={x}><span style={{ color: "red" }}><b /><i /></span></div>', // style objects go through CSSOM
      '<div id={x}><label><input value="a" /><b /></label></div>', // form values are properties
      '<div id={x}><span onClick={f}><b /><i /></span></div>', // handlers
      '<div id={x}><p><b /><i /></p></div>', // the parser closes <p> around block content
      '<div id={x}><span tabIndex={1}><b /><i /></span></div>', // mixed-case HTML attributes
      '<Foo><span><b /><i /></span></Foo>', // children of components may be inspected
      '<div id={x}><span>a</span></div>', // one element is not worth a template
    ];
    for (const c of cases) expect(react(`const el = ${c};`, true), c).not.toContain('staticElement');
  });

  it('emits valid JavaScript for TypeScript input', () => {
    const out = react('const C = <T,>(p: Props<T>) => <Slot {...(p as any)} ref={p.ref!} />;');
    expect(() => parseSync('out.tsx', out)).not.toThrow();
    expect(parseSync('out.tsx', out).errors).toEqual([]);
  });

  it('returns files without JSX unchanged', () => {
    const code = 'export const a = 1 < 2;\n';
    expect(compile(code, { target: 'react' })).toEqual({ code, changed: false, warnings: [] });
  });

  it('maps React prop names to DOM attributes as React DOM does', () => {
    expect(reactAttributeName('className')).toBe('class');
    expect(reactAttributeName('htmlFor')).toBe('for');
    expect(reactAttributeName('strokeWidth')).toBe('stroke-width');
    expect(reactAttributeName('clipPathUnits')).toBe('clipPathUnits');
    expect(reactAttributeName('markerWidth')).toBe('markerWidth');
    expect(reactAttributeName('xlinkHref')).toBe('xlink:href');
    expect(reactAttributeName('viewBox')).toBe('viewBox');
  });
});
