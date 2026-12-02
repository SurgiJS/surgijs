import type { Router, RouteLocation, RouterState, StoreLike } from './router';
import { compileSpec, type Compiled, type Field, type FieldValue, type Raw, type SchemaSpec, type SpecOut } from './schema';
import {
  compareScores,
  matchSegments,
  parsePattern,
  parseQuery,
  patternOf,
  scoreOf,
  splitPath,
  type Params,
  type Segment,
} from './path';

type Simplify<T> = { [K in keyof T]: T[K] } & {};

/** A redirect from a guard, a `load` function or a route's `redirect`. Build one with `redirect()`. */
export class Redirect {
  constructor(
    readonly to: string | AnyRoute,
    readonly status: number,
    readonly options: { replace?: boolean; params?: Record<string, unknown>; query?: Record<string, unknown>; hash?: string } = {},
  ) {}
}

/**
 * `return redirect('/login')` from a guard, or `throw redirect('/login')` from `load`.
 * The status (302 by default) is what a server answers with.
 */
export function redirect(
  to: string | AnyRoute,
  init: number | { status?: number; replace?: boolean; params?: Record<string, unknown>; query?: Record<string, unknown>; hash?: string } = {},
): Redirect {
  const { status = 302, ...options } = typeof init === 'number' ? { status: init } : init;
  return new Redirect(to, status, options);
}

export interface RouteContext {
  /** The location being entered, matched and validated. */
  to: RouteLocation;
  /** The current location; `null` for the first navigation. */
  from: RouterState | null;
  params: Record<string, any>;
  query: Record<string, any>;
  /** Aborted when another navigation starts or the router is destroyed. */
  signal: AbortSignal;
  store: StoreLike | undefined;
  router: Router;
}

/** `false` cancels, a string or `redirect()` redirects, anything else continues. */
export type GuardResult = void | undefined | boolean | string | Redirect;
export type Guard = (ctx: RouteContext) => GuardResult | PromiseLike<GuardResult>;

export interface RouteDef {
  /**
   * `users`, `:id`, `:id?` (last only), `*rest` (last only) or `''` for an index route. Relative to the
   * parent; a path that starts with `/` is absolute. A route with children is not matched itself:
   * give it an index child.
   */
  path: string;
  /** The component to render, whatever the UI library takes. */
  component?: unknown;
  /** Loads the component before the route is entered; the module's `default` export, or the module itself. */
  lazy?: () => Promise<unknown>;
  /** Rendered in place of the route when `lazy` or `load` fails. */
  errorComponent?: unknown;
  children?: readonly RouteDef[];
  /** Attaches this route under `parent` without listing it in `parent.children`. */
  parent?: RouteDef;
  /** Typed path parameters: `p.*` fields, a Standard Schema or a function. Invalid values do not match. */
  params?: SchemaSpec;
  /** Typed query: invalid values fall back to the field default, unless `strictQuery` is set. */
  query?: SchemaSpec;
  /** An invalid query does not match the route. */
  strictQuery?: boolean;
  /** Where to go instead; a function receives the entering context. */
  redirect?: string | ((ctx: RouteContext) => string | Redirect);
  beforeEnter?: Guard | readonly Guard[];
  /** Data for the route, fetched in parallel with the other routes and `lazy`; read it with `useLoaderData`. */
  load?: (ctx: RouteContext) => unknown;
  /** Keys of store remotes to load before the route is entered, in parallel with `lazy` and `load`. */
  preload?: readonly string[];
  /** HTTP status of the page, 200 by default. */
  status?: number;
  meta?: Record<string, unknown>;
}

/** A route definition that carries the types of its parameters and query. */
export interface Route<P extends string = string, Pr = any, Q = any> extends RouteDef {
  readonly path: P;
  readonly '~params'?: Pr;
  readonly '~query'?: Q;
}

export type AnyRoute = Route<string, any, any>;

type Segments<P extends string> = P extends `${infer A}/${infer B}` ? A | Segments<B> : P;

/** `:id` gives `{ id: string }`, `:id?` an optional one, `*rest` a `rest` string. */
export type PathParams<P extends string> = Simplify<
  { [S in Segments<P> as S extends `:${string}?` ? never : S extends `:${infer N}` ? N : never]: string } & {
    [S in Segments<P> as S extends `:${infer N}?` ? N : never]?: string;
  } & { [S in Segments<P> as S extends `*${infer N}` ? (N extends '' ? '*' : N) : never]: string }
>;

type ParamsWithFields<Pa, PS> = Simplify<
  { [K in keyof Pa]: K extends keyof PS ? (undefined extends Pa[K] ? FieldValue<PS[K]> | undefined : FieldValue<PS[K]>) : Pa[K] } & {
    [K in Exclude<keyof PS, keyof Pa>]: FieldValue<PS[K]>;
  }
>;

type ParamsOf<P extends string, PS> = [PS] extends [undefined]
  ? PathParams<P>
  : PS extends Record<string, Field<any, any>>
    ? ParamsWithFields<PathParams<P>, PS>
    : Simplify<PathParams<P> & SpecOut<PS>>;

type ParentParams<Par> = Par extends Route<string, infer Pr, any> ? Pr : {};
type ParentQuery<Par> = Par extends Route<string, any, infer Q> ? Q : {};

/**
 * Declares a route with the types of its path parameters (inferred from `path`, refined by `params`) and
 * its query. Pass the result to `router.navigate`, `router.href` and the hooks to get them checked.
 * A route with `parent` takes the parent's parameters and query as well.
 */
export function defineRoute<
  const P extends string,
  PS extends SchemaSpec | undefined = undefined,
  QS extends SchemaSpec | undefined = undefined,
  Par extends AnyRoute | undefined = undefined,
>(
  def: Omit<RouteDef, 'path' | 'params' | 'query' | 'parent'> & { path: P; params?: PS; query?: QS; parent?: Par },
): Route<P, Simplify<ParentParams<Par> & ParamsOf<P, PS>>, Simplify<ParentQuery<Par> & SpecOut<QS>>> {
  return def as never;
}

/** The list a router takes. It exists for the types: a plain array works as well. */
export function defineRoutes<const R extends readonly RouteDef[]>(routes: R): R {
  return routes;
}

type ParamsIn<Pr> = { [K in keyof Pr]: Pr[K] extends string ? Pr[K] | number : Pr[K] };
type NeedsParams<T> = {} extends T ? false : true;

/** The parameters of a route declared with `defineRoute`. */
export type RouteParams<R> = R extends Route<string, infer Pr, any> ? Pr : Record<string, any>;
/** The query of a route declared with `defineRoute`. */
export type RouteQuery<R> = R extends Route<string, any, infer Q> ? Q : Record<string, any>;

/** Options of `navigate` and `href` for a route: its required parameters, its query and a hash. */
export type RouteArgs<R> = R extends Route<string, infer Pr, infer Q>
  ? (NeedsParams<Pr> extends true ? { params: ParamsIn<Pr> } : { params?: ParamsIn<Pr> }) & { query?: Partial<Q>; hash?: string }
  : never;

export class RouteRecord {
  component: unknown;
  lazy: (() => Promise<unknown>) | undefined;
  loading: Promise<void> | undefined;
  readonly errorComponent: unknown;
  readonly meta: Record<string, unknown>;
  readonly params: Compiled | null;
  readonly query: Compiled | null;
  readonly pattern: string;
  readonly score: number[];
  readonly children: RouteRecord[] = [];
  constructor(
    readonly id: number,
    readonly def: RouteDef,
    readonly parent: RouteRecord | null,
    readonly segs: Segment[],
  ) {
    this.component = def.component;
    this.lazy = def.lazy;
    this.errorComponent = def.errorComponent;
    this.meta = def.meta ?? {};
    this.params = def.params ? compileSpec(def.params) : null;
    this.query = def.query ? compileSpec(def.query) : null;
    this.pattern = patternOf(segs);
    this.score = scoreOf(segs);
  }

  /** The records from the outermost route down to this one. */
  get chain(): RouteRecord[] {
    const out: RouteRecord[] = [];
    for (let r: RouteRecord | null = this; r; r = r.parent) out.unshift(r);
    return out;
  }
}

export interface Match {
  route: RouteRecord;
  params: Record<string, any>;
}

export interface Found {
  chain: RouteRecord[];
  params: Record<string, any>;
  query: Record<string, any>;
}

export interface TableOptions {
  caseSensitive?: boolean;
  strictQuery?: boolean;
}

/** Applies the `params` and `query` specs of a chain to raw values. `null`: the chain does not match. */
function resolveChain(
  chain: RouteRecord[],
  rawParams: Params,
  search: string,
  strict: boolean,
): { params: Record<string, any>; query: Record<string, any> } | null {
  const params: Record<string, any> = { ...rawParams };
  for (const r of chain) {
    if (!r.params) continue;
    const res = r.params.parse(rawParams);
    if (!res.ok) return null;
    Object.assign(params, res.value);
  }
  const raw = parseQuery(search);
  if (!chain.some((r) => r.query)) return { params, query: raw };
  const query: Record<string, any> = {};
  for (const r of chain) {
    if (!r.query) continue;
    const res = r.query.parse(raw);
    if (!res.ok && (r.def.strictQuery ?? strict)) return null;
    Object.assign(query, res.value);
  }
  return { params, query };
}

const LOOSE = compileSpec({});

export class RouteTable {
  readonly records: RouteRecord[] = [];
  readonly byDef = new Map<RouteDef, RouteRecord>();
  private readonly statics = new Map<string, RouteRecord>();
  private readonly dynamic: RouteRecord[] = [];
  private readonly cs: boolean;
  private readonly strict: boolean;

  constructor(defs: readonly RouteDef[], options: TableOptions = {}) {
    this.cs = options.caseSensitive ?? false;
    this.strict = options.strictQuery ?? false;
    const attach = (def: RouteDef, parent: RouteRecord | null): void => {
      if (this.byDef.has(def)) return;
      const own = parsePattern(def.path);
      const segs = def.path.startsWith('/') || !parent ? own : [...parent.segs, ...own];
      const record = new RouteRecord(this.records.length, def, parent, segs);
      this.records.push(record);
      this.byDef.set(def, record);
      parent?.children.push(record);
      for (const child of def.children ?? []) attach(child, record);
    };
    // A route that names its parent is attached once that parent exists; its own children follow.
    let deferred: RouteDef[] = [];
    for (const def of defs) {
      if (def.parent) deferred.push(def);
      else attach(def, null);
    }
    while (deferred.length) {
      const next: RouteDef[] = [];
      for (const def of deferred) {
        const parent = this.byDef.get(def.parent!);
        if (parent) attach(def, parent);
        else next.push(def);
      }
      if (next.length === deferred.length) throw new Error(`@surgijs/router: the parent of route "${next[0]!.path}" is not part of the routes`);
      deferred = next;
    }
    for (const record of this.records) {
      if (record.children.length) continue;
      this.validate(record);
      if (record.segs.every((s) => s.kind === 0)) {
        const key = this.key(record.segs.map((s) => s.name));
        if (!this.statics.has(key)) this.statics.set(key, record);
      } else this.dynamic.push(record);
    }
    this.dynamic.sort((a, b) => compareScores(a.score, b.score));
  }

  private validate(record: RouteRecord): void {
    let tail = false;
    for (const s of record.segs) {
      if (tail) throw new Error(`@surgijs/router: "${record.pattern}" has a segment after an optional parameter or a splat`);
      if (s.kind === 2 || s.kind === 3) tail = true;
    }
  }

  private key(parts: readonly string[]): string {
    const joined = parts.join('/');
    return this.cs ? joined : joined.toLowerCase();
  }

  /** The most specific route for `path` whose parameters (and, in strict mode, query) are valid. */
  find(path: string, search: string): Found | null {
    const parts = splitPath(path);
    const hit = this.statics.get(this.key(parts));
    if (hit && matchSegments(hit.segs, parts, this.cs)) {
      const chain = hit.chain;
      const resolved = resolveChain(chain, {}, search, this.strict);
      if (resolved) return { chain, ...resolved };
    }
    for (const record of this.dynamic) {
      const raw = matchSegments(record.segs, parts, this.cs);
      if (!raw) continue;
      const chain = record.chain;
      const resolved = resolveChain(chain, raw, search, this.strict);
      if (resolved) return { chain, ...resolved };
    }
    return null;
  }

  /** Formats typed values with the specs of `chain`; keys no spec knows are written as they are. */
  formatQuery(chain: RouteRecord[], values: Record<string, unknown>, strip = true): Record<string, Raw> {
    const out: Record<string, Raw> = {};
    const rest: Record<string, unknown> = { ...values };
    for (const r of chain) {
      if (!r.query?.keys) continue;
      const own: Record<string, unknown> = {};
      for (const k of r.query.keys) {
        if (k in rest) {
          own[k] = rest[k];
          delete rest[k];
        }
      }
      Object.assign(out, r.query.format(own, strip));
    }
    const generic = chain.find((r) => r.query && !r.query.keys)?.query;
    Object.assign(out, generic ? generic.format(rest, strip) : LOOSE.format(rest, strip));
    return out;
  }

  formatParams(chain: RouteRecord[], values: Record<string, unknown>): Record<string, unknown> {
    const out: Record<string, unknown> = { ...values };
    for (const r of chain) {
      if (!r.params) continue;
      const formatted = r.params.format(values, false);
      for (const k in formatted) out[k] = formatted[k];
    }
    return out;
  }
}
