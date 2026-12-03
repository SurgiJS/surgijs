import { forEachChild, parse, type FunctionNode, type Node, type NodeOf } from './ast.ts';
import { ARG_MARK, BAG_MARK, ELEMENT_MARK, HOOK_NAME, LIST_MARK, descriptorChild, takesDescriptors } from './dialect.ts';
import type { CallExpression, Expression, JSXElement, JSXOpeningElement, ObjectExpression, ObjectPattern, ParamPattern, Statement, VariableDeclarator } from 'oxc-parser';

type Identifier = NodeOf<'Identifier'>;
type Fn = FunctionNode;

/** Calls whose result (or first tuple element) is a getter read as a value. */
export const GETTER_FNS: ReadonlySet<string> = new Set(['useState', 'useReducer', 'createSignal', 'createMemo', 'useMemo', 'useContext']);
const TUPLE_FNS = new Set(['useState', 'useReducer', 'createSignal']);
/** Hooks whose second argument lists dependencies; an array literal there becomes a tracked thunk. */
const DEPS_FNS = new Set(['useEffect', 'useMemo']);
/** Calls that take a getter itself as their first argument, so a getter passed there stays unread. */
const SOURCE_FNS = new Set(['createSelector']);

/** React hooks that `@surgijs/core/react` implements; any other `use*` call is a custom hook. */
const BUILTIN_HOOKS = new Set(['useState', 'useReducer', 'useRef', 'useMemo', 'useCallback', 'useEffect', 'useLayoutEffect', 'useInsertionEffect', 'useContext', 'useId']);
/** Hooks that need React's scheduler or reconciler. */
const UNSUPPORTED_HOOKS = new Set(['useImperativeHandle', 'useSyncExternalStore', 'useTransition', 'useDeferredValue', 'useDebugValue', 'useOptimistic', 'useActionState', 'useFormStatus', 'use']);
/** Everything `@surgijs/core/react` exports. */
const REACT_EXPORTS = new Set([...BUILTIN_HOOKS, 'createContext', 'forwardRef', 'createRef', 'memo', 'startTransition', 'Fragment', 'Children', 'isValidElement', 'cloneElement']);
/** Hooks whose second argument lists the dependencies. */
const EFFECT_HOOKS = new Set(['useEffect', 'useLayoutEffect', 'useInsertionEffect', 'useMemo']);
const SYNTHETIC_EVENT = new Map([['isPropagationStopped', '$stopped'], ['isDefaultPrevented', '$prevented'], ['persist', '$persist']]);
const MOUNT_CALLS = new Set(['render', 'rerender']);
const HELPER_CALLS = new Set(['$prop', '$rest', '$field', '$restArg', '$renderArg']);

const isSourceArg = (node: Node, parent: Node | undefined): boolean =>
  parent?.type === 'CallExpression' && parent.arguments[0] === node && parent.callee.type === 'Identifier' && SOURCE_FNS.has(parent.callee.name);
const PROPS_TYPE = /(^|\.)ReactiveProps$/;

export interface Insert {
  /** Offset in the original text. */
  pos: number;
  text: string;
  /** Order among insertions at the same offset: openers (-1) before reads (0) before closers (1). */
  bias?: number;
  /** Characters of the original text that `text` replaces, starting at `pos`. */
  del?: number;
}

export interface UnwrapResult {
  code: string;
  /** Insertions in ascending order of `pos`. */
  inserts: Insert[];
  /** Getter names whose signal starts from a string or number. */
  textual: Set<string>;
  /** Shorthand properties `{ name }` that the rewrite turned into `name: name()`. */
  shorthand: ShorthandRead[];
  /** Constructs of the dialect that compile but may not behave as in React. */
  diagnostics: Diagnostic[];
}

export interface Diagnostic {
  message: string;
  /** Offset in the text the analysis ran on. */
  pos: number;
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
 * a call `x()` in the source is a call of the value. `List` is the array of getters a hook receives
 * through `...args`; reading it yields their values.
 */
const Kind = { Plain: 0, Getter: 1, Bag: 2, OptBag: 3, Derived: 4, List: 5 } as const;
type Kind = (typeof Kind)[keyof typeof Kind];

class Scope {
  readonly vars = new Map<string, Kind>();
  readonly parent: Scope | null;
  /** The body of a dialect component: its constants become memos. */
  component = false;
  /** Capitalized names the component renders as JSX tags. */
  tags: ReadonlySet<string> | null = null;
  /** The scope of a function body, where `hook` tells whether the function is a hook. */
  fn = false;
  hook = false;
  /** Hooks declared in this scope, which a call reaches even when they are named like a React hook. */
  readonly hooks = new Set<string>();
  /** Names bound to a member of the React namespace picked by a computed key, such as `React[' useId '.trim()]`: called like React's own hooks. */
  readonly aliases = new Set<string>();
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
  isReactAlias(name: string): boolean {
    for (let s: Scope | null = this; s; s = s.parent) if (s.aliases.has(name)) return true;
    return false;
  }
  fnScope(): Scope | null {
    for (let s: Scope | null = this; s; s = s.parent) if (s.fn) return s;
    return null;
  }
  declaresHook(name: string): boolean {
    for (let s: Scope | null = this; s; s = s.parent) if (s.hooks.has(name)) return true;
    return false;
  }
  /** Whether the nearest function around this scope is a hook. */
  inHook(): boolean {
    for (let s: Scope | null = this; s; s = s.parent) if (s.fn) return s.hook;
    return false;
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
export function unwrapGetterReads(code: string, filename = 'input.tsx', dialect = false, moduleName = '@surgijs/core'): UnwrapResult {
  const program = parse(filename, code);
  const plainJs = /\.[mc]?jsx?$/.test(filename);
  const inserts: Insert[] = [];
  const textual = new Set<string>();
  const shorthand: ShorthandRead[] = [];
  const descriptors = new Set<Node>();
  /** The effect callback being visited: reads in the closures it creates see the values of the run that created them. */
  let effect: { fn: Node; outer: Scope; depth: number; names: Set<string> } | null = null;
  const diagnostics: Diagnostic[] = [];
  const warn = (pos: number, message: string): void => {
    diagnostics.push({ pos, message });
  };
  const fail = (n: Node, why: string): never => {
    throw new SyntaxError(`${filename}:${code.slice(0, n.start).split('\n').length}: ${why}`);
  };
  let hookUid = 0;
  /** Above zero while the walk is inside a memo or a getter, where a shorthand read stays live. */
  let live = 0;
  const memoized = new Set<Node>();
  const liveObjects = new Set<string>();

  /** Local names of the React namespace: `import * as React from 'react'` and `import React from 'react'`. */
  const reactNs = new Set<string>();
  const reactModules = new Set(['react', `${moduleName}/react`]);
  if (dialect) {
    for (const st of program.body) {
      if (st.type !== 'ImportDeclaration' || !reactModules.has(String(st.source.value)) || st.importKind === 'type') continue;
      for (const sp of st.specifiers) {
        if (sp.type !== 'ImportSpecifier') reactNs.add(sp.local.name);
        else if (sp.importKind !== 'type') {
          const name = sp.imported.type === 'Identifier' ? sp.imported.name : String(sp.imported.value);
          if (!REACT_EXPORTS.has(name))
            warn(sp.start, `\`${name}\` from 'react' is not provided by \`${moduleName}/react\`: dialect: 'react' runs components once and has no reconciler.`);
        }
      }
    }
  }

  /** The hook or function a call names: `useState` or `React.useState`. */
  const calleeName = (call: CallExpression): string => {
    const c = call.callee;
    if (c.type === 'Identifier') return c.name;
    if (dialect && c.type === 'MemberExpression' && !c.computed && c.object.type === 'Identifier' && c.property.type === 'Identifier' && reactNs.has(c.object.name))
      return c.property.name;
    return '';
  };

  /** The getter-returning function a call names, `useMemo` for a `useCallback` that wraps a value instead of a function. */
  const getterFn = (call: CallExpression): string => {
    const n = calleeName(call);
    if (dialect && n === 'useCallback') {
      const a = call.arguments[0];
      return a && a.type !== 'SpreadElement' && !isFunctionLike(unwrap(a)) ? 'useMemo' : '';
    }
    return GETTER_FNS.has(n) ? n : '';
  };

  /** A call of a hook that is not React's: it takes getters and returns one getter. */
  const isCustomHook = (call: CallExpression, scope: Scope): boolean => {
    if (!dialect) return false;
    const c = call.callee;
    if (c.type === 'Identifier') return HOOK_NAME.test(c.name) && (scope.declaresHook(c.name) || !(scope.isReactAlias(c.name) || BUILTIN_HOOKS.has(c.name) || UNSUPPORTED_HOOKS.has(c.name)));
    if (c.type === 'MemberExpression' && !c.computed && c.property.type === 'Identifier' && HOOK_NAME.test(c.property.name))
      return !(c.object.type === 'Identifier' && reactNs.has(c.object.name));
    return false;
  };

  const hookFnName = (fn: Fn, parent: Node | undefined): string => {
    if ('id' in fn && fn.id) return fn.id.name;
    return parent?.type === 'VariableDeclarator' && parent.id.type === 'Identifier' ? parent.id.name : '';
  };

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
    if (n.type === 'Property' && n.value.type === 'Identifier') {
      const k = scope.lookup(n.value.name);
      if (k === Kind.Getter || k === Kind.Derived) return true;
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
    if (scope.tags?.has(`.${name}`)) return;
    if (scope.tags?.has(name) && (t === 'ConditionalExpression' || t === 'LogicalExpression' || t === 'Identifier' || t === 'MemberExpression')) {
      wrap(decl.init, '$dyn(() => (', '))');
      return;
    }
    if (isFunctionLike(init) || t === 'ClassExpression' || isHookCall(init) || !readsReactive(init, decl, scope)) return;
    wrap(decl.init, '$memo(() => (', '))');
    memoized.add(decl.init);
    scope.vars.set(name, Kind.Derived);
    if (init.type === 'ObjectExpression') liveObjects.add(name);
  };

  const declareBinding = (scope: Scope, decl: VariableDeclarator, declKind = 'let'): void => {
    const init = decl.init && unwrap(decl.init);
    for (const n of bindingNames(decl.id)) scope.vars.set(n.name, Kind.Plain);
    if (!init) return;
    if (dialect && decl.id.type === 'Identifier' && init.type === 'CallExpression' && init.callee.type === 'Identifier') {
      if (init.callee.name === '$prop' || init.callee.name === '$field') {
        scope.vars.set(decl.id.name, Kind.Derived);
        return;
      }
      if (init.callee.name === '$rest' || init.callee.name === '$restArg') {
        scope.vars.set(decl.id.name, Kind.OptBag);
        return;
      }
    }
    if (dialect && init.type === 'CallExpression' && isCustomHook(init, scope)) {
      // A hook returns one getter; a pattern reads the parts of its value through `$field`.
      const names = (pattern: Node): Identifier[] => {
        if (pattern.type === 'Identifier') return [pattern];
        const out: Identifier[] = [];
        if (pattern.type === 'ArrayPattern') {
          for (const el of pattern.elements) {
            if (!el) continue;
            if (el.type === 'Identifier') out.push(el);
            else fail(el, 'A hook result can be destructured only into plain names, without defaults or nesting.');
          }
        } else if (pattern.type === 'ObjectPattern') {
          for (const p of pattern.properties) {
            if (p.type === 'RestElement') fail(p, 'A hook result cannot be destructured with a rest element: its keys are unknown at compile time. Name the result and read its fields.');
            else if (p.computed || p.value.type !== 'Identifier') fail(p, 'A hook result can be destructured only into plain names, without defaults or nesting.');
            else out.push(p.value);
          }
        }
        return out;
      };
      for (const n of names(decl.id)) scope.vars.set(n.name, Kind.Derived);
      return;
    }
    if (dialect && scope.component && declKind === 'const' && !(init.type === 'CallExpression' && getterFn(init))) {
      deriveConstant(scope, decl, init);
      if (decl.id.type === 'Identifier' && scope.vars.get(decl.id.name) === Kind.Derived) return;
    }
    if (init.type === 'CallExpression' && getterFn(init)) {
      const fn = getterFn(init);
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
    if (dialect) {
      for (const st of statements) {
        const d = st.type === 'ExportNamedDeclaration' || st.type === 'ExportDefaultDeclaration' ? st.declaration : st;
        if (d?.type === 'FunctionDeclaration' && d.id && HOOK_NAME.test(d.id.name)) scope.hooks.add(d.id.name);
        else if (d?.type === 'VariableDeclaration')
          for (const x of d.declarations)
            if (x.id.type === 'Identifier' && HOOK_NAME.test(x.id.name) && x.init) {
              const init = unwrap(x.init);
              const pick = init.type === 'LogicalExpression' ? unwrap(init.left) : init;
              if (isFunctionLike(init)) scope.hooks.add(x.id.name);
              else if (pick.type === 'MemberExpression' && pick.computed && unwrap(pick.object).type === 'Identifier' && reactNs.has((unwrap(pick.object) as { name: string }).name)) scope.aliases.add(x.id.name);
            }
      }
    }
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
      if (n.type === 'JSXOpeningElement' && n.name.type === 'JSXMemberExpression') {
        let root = n.name.object;
        while (root.type === 'JSXMemberExpression') root = root.object;
        if (root.type === 'JSXIdentifier') tags.add(`.${root.name}`);
      }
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
      if (dialect) {
        const left = p.type === 'AssignmentPattern' ? p.left : p.type === 'RestElement' ? p.argument : p;
        if (left.type === 'Identifier' && code.startsWith(` ${p.type === 'RestElement' ? LIST_MARK : ARG_MARK}`, left.end)) {
          scope.vars.set(left.name, p.type === 'RestElement' ? Kind.List : Kind.Derived);
          continue;
        }
      }
      if (!isPropsParam(fn, fnParent, p)) continue;
      const id = p.type === 'AssignmentPattern' ? p.left : p;
      if (id.type === 'Identifier') scope.vars.set(id.name, Kind.Bag);
      else if (id.type === 'ObjectPattern') declareBag(scope, id);
    }
  };

  const isTypeOnlyParent = (p: Node | undefined): boolean => !!p && p.type.startsWith('TS');

  const returnsEarly = (n: Node): boolean =>
    n.type === 'ReturnStatement' || (n.type === 'BlockStatement' && n.body.some((st) => st.type === 'ReturnStatement'));

  /** `useCallback(fn, deps)` is `fn`: it is created once and reads current values when called. Wrapping a value makes a memo. */
  const useCallback = (call: CallExpression, scope: Scope): void => {
    const a = call.arguments[0];
    if (!a || a.type === 'SpreadElement') {
      fail(call, '`useCallback` needs a function or a value as its first argument.');
      return;
    }
    if (isFunctionLike(unwrap(a))) {
      inserts.push({ pos: call.start, text: '', del: a.start - call.start, bias: -1 });
      visit(a, call, scope);
      inserts.push({ pos: a.end, text: '', del: call.end - a.end, bias: 1 });
      return;
    }
    inserts.push({ pos: call.start, text: '$memo(() => (', del: a.start - call.start, bias: -1 });
    visit(a, call, scope);
    inserts.push({ pos: a.end, text: '))', del: call.end - a.end, bias: 1 });
  };

  /** A getter for `e`, or `e` itself when it already is one. */
  const leaf = (e: Node, parent: Node, scope: Scope): void => {
    if (e.type === 'Identifier') {
      const k = scope.lookup(e.name);
      if (k === Kind.Getter || k === Kind.Derived) return;
    }
    wrap(e, '() => (', ')');
    live++;
    visit(e, parent, scope);
    live--;
  };

  /** `{ a, b: x }` or `[a, b]` as a getter that also exposes the getters of its parts; false for literals with spreads, computed keys or methods. */
  const parts = (e: Node, scope: Scope): boolean => {
    if (e.type === 'ObjectExpression' && (e as ObjectExpression).properties.every((p) => p.type === 'Property' && p.kind === 'init' && !p.method && !p.computed)) {
      wrap(e, '$bag(', ')');
      for (const p of (e as ObjectExpression).properties) {
        if (p.type !== 'Property') continue;
        if (p.shorthand && p.value.type === 'Identifier') {
          const k = scope.lookup(p.value.name);
          if (k !== Kind.Getter && k !== Kind.Derived) inserts.push({ pos: p.end, text: `: () => ${p.value.name}` });
        } else leaf(p.value, p, scope);
      }
      return true;
    }
    if (e.type === 'ArrayExpression' && e.elements.every((x) => x && x.type !== 'SpreadElement')) {
      wrap(e, '$tup(', ')');
      for (const el of e.elements) leaf(el!, e, scope);
      return true;
    }
    return false;
  };

  /** What a hook returns: one getter. A call of another hook or a memo already is one. */
  const hookResult = (e: Node, parent: Node, scope: Scope): void => {
    if (e.type === 'CallExpression') {
      const fn = getterFn(e);
      if (isCustomHook(e, scope) || (fn && !TUPLE_FNS.has(fn))) {
        visit(e, parent, scope);
        return;
      }
      if (TUPLE_FNS.has(fn)) {
        wrap(e, '$pair(', ')');
        visit(e, parent, scope);
        return;
      }
    }
    if (parts(e, scope)) return;
    leaf(e, parent, scope);
  };

  /** A hook receives each argument as a getter. */
  const hookCall = (call: CallExpression, parent: Node | undefined, scope: Scope): void => {
    for (const a of call.arguments) {
      if (a.type === 'SpreadElement') fail(a, 'A hook call cannot spread its arguments: each argument is passed as a getter.');
      else if (!parts(a, scope)) leaf(a, call, scope);
    }
    const returned = parent?.type === 'ReturnStatement' || (parent?.type === 'ArrowFunctionExpression' && parent.body === call);
    const raw = (parent?.type === 'VariableDeclarator' && parent.init === call) || parent?.type === 'ExpressionStatement' || (returned && scope.inHook());
    if (!raw) inserts.push({ pos: call.end, text: '()', bias: 2 });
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
          if (node.shorthand && !live && v.name !== 'ref') shorthand.push({ name: v.name, pos: v.start });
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

    // `render(<App />)` mounts its argument inside a root the call creates, so the element is passed as a descriptor.
    if (dialect && node.type === 'CallExpression' && MOUNT_CALLS.has(node.callee.type === 'Identifier' ? node.callee.name : node.callee.type === 'MemberExpression' && node.callee.property.type === 'Identifier' ? node.callee.property.name : '')) {
      for (const a of node.arguments) {
        if (a.type !== 'JSXElement') continue;
        inserts.push({ pos: a.start, text: ELEMENT_MARK, bias: -1 });
        descriptors.add(a.openingElement);
      }
    }

    // A render prop returns an element, which the component receiving it may inspect, so it is a descriptor.
    if (dialect && node.type === 'JSXElement' && isComponentTag(node)) {
      const fns: Node[] = [];
      for (const a of node.openingElement.attributes)
        if (a.type === 'JSXAttribute' && a.value?.type === 'JSXExpressionContainer' && a.value.expression.type !== 'JSXEmptyExpression') fns.push(unwrap(a.value.expression as Expression));
      for (const c of node.children) if (c.type === 'JSXExpressionContainer' && c.expression.type !== 'JSXEmptyExpression') fns.push(unwrap(c.expression as Expression));
      for (const f of fns) if (f.type === 'ArrowFunctionExpression' || f.type === 'FunctionExpression') markReturned(f);
    }

    if (dialect && node.type === 'JSXElement') {
      const only = descriptorChild(node);
      if (only) descriptors.add(only.openingElement);
      // `{cond ? <A /> : <B />}` as the only child: each branch is a descriptor too.
      else if (takesDescriptors(node)) {
        const kids = node.children.filter((c) => !(c.type === 'JSXText' && /^\s*$/.test(c.value)));
        const c = kids.length === 1 ? kids[0]! : null;
        if (c?.type === 'JSXExpressionContainer' && c.expression.type !== 'JSXEmptyExpression') markBranches(c.expression as Expression);
      }
    }

    // `Children.map(children, (child) => <X>{child}</X>)` returns descriptors the caller can inspect.
    if (dialect && node.type === 'CallExpression' && node.callee.type === 'MemberExpression' && node.callee.property.type === 'Identifier' && (node.callee.property.name === 'map' || node.callee.property.name === 'forEach')) {
      const o = node.callee.object;
      const isChildren = (o.type === 'Identifier' && o.name === 'Children') || (o.type === 'MemberExpression' && o.property.type === 'Identifier' && o.property.name === 'Children');
      const f = node.arguments[1] && unwrap(node.arguments[1] as Expression);
      if (isChildren && f && (f.type === 'ArrowFunctionExpression' || f.type === 'FunctionExpression')) markReturned(f);
    }

    if (dialect && node.type === 'Identifier') {
      const k = scope.lookup(node.name);
      // `$prop(bag, ...)`, `$field(arg, ...)`: the lowered code hands over the bag or getter itself.
      if (parent?.type === 'CallExpression' && parent.callee.type === 'Identifier' && HELPER_CALLS.has(parent.callee.name) && parent.arguments[0] === node) return;
      if (k === Kind.List && isRead(node, parent)) {
        wrap(node, '$list(', ')');
        return;
      }
      // A bag used as a value is the object of the values it holds now.
      if (k === Kind.OptBag && isRead(node, parent) && parent?.type !== 'JSXSpreadAttribute') {
        wrap(node, '$values(', ')');
        return;
      }
    }

    if (node.type === 'Identifier') {
      const k = scope.lookup(node.name);
      if (k !== Kind.Getter && k !== Kind.Derived) return;
      if (!isRead(node, parent) || isSourceArg(node, parent)) return;
      // A memoized object handed to a prop function (a render prop) is passed live, so the render prop can follow its fields.
      if (dialect && k === Kind.Derived && liveObjects.has(node.name) && parent?.type === 'CallExpression' && parent.arguments.includes(node as never) && parent.callee.type === 'Identifier' && !HELPER_CALLS.has(parent.callee.name)) {
        const ck = scope.lookup(parent.callee.name);
        if (ck === Kind.Derived || ck === Kind.Getter) {
          wrap(node, '$live(', ')');
          return;
        }
      }
      const call = parent?.type === 'CallExpression' && parent.callee === node ? parent : null;
      if (k === Kind.Getter && call && call.arguments.length === 0) return;
      if (effect && effect.depth > 0 && effect.outer.lookup(node.name) === k && parent?.type !== 'Property') {
        effect.names.add(node.name);
        inserts.push({ pos: node.start, text: `${node.name}$e`, del: node.name.length });
        return;
      }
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
      const nested = effect !== null && node !== effect.fn;
      if (nested) effect!.depth++;
      const inner = new Scope(scope);
      inner.fn = true;
      if (node.type === 'FunctionExpression' && node.id) inner.vars.set(node.id.name, Kind.Plain);
      declareParams(inner, node, parent);
      if (dialect && HOOK_NAME.test(hookFnName(node, parent))) {
        inner.hook = true;
        inner.component = true;
        inner.tags ??= collectTags(node);
      }
      for (const p of node.params) visitPattern(p, node, inner);
      const body = (node as { body?: Node | null }).body;
      if (body) {
        if (body.type === 'BlockStatement') {
          declareStatements(inner, body.body);
          for (const st of body.body) visit(st, body, inner);
        } else if (inner.hook) hookResult(body, node, inner);
        else visit(body, node, inner);
      }
      if (nested) effect!.depth--;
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
      const init = node.init && unwrap(node.init);
      if (dialect && init?.type === 'CallExpression' && node.id.type !== 'Identifier' && isCustomHook(init, scope)) {
        // `const [a, b] = useFoo()` reads each part of the hook's value through `$field`.
        const tmp = `$h${hookUid++}`;
        const parts: string[] = [];
        if (node.id.type === 'ArrayPattern') node.id.elements.forEach((el, i) => el && parts.push(`${(el as Identifier).name} = $field(${tmp}, ${i})`));
        else if (node.id.type === 'ObjectPattern')
          for (const p of node.id.properties) {
            if (p.type !== 'Property') continue;
            const key = p.key.type === 'Identifier' ? p.key.name : String((p.key as { value?: unknown }).value);
            parts.push(`${(p.value as Identifier).name} = $field(${tmp}, ${JSON.stringify(key)})`);
          }
        inserts.push({ pos: node.id.start, text: tmp, del: node.id.end - node.id.start });
        inserts.push({ pos: node.end, text: `, ${parts.join(', ')}`, bias: 3 });
        visit(node.init!, node, scope);
        return;
      }
      visitPattern(node.id, node, scope);
      if (node.init) {
        const quiet = memoized.has(node.init);
        if (quiet) live++;
        visit(node.init, node, scope);
        if (quiet) live--;
      }
      return;
    }

    if (dialect && node.type === 'MemberExpression' && !node.computed && node.object.type === 'Identifier' && reactNs.has(node.object.name) && node.property.type === 'Identifier') {
      const name = node.property.name;
      if (!REACT_EXPORTS.has(name) && !isTypeOnlyParent(parent))
        warn(node.start, `\`${node.object.name}.${name}\` is not provided by \`${moduleName}/react\`: dialect: 'react' runs components once and has no reconciler.`);
    }

    if (dialect && node.type === 'ReturnStatement' && node.argument && scope.inHook()) {
      hookResult(node.argument, node, scope);
      return;
    }

    // A component runs once, so a result that chooses on a prop or state is a function the parent tracks.
    if (dialect && node.type === 'ReturnStatement' && node.argument && scope.fnScope()?.component) {
      const result = unwrap(node.argument);
      if ((result.type === 'ConditionalExpression' || result.type === 'LogicalExpression') && readsReactive(result, node, scope)) {
        wrap(node.argument, '() => (', ')');
        visit(node.argument, node, scope);
        return;
      }
    }

    if (dialect && node.type === 'IfStatement' && !scope.inHook() && scope.fnScope()?.component && returnsEarly(node.consequent) && readsReactive(node.test, node, scope))
      warn(node.start, 'This early return depends on a prop or state, but a component runs once: the result does not change when the value does. Render the branches in JSX instead, for example `{cond && <A />}`.');

    // `typeof children === 'function'` tells a render function from an element; an element descriptor is a function too.
    if (dialect && node.type === 'BinaryExpression' && /^[!=]==?$/.test(node.operator)) {
      const [l, r] = [node.left, node.right];
      const test = l.type === 'UnaryExpression' && l.operator === 'typeof' && r.type === 'Literal' && r.value === 'function' ? l : r.type === 'UnaryExpression' && r.operator === 'typeof' && l.type === 'Literal' && l.value === 'function' ? r : null;
      if (test) {
        const call = node.operator[0] === '!' ? '!$isFn(' : '$isFn(';
        inserts.push({ pos: node.start, text: call, del: test.argument.start - node.start, bias: -1 });
        visit(test.argument, test, scope);
        inserts.push({ pos: test.argument.end, text: ')', del: node.end - test.argument.end, bias: 1 });
        return;
      }
    }

    // React synthetic event methods read the native event.
    if (dialect && node.type === 'CallExpression' && node.callee.type === 'MemberExpression' && !node.callee.computed && node.callee.property.type === 'Identifier' && node.arguments.length === 0) {
      const helper = SYNTHETIC_EVENT.get(node.callee.property.name);
      if (helper) {
        const target = node.callee.object;
        inserts.push({ pos: node.start, text: `${helper}(`, bias: -1 });
        visit(target, node.callee, scope);
        inserts.push({ pos: target.end, text: ')', del: node.end - target.end, bias: 1 });
        return;
      }
    }

    if (dialect && node.type === 'CallExpression') {
      const name = calleeName(node);
      if (UNSUPPORTED_HOOKS.has(name)) warn(node.start, `\`${name}\` needs React's scheduler and is not supported by dialect: 'react'.`);
      if (name === 'useCallback') {
        useCallback(node, scope);
        return;
      }
      if (isCustomHook(node, scope)) {
        hookCall(node, parent, scope);
        return;
      }
      if (EFFECT_HOOKS.has(name)) {
        const deps = node.arguments[1];
        if (deps && deps.type !== 'SpreadElement' && !(deps.type === 'Identifier' && deps.name === 'undefined')) wrap(deps, '() => (', ')');
        const cb = node.arguments[0];
        if (name !== 'useMemo' && cb && isFunctionLike(cb) && cb.body?.type === 'BlockStatement') {
          visit(node.callee, node, scope);
          const outer = effect;
          const mine = (effect = { fn: cb, outer: scope, depth: 0, names: new Set() });
          visit(cb, node, scope);
          effect = outer;
          if (mine.names.size) inserts.push({ pos: cb.body.start + 1, text: ` ${[...mine.names].map((n) => `const ${n}$e = ${n}();`).join(' ')}` });
          for (const a of node.arguments.slice(1)) visit(a, node, scope);
          return;
        }
      }
    }

    // React-style deps: `useEffect(fn, [a, b])` becomes `useEffect(fn, () => [a(), b()])`, so the
    // listed getters are read inside the effect and tracked instead of being read once here.
    if (!dialect && node.type === 'CallExpression' && node.callee.type === 'Identifier' && DEPS_FNS.has(node.callee.name)) {
      const deps = node.arguments[1];
      if (deps?.type === 'ArrayExpression') inserts.push({ pos: deps.start, text: '() => ' });
    }

    forEachChild(node, (c) => visit(c, node, scope));
  };

  /**
   * A spread onto a component must be a bag of getters; onto an element, an object `spread` can apply.
   * Props bags pass through to components, and are unpacked for elements.
   */
  const isComponentTag = (n: JSXElement): boolean => {
    const nm = n.openingElement.name;
    return nm.type === 'JSXMemberExpression' || (nm.type === 'JSXIdentifier' && /^[A-Z]/.test(nm.name));
  };

  const markBranches = (e: Expression): void => {
    const x = unwrap(e);
    if (x.type === 'JSXElement') {
      inserts.push({ pos: x.start, text: ELEMENT_MARK, bias: -1 });
      descriptors.add(x.openingElement);
    } else if (x.type === 'ConditionalExpression') {
      markBranches(x.consequent);
      markBranches(x.alternate);
    } else if (x.type === 'LogicalExpression') markBranches(x.right);
  };

  /** Marks the elements a function returns, leaving the functions nested in it alone. */
  const markReturned = (fn: FunctionNode): void => {
    const mark = (e: Node | null | undefined): void => {
      const x = e && unwrap(e as Expression);
      if (x?.type === 'JSXElement') {
        inserts.push({ pos: x.start, text: ELEMENT_MARK, bias: -1 });
        descriptors.add(x.openingElement);
      }
    };
    const scan = (n: Node): void => {
      if (isFunctionLike(n)) return;
      if (n.type === 'ReturnStatement') mark(n.argument);
      else forEachChild(n, scan);
    };
    const body = fn.body as Node | null | undefined;
    if (body?.type === 'BlockStatement') for (const st of body.body) scan(st);
    else mark(body);
  };

  const visitOpening = (node: JSXOpeningElement, scope: Scope): void => {
    const nm = node.name;
    const component = nm.type === 'JSXMemberExpression' || (nm.type === 'JSXIdentifier' && /^[A-Z]/.test(nm.name)) || descriptors.has(node);
    for (const a of node.attributes) {
      if (a.type !== 'JSXSpreadAttribute') {
        const text = !component && a.name.type === 'JSXIdentifier' && /^(aria|data)-/.test(a.name.name) && a.value?.type === 'JSXExpressionContainer' && a.value.expression.type !== 'JSXEmptyExpression';
        if (text) wrap((a.value as { expression: Node }).expression, '$str(', ')');
        if (!component && a.name.type === 'JSXIdentifier' && a.name.name === 'onChange' && a.value?.type === 'JSXExpressionContainer' && a.value.expression.type !== 'JSXEmptyExpression') {
          const expr = a.value.expression as Node;
          inserts.push({ pos: a.start, text: '{...$onChange(', del: expr.start - a.start, bias: -1 });
          visit(expr, a.value, scope);
          inserts.push({ pos: expr.end, text: ')}', del: a.end - expr.end, bias: 1 });
          continue;
        }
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
  top.fn = true;
  declareStatements(top, program.body);
  for (const st of program.body) visit(st, undefined, top);

  if (!inserts.length) return { code, inserts, textual, shorthand, diagnostics };
  inserts.sort((a, b) => a.pos - b.pos || (a.bias ?? 0) - (b.bias ?? 0));
  let out = '';
  let last = 0;
  for (const ins of inserts) {
    out += code.slice(last, ins.pos) + ins.text;
    last = ins.pos + (ins.del ?? 0);
  }
  out += code.slice(last);
  return { code: out, inserts, textual, shorthand, diagnostics };
}

/** Maps an offset in unwrapped code back to the original text. */
export function toOriginal(pos: number, inserts: readonly Insert[]): number {
  let shift = 0;
  for (const ins of inserts) {
    const at = ins.pos + shift;
    if (at >= pos) break;
    if (pos < at + ins.text.length) return ins.pos;
    shift += ins.text.length - (ins.del ?? 0);
  }
  return pos - shift;
}
