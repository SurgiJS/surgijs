import { forEachChild, parse, type FunctionNode, type Node } from './ast.ts';
import type { JSXElement, ObjectPattern, VariableDeclaration } from 'oxc-parser';

/** Marks a component's props parameter for the getter analysis. */
export const BAG_MARK = '/*bag*/';

/** Runtime helpers the lowered code calls; `compile` imports the ones that appear. */
export const DIALECT_HELPERS: Readonly<Record<string, string>> = {
  $prop: 'prop',
  $rest: 'rest',
  $memo: 'memo',
  $dyn: 'dyn',
  $lazy: 'lazy',
  $thunks: 'thunks',
  $unbag: 'unbag',
  $box: 'box',
};

const BUILTIN_TAGS = new Set(['For', 'Show', 'Switch', 'Match', 'ErrorBoundary', 'Portal']);

const jsxName = (n: JSXElement['openingElement']['name']): string =>
  n.type === 'JSXIdentifier' ? n.name : n.type === 'JSXMemberExpression' ? `${jsxName(n.object)}.${n.property.name}` : `${n.namespace.name}:${n.name.name}`;

/**
 * The element that is the only child of a component element. In the dialect it becomes an element
 * descriptor, so a component such as Radix's `Slot` can read its type and props and render it with
 * more props. Control-flow components and providers keep their children as they are.
 */
export function descriptorChild(node: JSXElement): JSXElement | null {
  const tag = jsxName(node.openingElement.name);
  if (!/^[A-Z]/.test(tag) && !tag.includes('.')) return null;
  const short = tag.split('.').pop()!;
  if (BUILTIN_TAGS.has(tag) || short === 'Provider') return null;
  let only: JSXElement | null = null;
  for (const c of node.children) {
    if (c.type === 'JSXText' && /^\s*$/.test(c.value) && c.value.includes('\n')) continue;
    if (c.type !== 'JSXElement' || only) return null;
    only = c;
  }
  return only;
}

interface Edit {
  start: number;
  end: number;
  text: string;
}

const isFunctionLike = (n: Node): n is FunctionNode =>
  n.type === 'FunctionDeclaration' || n.type === 'FunctionExpression' || n.type === 'ArrowFunctionExpression';

const isCapitalized = (name: string): boolean => /^[A-Z]/.test(name);

const wrapperName = (call: Node): string | null => {
  if (call.type !== 'CallExpression') return null;
  const c = call.callee;
  if (c.type === 'Identifier') return c.name;
  if (c.type === 'MemberExpression' && !c.computed && c.property.type === 'Identifier') return c.property.name;
  return null;
};

const WRAPPERS = new Set(['forwardRef', 'memo']);

/**
 * Rewrites the shape of React components so that their props are a bag of getters:
 * `({ a, b = 1, ...rest })` and `const { a, b = 1, ...rest } = props` become reads through
 * `$prop` and `$rest`, and the props parameter is marked for `unwrapGetterReads`.
 * Components are the callbacks of `forwardRef`/`memo` and functions bound to a capitalized name.
 */
export function lowerReactComponents(code: string, filename: string): { code: string; changed: boolean } {
  const program = parse(filename, code);
  const components = new Set<Node>();
  const edits: Edit[] = [];

  const line = (n: Node): number => code.slice(0, n.start).split('\n').length;
  const fail = (n: Node, why: string): never => {
    throw new SyntaxError(`${filename}:${line(n)}: ${why}`);
  };

  const mark = (visitor: Node, parent: Node | undefined): void => {
    if (visitor.type === 'VariableDeclarator' && visitor.id.type === 'Identifier' && isCapitalized(visitor.id.name) && visitor.init) {
      let init: Node = visitor.init;
      while (init.type === 'ParenthesizedExpression' || init.type === 'TSAsExpression') init = init.expression;
      if (isFunctionLike(init)) components.add(init);
    } else if (visitor.type === 'FunctionDeclaration' && visitor.id && isCapitalized(visitor.id.name)) components.add(visitor);
    else if (visitor.type === 'CallExpression' && WRAPPERS.has(wrapperName(visitor) ?? '')) {
      const a = visitor.arguments[0];
      if (a && isFunctionLike(a)) components.add(a);
    }
    void parent;
  };

  /** `const { a, b: c = d, ...rest } = bag` as declarators of getters. */
  const lowerPattern = (pattern: ObjectPattern, bag: string): string[] => {
    const keys: string[] = [];
    const out: string[] = [];
    for (const p of pattern.properties) {
      if (p.type === 'RestElement') {
        if (p.argument.type !== 'Identifier') fail(p, 'A rest element of props must bind a name.');
        else out.push(`${p.argument.name} = $rest(${bag}, ${JSON.stringify(keys)})`);
        continue;
      }
      if (p.computed) fail(p, 'A computed key cannot be lowered to a prop getter.');
      const key = p.key.type === 'Identifier' ? p.key.name : p.key.type === 'Literal' && typeof p.key.value === 'string' ? p.key.value : null;
      if (key === null) {
        fail(p, 'Unsupported key in a props pattern.');
        continue;
      }
      keys.push(key);
      const v = p.value;
      if (v.type === 'Identifier') out.push(`${v.name} = $prop(${bag}, ${JSON.stringify(key)})`);
      else if (v.type === 'AssignmentPattern' && v.left.type === 'Identifier')
        out.push(`${v.left.name} = $prop(${bag}, ${JSON.stringify(key)}, () => (${code.slice(v.right.start, v.right.end)}))`);
      else fail(p, 'A nested pattern in props cannot be lowered. Bind the prop to a name and destructure it in the body.');
    }
    return out;
  };

  const patternText = (p: ObjectPattern): string => code.slice(p.start, p.typeAnnotation ? p.typeAnnotation.start : p.end);

  const newlines = (from: number, to: number): string => '\n'.repeat((code.slice(from, to).match(/\n/g) ?? []).length);

  const lowerComponent = (fn: FunctionNode): void => {
    const p0 = fn.params[0];
    if (!p0 || !fn.body) return;
    let bag: string;
    let leading = '';
    if (p0.type === 'Identifier') {
      bag = p0.name;
      edits.push({ start: p0.start, end: p0.end, text: `${bag} ${BAG_MARK}` });
    } else if (p0.type === 'ObjectPattern') {
      bag = '$props';
      const decls = lowerPattern(p0, bag);
      if (decls.length) leading = `const ${decls.join(', ')};`;
      edits.push({ start: p0.start, end: p0.end, text: `${bag} ${BAG_MARK}${newlines(p0.start, p0.end)}` });
    } else return;

    const body = fn.body;
    if (body.type === 'BlockStatement') {
      if (leading) edits.push({ start: body.start + 1, end: body.start + 1, text: ` ${leading}` });
      for (const st of body.body) lowerDeclaration(st, bag);
    } else if (leading) {
      edits.push({ start: body.start, end: body.start, text: `{ ${leading} return (` });
      edits.push({ start: body.end, end: body.end, text: '); }' });
    }
  };

  const lowerDeclaration = (st: Node, bag: string): void => {
    if (st.type !== 'VariableDeclaration') return;
    const d: VariableDeclaration = st;
    const lowered = d.declarations.some((x) => x.id.type === 'ObjectPattern' && x.init?.type === 'Identifier' && x.init.name === bag);
    if (!lowered) return;
    const parts: string[] = [];
    for (const x of d.declarations) {
      if (x.id.type === 'ObjectPattern' && x.init?.type === 'Identifier' && x.init.name === bag) parts.push(...lowerPattern(x.id, bag));
      else parts.push(code.slice(x.start, x.end));
    }
    if (parts.length) edits.push({ start: d.start, end: d.end, text: `${d.kind} ${parts.join(', ')};${newlines(d.start, d.end)}` });
    else edits.push({ start: d.start, end: d.end, text: newlines(d.start, d.end) });
  };

  const walk = (n: Node, parent: Node | undefined): void => {
    mark(n, parent);
    if (isFunctionLike(n) && components.has(n)) lowerComponent(n);
    forEachChild(n, (c) => walk(c, n));
  };
  walk(program, undefined);

  if (!edits.length) return { code, changed: false };
  edits.sort((a, b) => b.start - a.start || b.end - a.end);
  let out = code;
  for (const e of edits) out = out.slice(0, e.start) + e.text + out.slice(e.end);
  return { code: out, changed: true };
}
