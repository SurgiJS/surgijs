import { forEachChild, parse, type FunctionNode, type Node, type NodeOf } from './ast.ts';
import { BAG_MARK, descriptorChild } from './dialect.ts';
import type { CallExpression, Expression, JSXOpeningElement, ObjectPattern, ParamPattern, Statement, VariableDeclarator } from 'oxc-parser';

type Identifier = NodeOf<'Identifier'>;
type Fn = FunctionNode;

/** Calls whose result (or first tuple element) is a getter read as a value. */
export const GETTER_FNS: ReadonlySet<string> = new Set(['useState', 'useReducer', 'createSignal', 'createMemo', 'useMemo', 'useContext']);
const TUPLE_FNS = new Set(['useState', 'useReducer', 'createSignal']);
/** Hooks whose second argument lists dependencies; an array literal there becomes a tracked thunk. */
const DEPS_FNS = new Set(['useEffect', 'useMemo']);
/** Calls that take a getter itself as their first argument, so a getter passed there stays unread. */
const SOURCE_FNS = new Set(['createSelector']);

const isSourceArg = (node: Node, parent: Node | undefined): boolean =>
  parent?.type === 'CallExpression' && parent.arguments[0] === node && parent.callee.type === 'Identifier' && SOURCE_FNS.has(parent.callee.name);
const PROPS_TYPE = /(^|\.)ReactiveProps$/;

export interface Insert {
  /** Offset in the original text. */
  pos: number;
  text: string;
  /** Order among insertions at the same offset: openers (-1) before reads (0) before closers (1). */
  bias?: number;
}

export interface UnwrapResult {
  code: string;
  /** Insertions in ascending order of `pos`. */
  inserts: Insert[];
  /** Getter names whose signal starts from a string or number. */
  textual: Set<string>;
  /** Shorthand properties `{ name }` that the rewrite turned into `name: name()`. */
  shorthand: ShorthandRead[];
}

export interface ShorthandRead {
  name: string;
  /** Offset of the property in the original text. */
  pos: number;
}

/**
 * `Getter` is a signal getter that the source may also call itself. `Bag` is the props of
 * `defineComponent`, one getter per key. The dialect adds `OptBag`, a bag whose keys may be
 * missing (`props.a?.()`), and `Derived`, a getter of a value that may itself be a function, so
 * a call `x()` in the source is a call of the value.
 */
const Kind = { Plain: 0, Getter: 1, Bag: 2, OptBag: 3, Derived: 4 } as const;
type Kind = (typeof Kind)[keyof typeof Kind];

class Scope {
  readonly vars = new Map<string, Kind>();
  readonly parent: Scope | null;
  /** The body of a dialect component: its constants become memos. */
  component = false;
  /** Capitalized names the component renders as JSX tags. */
  tags: ReadonlySet<string> | null = null;
  constructor(parent: Scope | null) {
    this.parent = parent;
  }
  lookup(name: string): Kind {
    for (let s: Scope | null = this; s; s = s.parent) {
      const k = s.vars.get(name);
      if (k !== undefined) return k;
    }
    return Kind.Plain;
  }
}

const isFunctionLike = (n: Node): n is Fn =>
  n.type === 'FunctionDeclaration' || n.type === 'FunctionExpression' || n.type === 'ArrowFunctionExpression' ||
  n.type === 'TSDeclareFunction' || n.type === 'TSEmptyBodyFunctionExpression';

const unwrap = (e: Expression): Expression => {
  while (
    e.type === 'ParenthesizedExpression' || e.type === 'TSAsExpression' ||
    e.type === 'TSSatisfiesExpression' || e.type === 'TSNonNullExpression'
  )
    e = e.expression;
  return e;
};

function isTextualInit(call: CallExpression): boolean {
  const t = call.typeArguments?.params[0];
  if (t) {
    const kinds = t.type === 'TSUnionType' ? t.types : [t];
    return kinds.every(
      (k) =>
        k.type === 'TSStringKeyword' ||
        k.type === 'TSNumberKeyword' ||
        (k.type === 'TSLiteralType' &&
          k.literal.type === 'Literal' &&
          (typeof k.literal.value === 'string' || typeof k.literal.value === 'number')),
    );
  }
  const a = call.arguments[0];
  if (!a || a.type === 'SpreadElement') return false;
  const e = unwrap(a);
  if (e.type === 'TemplateLiteral') return true;
  if (e.type === 'Literal') return typeof e.value === 'string' || typeof e.value === 'number';
  if (e.type === 'UnaryExpression') return e.argument.type === 'Literal' && typeof e.argument.value === 'number';
  return e.type === 'CallExpression' && e.callee.type === 'Identifier' && (e.callee.name === 'String' || e.callee.name === 'Number');
}

const ASSIGNMENT_OPS = new Set(['=', '+=', '-=', '*=', '/=', '%=', '&&=', '||=', '??=']);

function isWriteTarget(node: Node, p: Node | undefined): boolean {
  if (!p) return false;
  if (p.type === 'AssignmentExpression' && p.left === node && ASSIGNMENT_OPS.has(p.operator)) return true;
  return p.type === 'UpdateExpression';
}

/** Whether `id` is a value read (declarations, property names and JSX names are not). */
function isRead(id: Identifier, p: Node | undefined): boolean {
  if (!p) return true;
  switch (p.type) {
    case 'MemberExpression':
      if (!('computed' in p && p.computed)) return p.object === id;
      break;
    case 'Property':
      if (p.value === id || (!p.computed && p.key === id)) return false;
      break;
    case 'AssignmentPattern':
      return p.right === id;
    case 'VariableDeclarator':
      return p.init === id;
    case 'PropertyDefinition':
      if (p.key === id) return false;
      return p.value === id;
    case 'TSEnumMember':
      return p.initializer === id;
    case 'ArrowFunctionExpression':
      return !p.params.includes(id as ParamPattern);
    case 'FunctionDeclaration':
    case 'FunctionExpression':
    case 'ClassDeclaration':
    case 'ClassExpression':
    case 'MethodDefinition':
    case 'CatchClause':
    case 'ImportSpecifier':
    case 'ImportDefaultSpecifier':
    case 'ImportNamespaceSpecifier':
    case 'ExportSpecifier':
    case 'LabeledStatement':
    case 'BreakStatement':
    case 'ContinueStatement':
    case 'MetaProperty':
      return false;
    default:
      break;
  }
  return !isWriteTarget(id, p);
}

function bindingNames(name: Node, out: Identifier[] = []): Identifier[] {
  switch (name.type) {
    case 'Identifier':
      out.push(name);
      break;
    case 'ObjectPattern':
      for (const p of name.properties) bindingNames(p.type === 'Property' ? p.value : p.argument, out);
      break;
    case 'ArrayPattern':
      for (const el of name.elements) if (el) bindingNames(el, out);
      break;
    case 'AssignmentPattern':
      bindingNames(name.left, out);
      break;
    case 'RestElement':
      bindingNames(name.argument, out);
      break;
    default:
      break;
  }
  return out;
}

/** Type nodes are skipped by the walk. Expressions and declarations that live under the `TS` prefix are not. */
const TS_NOT_TYPE = new Set([
  'TSAsExpression', 'TSSatisfiesExpression', 'TSNonNullExpression', 'TSTypeAssertion', 'TSInstantiationExpression',
  'TSEnumDeclaration', 'TSEnumBody', 'TSEnumMember', 'TSModuleDeclaration', 'TSModuleBlock', 'TSParameterProperty',
  'TSImportEqualsDeclaration', 'TSExportAssignment', 'TSNamespaceExportDeclaration', 'TSDeclareFunction',
  'TSEmptyBodyFunctionExpression',
]);

const isTypeNode = (n: Node): boolean => n.type.startsWith('TS') && !TS_NOT_TYPE.has(n.type);

/**
 * Appends `()` to reads of getters: names from `useState`/`createSignal` tuples,
 * `createMemo`/`useMemo`/`useContext`, and props destructured from a `ReactiveProps`
 * bag. `props.title` becomes `props.title()`.
 */
export function unwrapGetterReads(code: string, filename = 'input.tsx', dialect = false): UnwrapResult {
  const program = parse(filename, code);
  const plainJs = /\.[mc]?jsx?$/.test(filename);
  const inserts: Insert[] = [];
  const textual = new Set<string>();
  const shorthand: ShorthandRead[] = [];
  const descriptors = new Set<Node>();

  const wrap = (node: Node, open: string, close: string): void => {
    inserts.push({ pos: node.start, text: open, bias: -1 }, { pos: node.end, text: close, bias: 1 });
  };

  /** Whether evaluating `n` now reads a getter or a prop (nested functions and JSX run later). */
  const readsReactive = (n: Node, parent: Node | undefined, scope: Scope): boolean => {
    if (isFunctionLike(n) || n.type === 'JSXElement' || n.type === 'JSXFragment' || isTypeNode(n)) return false;
    if (n.type === 'Identifier') {
      const k = scope.lookup(n.name);
      return (k === Kind.Getter || k === Kind.Derived) && isRead(n, parent);
    }
    if (n.type === 'MemberExpression' && !n.computed && n.object.type === 'Identifier') {
      const k = scope.lookup(n.object.name);
      if ((k === Kind.Bag || k === Kind.OptBag) && !isWriteTarget(n, parent)) return true;
    }
    let found = false;
    forEachChild(n, (c) => {
      if (!found && readsReactive(c, n, scope)) found = true;
    });
    return found;
  };

  const isHookCall = (e: Expression): boolean => {
    if (e.type !== 'CallExpression') return false;
    const c = e.callee;
    const name = c.type === 'Identifier' ? c.name : c.type === 'MemberExpression' && !c.computed && c.property.type === 'Identifier' ? c.property.name : '';
    return /^use[A-Z]/.test(name);
  };

  /** A component's constant that depends on props or state recomputes as a memo; one rendered as a tag chooses its element or component. */
  const deriveConstant = (scope: Scope, decl: VariableDeclarator, init: Expression): void => {
    if (decl.id.type !== 'Identifier' || !decl.init) return;
    const name = decl.id.name;
    const t = init.type;
    if (scope.tags?.has(name) && (t === 'ConditionalExpression' || t === 'LogicalExpression' || t === 'Identifier' || t === 'MemberExpression')) {
      wrap(decl.init, '$dyn(() => (', '))');
      return;
    }
    if (isFunctionLike(init) || t === 'ClassExpression' || isHookCall(init) || !readsReactive(init, decl, scope)) return;
    wrap(decl.init, '$memo(() => (', '))');
    scope.vars.set(name, Kind.Derived);
  };

  const declareBinding = (scope: Scope, decl: VariableDeclarator, declKind = 'let'): void => {
    const init = decl.init && unwrap(decl.init);
    for (const n of bindingNames(decl.id)) scope.vars.set(n.name, Kind.Plain);
    if (!init) return;
    if (dialect && decl.id.type === 'Identifier' && init.type === 'CallExpression' && init.callee.type === 'Identifier') {
      if (init.callee.name === '$prop') {
        scope.vars.set(decl.id.name, Kind.Derived);
        return;
      }
      if (init.callee.name === '$rest') {
        scope.vars.set(decl.id.name, Kind.OptBag);
        return;
      }
    }
    if (dialect && scope.component && declKind === 'const' && !(init.type === 'CallExpression' && init.callee.type === 'Identifier' && GETTER_FNS.has(init.callee.name))) {
      deriveConstant(scope, decl, init);
      if (decl.id.type === 'Identifier' && scope.vars.get(decl.id.name) === Kind.Derived) return;
    }
    if (init.type === 'CallExpression' && init.callee.type === 'Identifier' && GETTER_FNS.has(init.callee.name)) {
      const fn = init.callee.name;
      const reject = (target: Node, what: string): never => {
        const line = code.slice(0, target.start).split('\n').length;
        throw new SyntaxError(
          `${filename}:${line}: \`${fn}\` returns ${what}, so \`${code.slice(target.start, target.end)}\` cannot destructure it. ` +
            `Bind the getter to a name and read the fields from it, for example \`const ${TUPLE_FNS.has(fn) ? '[state, ...]' : 'state'} = ${fn}(...)\` and \`state().field\`.`,
        );
      };
      if (TUPLE_FNS.has(fn)) {
        if (decl.id.type === 'ArrayPattern') {
          const first = decl.id.elements[0];
          const target = first?.type === 'AssignmentPattern' ? first.left : first;
          if (target?.type === 'Identifier') {
            scope.vars.set(target.name, Kind.Getter);
            if (isTextualInit(init)) textual.add(target.name);
          } else if (target?.type === 'ObjectPattern' || target?.type === 'ArrayPattern') {
            // A pattern would destructure the getter function itself and bind `undefined`.
            reject(target, 'a getter as its first element');
          }
        }
      } else if (decl.id.type === 'Identifier') scope.vars.set(decl.id.name, Kind.Getter);
      else if (decl.id.type === 'ObjectPattern' || decl.id.type === 'ArrayPattern') reject(decl.id, 'a getter');
      return;
    }
    if (init.type === 'Identifier' && scope.lookup(init.name) === Kind.Bag) {
      if (decl.id.type === 'Identifier') scope.vars.set(decl.id.name, Kind.Bag);
      else if (decl.id.type === 'ObjectPattern') declareBag(scope, decl.id);
    }
  };

  const declareBag = (scope: Scope, pattern: ObjectPattern): void => {
    for (const p of pattern.properties) {
      if (p.type === 'RestElement') {
        if (p.argument.type === 'Identifier') scope.vars.set(p.argument.name, Kind.Bag);
        continue;
      }
      const target = p.value.type === 'AssignmentPattern' ? p.value.left : p.value;
      if (target.type === 'Identifier') scope.vars.set(target.name, Kind.Getter);
    }
  };

  const declareStatements = (scope: Scope, statements: readonly Statement[]): void => {
    for (const st of statements) {
      const decl = st.type === 'ExportNamedDeclaration' || st.type === 'ExportDefaultDeclaration' ? st.declaration : st;
      if (!decl) continue;
      if (decl.type === 'VariableDeclaration') for (const d of decl.declarations) declareBinding(scope, d, decl.kind);
      else if (
        (decl.type === 'FunctionDeclaration' || decl.type === 'ClassDeclaration' || decl.type === 'TSEnumDeclaration') &&
        decl.id
      )
        scope.vars.set(decl.id.name, Kind.Plain);
      else if (decl.type === 'ImportDeclaration') {
        for (const s of decl.specifiers ?? []) scope.vars.set(s.local.name, Kind.Plain);
      }
    }
  };

  const typeAnnotationOf = (id: Node): Node | null => {
    const ann = (id as { typeAnnotation?: { typeAnnotation?: Node } | null }).typeAnnotation;
    return ann?.typeAnnotation ?? null;
  };

  const isPropsParam = (fn: Fn, fnParent: Node | undefined, p: ParamPattern): boolean => {
    if (fn.params[0] !== p) return false;
    const id: Node = p.type === 'AssignmentPattern' ? p.left : p;
    const t = typeAnnotationOf(id);
    if (t && t.type === 'TSTypeReference') return PROPS_TYPE.test(code.slice(t.typeName.start, t.typeName.end));
    if (t) return false;
    const call = fnParent;
    if (call?.type === 'CallExpression' && call.callee.type === 'Identifier' && call.callee.name === 'defineComponent' && call.arguments[1] === fn)
      return true;
    return plainJs && id.type === 'Identifier' && id.name === 'props';
  };

  const collectTags = (fn: Fn): Set<string> => {
    const tags = new Set<string>();
    const walk = (n: Node): void => {
      if (n.type === 'JSXOpeningElement' && n.name.type === 'JSXIdentifier' && /^[A-Z]/.test(n.name.name)) tags.add(n.name.name);
      forEachChild(n, walk);
    };
    const body = (fn as { body?: Node | null }).body;
    if (body) walk(body);
    return tags;
  };

  const declareParams = (scope: Scope, fn: Fn, fnParent: Node | undefined): void => {
    for (const p of fn.params) {
      for (const n of bindingNames(p)) scope.vars.set(n.name, Kind.Plain);
      if (dialect && p.type === 'Identifier' && fn.params[0] === p && code.startsWith(` ${BAG_MARK}`, p.end)) {
        scope.vars.set(p.name, Kind.OptBag);
        scope.component = true;
        scope.tags = collectTags(fn);
        continue;
      }
      if (!isPropsParam(fn, fnParent, p)) continue;
      const id = p.type === 'AssignmentPattern' ? p.left : p;
      if (id.type === 'Identifier') scope.vars.set(id.name, Kind.Bag);
      else if (id.type === 'ObjectPattern') declareBag(scope, id);
    }
  };

  /** `parent` is the node's parent in the AST; the walk passes it down because the AST has no parent links. */
  const visit = (node: Node, parent: Node | undefined, scope: Scope): void => {
    if (isTypeNode(node) || node.type === 'TSInterfaceDeclaration' || node.type === 'TSTypeAliasDeclaration') return;
    if (node.type === 'ImportDeclaration') return;

    if (node.type === 'Property' && parent?.type === 'ObjectExpression') {
      if (node.computed) visit(node.key, node, scope);
      const v = node.value;
      if (v.type === 'Identifier') {
        const k = scope.lookup(v.name);
        if (k === Kind.Getter || k === Kind.Derived) {
          inserts.push({ pos: v.end, text: node.shorthand ? `: ${v.name}()` : '()' });
          if (node.shorthand) shorthand.push({ name: v.name, pos: v.start });
        }
      } else visit(v, node, scope);
      return;
    }

    // A prop reassigned in a component (`children = unwrap(children)`) becomes a constant getter of the new value.
    if (dialect && node.type === 'AssignmentExpression' && node.operator === '=' && node.left.type === 'Identifier' && scope.lookup(node.left.name) === Kind.Derived) {
      wrap(node.right, '$box(', ')');
      visit(node.right, node, scope);
      return;
    }

    if (dialect && node.type === 'JSXElement') {
      const only = descriptorChild(node);
      if (only) descriptors.add(only.openingElement);
    }

    if (node.type === 'Identifier') {
      const k = scope.lookup(node.name);
      if (k !== Kind.Getter && k !== Kind.Derived) return;
      if (!isRead(node, parent) || isSourceArg(node, parent)) return;
      const call = parent?.type === 'CallExpression' && parent.callee === node ? parent : null;
      if (k === Kind.Getter && call && call.arguments.length === 0) return;
      inserts.push({ pos: node.end, text: '()' });
      return;
    }

    if (node.type === 'MemberExpression' && !('computed' in node && node.computed) && node.object.type === 'Identifier') {
      const k = scope.lookup(node.object.name);
      if (k === Kind.OptBag) {
        // A ref travels as is; every other prop is a getter that may be missing.
        const name = node.property.type === 'Identifier' ? node.property.name : '';
        if (name !== 'ref' && !isWriteTarget(node, parent)) inserts.push({ pos: node.end, text: '?.()' });
        return;
      }
      if (k === Kind.Bag) {
        const call = parent?.type === 'CallExpression' && parent.callee === node ? parent : null;
        if (!(call && call.arguments.length === 0) && !isWriteTarget(node, parent) && !isSourceArg(node, parent))
          inserts.push({ pos: node.end, text: '()' });
        return;
      }
    }

    if (dialect && node.type === 'JSXOpeningElement') {
      visitOpening(node, scope);
      return;
    }

    if (isFunctionLike(node)) {
      const inner = new Scope(scope);
      if (node.type === 'FunctionExpression' && node.id) inner.vars.set(node.id.name, Kind.Plain);
      declareParams(inner, node, parent);
      for (const p of node.params) visitPattern(p, node, inner);
      const body = (node as { body?: Node | null }).body;
      if (!body) return;
      if (body.type === 'BlockStatement') {
        declareStatements(inner, body.body);
        for (const st of body.body) visit(st, body, inner);
      } else visit(body, node, inner);
      return;
    }

    if (node.type === 'BlockStatement') {
      const inner = new Scope(scope);
      declareStatements(inner, node.body);
      for (const st of node.body) visit(st, node, inner);
      return;
    }

    if (node.type === 'SwitchStatement') {
      visit(node.discriminant, node, scope);
      const inner = new Scope(scope);
      for (const c of node.cases) declareStatements(inner, c.consequent);
      for (const c of node.cases) {
        if (c.test) visit(c.test, c, inner);
        for (const st of c.consequent) visit(st, c, inner);
      }
      return;
    }

    if (node.type === 'ForStatement' || node.type === 'ForOfStatement' || node.type === 'ForInStatement') {
      const inner = new Scope(scope);
      const init = node.type === 'ForStatement' ? node.init : node.left;
      if (init?.type === 'VariableDeclaration') for (const d of init.declarations) declareBinding(inner, d, init.kind);
      forEachChild(node, (c) => visit(c, node, inner));
      return;
    }

    if (node.type === 'CatchClause') {
      const inner = new Scope(scope);
      if (node.param) for (const n of bindingNames(node.param)) inner.vars.set(n.name, Kind.Plain);
      visit(node.body, node, inner);
      return;
    }

    if (node.type === 'VariableDeclarator') {
      visitPattern(node.id, node, scope);
      if (node.init) visit(node.init, node, scope);
      return;
    }

    // React-style deps: `useEffect(fn, [a, b])` becomes `useEffect(fn, () => [a(), b()])`, so the
    // listed getters are read inside the effect and tracked instead of being read once here.
    if (node.type === 'CallExpression' && node.callee.type === 'Identifier' && DEPS_FNS.has(node.callee.name)) {
      const deps = node.arguments[1];
      if (deps?.type === 'ArrayExpression') inserts.push({ pos: deps.start, text: '() => ' });
    }

    forEachChild(node, (c) => visit(c, node, scope));
  };

  /**
   * A spread onto a component must be a bag of getters; onto an element, an object `spread` can apply.
   * Props bags pass through to components, and are unpacked for elements.
   */
  const visitOpening = (node: JSXOpeningElement, scope: Scope): void => {
    const nm = node.name;
    const component = nm.type === 'JSXMemberExpression' || (nm.type === 'JSXIdentifier' && /^[A-Z]/.test(nm.name)) || descriptors.has(node);
    for (const a of node.attributes) {
      if (a.type !== 'JSXSpreadAttribute') {
        visit(a, node, scope);
        continue;
      }
      const arg = a.argument;
      const k = arg.type === 'Identifier' ? scope.lookup(arg.name) : Kind.Plain;
      const bag = k === Kind.Bag || k === Kind.OptBag;
      if (component) {
        if (bag) continue;
        if (k === Kind.Getter || k === Kind.Derived) wrap(arg, '$lazy(', ')');
        else {
          wrap(arg, '$thunks(', ')');
          visit(arg, a, scope);
        }
      } else if (k === Kind.OptBag) wrap(arg, '$unbag(', ')');
      else visit(arg, a, scope);
    }
  };

  const visitPattern = (name: Node, parent: Node, scope: Scope): void => {
    switch (name.type) {
      case 'Identifier':
        return;
      case 'ObjectPattern':
        for (const p of name.properties) {
          if (p.type === 'RestElement') visitPattern(p.argument, p, scope);
          else {
            if (p.computed) visit(p.key, p, scope);
            visitPattern(p.value, p, scope);
          }
        }
        return;
      case 'ArrayPattern':
        for (const el of name.elements) if (el) visitPattern(el, name, scope);
        return;
      case 'AssignmentPattern':
        visit(name.right, name, scope);
        visitPattern(name.left, name, scope);
        return;
      case 'RestElement':
        visitPattern(name.argument, name, scope);
        return;
      default:
        visit(name, parent, scope);
    }
  };

  const top = new Scope(null);
  declareStatements(top, program.body);
  for (const st of program.body) visit(st, undefined, top);

  if (!inserts.length) return { code, inserts, textual, shorthand };
  inserts.sort((a, b) => a.pos - b.pos || (a.bias ?? 0) - (b.bias ?? 0));
  let out = '';
  let last = 0;
  for (const ins of inserts) {
    out += code.slice(last, ins.pos) + ins.text;
    last = ins.pos;
  }
  out += code.slice(last);
  return { code: out, inserts, textual, shorthand };
}

/** Maps an offset in unwrapped code back to the original text. */
export function toOriginal(pos: number, inserts: readonly Insert[]): number {
  let shift = 0;
  for (const ins of inserts) {
    const at = ins.pos + shift;
    if (at >= pos) break;
    if (pos < at + ins.text.length) return ins.pos;
    shift += ins.text.length;
  }
  return pos - shift;
}
