import { forEachChild, parse, type FunctionNode, type Node } from './ast.ts';
import type { ArrayPattern, JSXElement, ObjectPattern, VariableDeclaration } from 'oxc-parser';

/** Marks a component's props parameter for the getter analysis. */
export const BAG_MARK = '/*bag*/';
/** Marks a hook parameter that arrives as a getter. */
export const ARG_MARK = '/*arg*/';
/** Marks a hook's rest parameter, a list of getters. */
export const LIST_MARK = '/*list*/';

/** Precedes a JSX element that compiles to an element descriptor instead of rendering at once. */
export const ELEMENT_MARK = '/*el*/';

export const HOOK_NAME = /^use[A-Z0-9_]/;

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
  $bag: 'bag',
  $tup: 'tup',
  $none: 'none',
  $field: 'field',
  $restArg: 'restArg',
  $list: 'list',
  $values: 'values',
  $str: 'str',
  $onChange: 'change',
  $isFn: 'isFn',
  $pair: 'pair',
  $live: 'live',
  $renderArg: 'renderArg',
  $stopped: 'stopped',
  $prevented: 'prevented',
  $persist: 'persist',
};

const BUILTIN_TAGS = new Set(['For', 'Show', 'Switch', 'Match', 'ErrorBoundary', 'Portal']);

const jsxName = (n: JSXElement['openingElement']['name']): string =>
  n.type === 'JSXIdentifier' ? n.name : n.type === 'JSXMemberExpression' ? `${jsxName(n.object)}.${n.property.name}` : `${n.namespace.name}:${n.name.name}`;

/**
 * The element that is the only child of a component element. In the dialect it becomes an element
 * descriptor, so a component such as Radix's `Slot` can read its type and props and render it with
 * more props. Control-flow components and providers keep their children as they are.
 */
export function takesDescriptors(node: JSXElement): boolean {
  const tag = jsxName(node.openingElement.name);
  if (!/^[A-Z]/.test(tag) && !tag.includes('.')) return false;
  return !BUILTIN_TAGS.has(tag) && tag.split('.').pop() !== 'Provider';
}

export function descriptorChild(node: JSXElement): JSXElement | null {
  if (!takesDescriptors(node)) return null;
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
export function lowerReactComponents(code: string, filename: string, moduleName = '@surgijs/core'): { code: string; changed: boolean } {
  const program = parse(filename, code);
  const components = new Set<Node>();
  const hooks = new Set<Node>();
  const edits: Edit[] = [];

  const line = (n: Node): number => code.slice(0, n.start).split('\n').length;
  const fail = (n: Node, why: string): never => {
    throw new SyntaxError(`${filename}:${line(n)}: ${why}`);
  };

  const mark = (visitor: Node, parent: Node | undefined): void => {
    if (visitor.type === 'VariableDeclarator' && visitor.id.type === 'Identifier' && visitor.init) {
      let init: Node = visitor.init;
      while (init.type === 'ParenthesizedExpression' || init.type === 'TSAsExpression') init = init.expression;
      if (isFunctionLike(init)) {
        if (isCapitalized(visitor.id.name)) components.add(init);
        else if (HOOK_NAME.test(visitor.id.name)) hooks.add(init);
      }
    } else if (visitor.type === 'FunctionDeclaration' && visitor.id && isCapitalized(visitor.id.name)) components.add(visitor);
    else if (visitor.type === 'FunctionDeclaration' && visitor.id && HOOK_NAME.test(visitor.id.name)) hooks.add(visitor);
    else if (visitor.type === 'CallExpression' && WRAPPERS.has(wrapperName(visitor) ?? '')) {
      const a = visitor.arguments[0];
      if (a && isFunctionLike(a)) components.add(a);
    }
    void parent;
  };

  /** `const { a, b: c = d, ...rest } = bag` as declarators of getters; `get` and `omit` name the helpers that read a key and the remainder. */
  const lowerPattern = (pattern: ObjectPattern, bag: string, get = '$prop', omit = '$rest'): string[] => {
    const keys: string[] = [];
    const out: string[] = [];
    for (const p of pattern.properties) {
      if (p.type === 'RestElement') {
        if (p.argument.type !== 'Identifier') fail(p, 'A rest element of props must bind a name.');
        else out.push(`${p.argument.name} = ${omit}(${bag}, ${JSON.stringify(keys)})`);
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
      if (v.type === 'Identifier') out.push(`${v.name} = ${get}(${bag}, ${JSON.stringify(key)})`);
      else if (v.type === 'AssignmentPattern' && v.left.type === 'Identifier')
        out.push(`${v.left.name} = ${get}(${bag}, ${JSON.stringify(key)}, () => (${code.slice(v.right.start, v.right.end)}))`);
      else fail(p, 'A nested pattern in props cannot be lowered. Bind the prop to a name and destructure it in the body.');
    }
    return out;
  };

  const patternText = (p: ObjectPattern): string => code.slice(p.start, p.typeAnnotation ? p.typeAnnotation.start : p.end);

  /** An arrow function with one bare parameter needs parentheses once the parameter becomes `p = default`. */
  const param = (fn: FunctionNode, p: Node, text: string): Edit => {
    const bare = fn.type === 'ArrowFunctionExpression' && fn.start === p.start;
    return { start: p.start, end: p.end, text: bare ? `(${text})` : text };
  };

  const newlines = (from: number, to: number): string => '\n'.repeat((code.slice(from, to).match(/\n/g) ?? []).length);

  const lowerComponent = (fn: FunctionNode): void => {
    const p0 = fn.params[0];
    if (!p0 || !fn.body) return;
    let bag: string;
    let leading = '';
    if (p0.type === 'Identifier') {
      bag = p0.name;
      edits.push(param(fn, p0, `${bag} ${BAG_MARK}`));
    } else if (p0.type === 'ObjectPattern') {
      bag = '$props';
      const decls = lowerPattern(p0, bag);
      if (decls.length) leading = `const ${decls.join(', ')};`;
      edits.push(param(fn, p0, `${bag} ${BAG_MARK}${newlines(p0.start, p0.end)}`));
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

  /** `const [a, b = 1] = arg` as declarators of getters. */
  const lowerTuple = (pattern: ArrayPattern, arg: string): string[] => {
    const out: string[] = [];
    pattern.elements.forEach((el, i) => {
      if (!el) return;
      if (el.type === 'Identifier') out.push(`${el.name} = $field(${arg}, ${i})`);
      else if (el.type === 'AssignmentPattern' && el.left.type === 'Identifier')
        out.push(`${el.left.name} = $field(${arg}, ${i}, () => (${code.slice(el.right.start, el.right.end)}))`);
      else fail(el, 'A hook parameter can destructure an array only into plain names.');
    });
    return out;
  };

  /**
   * A hook receives each argument as a getter, and an object or array literal also with the getters of its
   * parts: `({ a, b = 1 })` reads `a` and `b` through `$field`, `(x)` is a getter.
   */
  const lowerHook = (fn: FunctionNode): void => {
    if (!fn.body) return;
    const decls: string[] = [];
    fn.params.forEach((p, i) => {
      if (p.type === 'RestElement') {
        if (p.argument.type !== 'Identifier') fail(p, 'A rest parameter of a hook must bind a name.');
        else edits.push({ start: p.start, end: p.end, text: `...${p.argument.name} ${LIST_MARK}` });
        return;
      }
      const target: Node = p.type === 'AssignmentPattern' ? p.left : p;
      const dflt = p.type === 'AssignmentPattern' ? code.slice(p.right.start, p.right.end) : null;
      const arg = `$a${i}`;
      if (target.type === 'Identifier' && !dflt) {
        edits.push(param(fn, p, `${target.name} ${ARG_MARK} = $none${newlines(p.start, p.end)}`));
        return;
      }
      edits.push(param(fn, p, `${arg} ${ARG_MARK} = $none${newlines(p.start, p.end)}`));
      let base = arg;
      if (dflt && target.type !== 'Identifier') {
        base = `$d${i}`;
        decls.push(`${base} = $field(${arg}, undefined, () => (${dflt}))`);
      }
      if (target.type === 'Identifier') decls.push(`${target.name} = $field(${arg}, undefined, () => (${dflt}))`);
      else if (target.type === 'ObjectPattern') decls.push(...lowerPattern(target, base, '$field', '$restArg'));
      else if (target.type === 'ArrayPattern') decls.push(...lowerTuple(target, base));
      else fail(p, 'Unsupported parameter pattern in a hook.');
    });
    if (!decls.length) return;
    const leading = `const ${decls.join(', ')};`;
    const body = fn.body;
    if (body.type === 'BlockStatement') edits.push({ start: body.start + 1, end: body.start + 1, text: ` ${leading}` });
    else {
      edits.push({ start: body.start, end: body.start, text: `{ ${leading} return (` });
      edits.push({ start: body.end, end: body.end, text: '); }' });
    }
  };

  /**
   * `render={({ a, b }) => …}` on a component, or `{({ a }) => …}` as its child: the component calling it may hand
   * over a live object, so each destructured name reads the field as a getter and follows its changes.
   */
  const lowerRenderProp = (fn: FunctionNode): void => {
    const p0 = fn.params[0];
    if (!p0 || p0.type !== 'ObjectPattern' || !fn.body) return;
    const simple = p0.properties.every(
      (p) => p.type === 'RestElement' ? p.argument.type === 'Identifier' : !p.computed && (p.key.type === 'Identifier' || (p.key.type === 'Literal' && typeof p.key.value === 'string')) && (p.value.type === 'Identifier' || (p.value.type === 'AssignmentPattern' && p.value.left.type === 'Identifier')),
    );
    if (!simple) return;
    const decls = ['$d0 = $renderArg($a0)', ...lowerPattern(p0, '$d0', '$field', '$restArg')];
    edits.push(param(fn, p0, `$a0 ${ARG_MARK} = $none${newlines(p0.start, p0.end)}`));
    const leading = `const ${decls.join(', ')};`;
    const body = fn.body;
    if (body.type === 'BlockStatement') edits.push({ start: body.start + 1, end: body.start + 1, text: ` ${leading}` });
    else {
      edits.push({ start: body.start, end: body.start, text: `{ ${leading} return (` });
      edits.push({ start: body.end, end: body.end, text: '); }' });
    }
  };

  const renderProps = new Set<Node>();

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
    if (n.type === 'JSXElement' && takesDescriptors(n)) {
      const fnOf = (e: Node): Node | null => {
        while (e.type === 'ParenthesizedExpression') e = e.expression;
        return e.type === 'ArrowFunctionExpression' ? e : null;
      };
      for (const a of n.openingElement.attributes) {
        if (a.type !== 'JSXAttribute' || a.value?.type !== 'JSXExpressionContainer' || a.name.type !== 'JSXIdentifier' || /^(on[A-Z]|ref$)/.test(a.name.name)) continue;
        const f = a.value.expression.type === 'JSXEmptyExpression' ? null : fnOf(a.value.expression);
        if (f) renderProps.add(f);
      }
      for (const c of n.children) {
        const f = c.type === 'JSXExpressionContainer' && c.expression.type !== 'JSXEmptyExpression' ? fnOf(c.expression) : null;
        if (f) renderProps.add(f);
      }
    }
    if (isFunctionLike(n) && renderProps.has(n)) lowerRenderProp(n);
    if (isFunctionLike(n) && components.has(n)) lowerComponent(n);
    else if (isFunctionLike(n) && hooks.has(n)) lowerHook(n);
    if (n.type === 'ImportDeclaration' && (n.source.value === 'react' || n.source.value === 'react-dom') && n.importKind !== 'type')
      edits.push({ start: n.source.start, end: n.source.end, text: JSON.stringify(`${moduleName}/${n.source.value}`) });
    forEachChild(n, (c) => walk(c, n));
  };
  walk(program, undefined);

  if (!edits.length) return { code, changed: false };
  edits.sort((a, b) => b.start - a.start || b.end - a.end);
  let out = code;
  for (const e of edits) out = out.slice(0, e.start) + e.text + out.slice(e.end);
  return { code: out, changed: true };
}
