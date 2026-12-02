import { isThenable } from './util';

/** A query or path value as it comes out of the URL: one string, repeated keys, or absent. */
export type Raw = string | string[] | undefined;

export type Parsed<T> = { ok: true; value: T } | { ok: false; error: string };

/**
 * One typed value of a path or query. `D` is `true` when the field has a default, so reading it
 * never yields `undefined`.
 */
export interface Field<T = unknown, D extends boolean = boolean> {
  readonly hasDefault: D;
  readonly fallback: T | undefined;
  /** An absent value gives the default; a present one that does not fit gives `ok: false`. */
  parse(raw: Raw): Parsed<T | undefined>;
  format(value: T): Raw;
}

/** The part of the Standard Schema v1 contract (zod, valibot, ArkType, ...) the router reads. */
export interface StandardSchemaV1<Input = unknown, Output = Input> {
  readonly '~standard': {
    readonly version: 1;
    readonly vendor: string;
    readonly validate: (value: unknown) => StandardResult<Output> | Promise<StandardResult<Output>>;
    readonly types?: { readonly input: Input; readonly output: Output } | undefined;
  };
}

export type StandardResult<Output> =
  | { readonly value: Output; readonly issues?: undefined }
  | { readonly issues: ReadonlyArray<{ readonly message: string }> };

/** What `params` and `query` accept: a record of `p.*` fields, a Standard Schema, or a function. */
export type SchemaSpec = Record<string, Field<any, any>> | StandardSchemaV1<any, any> | ((raw: Record<string, Raw>) => unknown);

type Simplify<T> = { [K in keyof T]: T[K] } & {};

export type FieldValue<F> = F extends Field<infer T, any> ? T : never;
export type FieldOut<F> = F extends Field<infer T, infer D> ? ([D] extends [true] ? T : T | undefined) : never;

/** The value type a spec produces. */
export type SpecOut<S> = S extends undefined
  ? {}
  : S extends StandardSchemaV1<any, infer O>
    ? O
    : S extends (raw: any) => infer O
      ? O
      : S extends Record<string, Field<any, any>>
        ? Simplify<{ [K in keyof S]: FieldOut<S[K]> }>
        : {};

const BAD = Symbol('bad');
type Bad = typeof BAD;

const toArray = (raw: Raw): string[] => (raw === undefined ? [] : Array.isArray(raw) ? raw : [raw]);
const first = (raw: Raw): string | undefined => (Array.isArray(raw) ? raw[0] : raw);

function make<T, D extends boolean>(
  def: T | undefined,
  hasDefault: D,
  decode: (s: string) => T | Bad,
  encode: (v: T) => string,
  emptyIsValue = false,
): Field<T, D> {
  return {
    hasDefault,
    fallback: def,
    parse(raw) {
      const s = first(raw);
      if (s === undefined || (s === '' && !emptyIsValue)) return { ok: true, value: def };
      const v = decode(s);
      return v === BAD ? { ok: false, error: `invalid value "${s}"` } : { ok: true, value: v };
    },
    format: (v) => encode(v),
  };
}

type Has<O, K extends string> = O extends { [P in K]: infer V } ? ([V] extends [undefined] ? false : true) : false;

export interface StringOptions {
  default?: string;
  minLength?: number;
  maxLength?: number;
  pattern?: RegExp;
}

export interface NumberOptions {
  default?: number;
  min?: number;
  max?: number;
}

function string<O extends StringOptions>(o?: O): Field<string, Has<O, 'default'>> {
  return make<string, any>(
    o?.default,
    o?.default !== undefined,
    (s) =>
      (o?.minLength === undefined || s.length >= o.minLength) &&
      (o?.maxLength === undefined || s.length <= o.maxLength) &&
      (!o?.pattern || o.pattern.test(s))
        ? s
        : BAD,
    (v) => v,
    true,
  );
}

const inRange = (n: number, o?: NumberOptions): boolean => (o?.min === undefined || n >= o.min) && (o?.max === undefined || n <= o.max);

function number<O extends NumberOptions>(o?: O): Field<number, Has<O, 'default'>> {
  return make<number, any>(
    o?.default,
    o?.default !== undefined,
    (s) => {
      const n = Number(s);
      return Number.isFinite(n) && inRange(n, o) ? n : BAD;
    },
    String,
  );
}

function int<O extends NumberOptions>(o?: O): Field<number, Has<O, 'default'>> {
  return make<number, any>(
    o?.default,
    o?.default !== undefined,
    (s) => (/^-?\d+$/.test(s) && inRange(+s, o) ? +s : BAD),
    String,
  );
}

function boolean<O extends { default?: boolean }>(o?: O): Field<boolean, Has<O, 'default'>> {
  return make<boolean, any>(
    o?.default,
    o?.default !== undefined,
    (s) => (s === '' || s === 'true' || s === '1' ? true : s === 'false' || s === '0' ? false : BAD),
    (v) => (v ? 'true' : 'false'),
    true,
  );
}

function oneOf<const V extends readonly string[], O extends { default?: V[number] }>(values: V, o?: O): Field<V[number], Has<O, 'default'>> {
  return make<V[number], any>(o?.default, o?.default !== undefined, (s) => (values.includes(s) ? s : BAD), (v) => v);
}

function json<T = unknown, O extends { default?: T } = {}>(o?: O): Field<T, Has<O, 'default'>> {
  return make<T, any>(
    o?.default,
    o?.default !== undefined,
    (s) => {
      try {
        return JSON.parse(s) as T;
      } catch {
        return BAD;
      }
    },
    (v) => JSON.stringify(v),
  );
}

/** A value of your own type: `decode` throws or returns `undefined` for input that does not fit. */
function custom<T, O extends { default?: T }>(decode: (s: string) => T | undefined, encode: (v: T) => string, o?: O): Field<T, Has<O, 'default'>> {
  return make<T, any>(
    o?.default,
    o?.default !== undefined,
    (s) => {
      try {
        const v = decode(s);
        return v === undefined ? BAD : v;
      } catch {
        return BAD;
      }
    },
    encode,
  );
}

export interface ArrayOptions<T> {
  default?: T[];
  /** `repeat`: `?tag=a&tag=b` (default). `comma`: `?tag=a,b`. */
  format?: 'repeat' | 'comma';
}

function array<T>(item: Field<T, any>, o: ArrayOptions<T> = {}): Field<T[], true> {
  const comma = o.format === 'comma';
  const def = o.default ?? [];
  return {
    hasDefault: true,
    fallback: def,
    parse(raw) {
      if (raw === undefined) return { ok: true, value: def };
      const parts = (comma ? toArray(raw).flatMap((s) => s.split(',')) : toArray(raw)).filter((s) => s !== '');
      const out: T[] = [];
      for (const part of parts) {
        const r = item.parse(part);
        if (!r.ok || r.value === undefined) return { ok: false, error: `invalid item "${part}"` };
        out.push(r.value);
      }
      return { ok: true, value: out };
    },
    format(v) {
      const items = v.map((x) => item.format(x) as string);
      if (!items.length) return undefined;
      return comma ? items.join(',') : items;
    },
  };
}

/** Typed path and query fields. Each gives a value of its type, or the default when the URL has none. */
export const p = { string, number, int, boolean, enum: oneOf, array, json, custom };

/** A compiled `params` or `query` spec. */
export interface Compiled {
  /** Names of the fields of a record spec; `null` for a Standard Schema or a function. */
  readonly keys: readonly string[] | null;
  parse(raw: Record<string, Raw>): { ok: boolean; value: Record<string, unknown> };
  /** Raw values for `values`. With `strip`, a field equal to its default is left out. */
  format(values: Record<string, unknown>, strip: boolean): Record<string, Raw>;
}

/** A value outside a schema: strings as they are, arrays item by item, anything else as JSON. */
export function looseFormat(v: unknown): Raw {
  if (v === undefined || v === null) return undefined;
  if (Array.isArray(v)) return v.map((x) => (typeof x === 'string' ? x : String(looseFormat(x))));
  if (typeof v === 'object') return JSON.stringify(v);
  return String(v);
}

const same = (a: Raw, b: Raw): boolean => JSON.stringify(a) === JSON.stringify(b);

export function isStandard(spec: unknown): spec is StandardSchemaV1 {
  return typeof spec === 'object' && spec !== null && typeof (spec as StandardSchemaV1)['~standard']?.validate === 'function';
}

function loose(values: Record<string, unknown>): Record<string, Raw> {
  const out: Record<string, Raw> = {};
  for (const k in values) {
    const raw = looseFormat(values[k]);
    if (raw !== undefined) out[k] = raw;
  }
  return out;
}

/** Throws for a Standard Schema that validates asynchronously: matching a URL is synchronous. */
function validate(spec: StandardSchemaV1, input: unknown): StandardResult<unknown> {
  const result = spec['~standard'].validate(input);
  if (isThenable(result)) throw new Error('@surgijs/router: asynchronous schemas are not supported in params and query');
  return result;
}

export function compileSpec(spec: SchemaSpec): Compiled {
  if (isStandard(spec)) {
    return {
      keys: null,
      parse(raw) {
        const r = validate(spec, raw);
        if (!r.issues) return { ok: true, value: (r.value ?? {}) as Record<string, unknown> };
        // Defaults and `catch` of the schema give the fallback for input that fails.
        const empty = validate(spec, {});
        return { ok: false, value: (empty.issues ? {} : empty.value ?? {}) as Record<string, unknown> };
      },
      format: (values) => loose(values),
    };
  }
  if (typeof spec === 'function') {
    return {
      keys: null,
      parse(raw) {
        try {
          return { ok: true, value: (spec(raw) ?? {}) as Record<string, unknown> };
        } catch {
          return { ok: false, value: {} };
        }
      },
      format: (values) => loose(values),
    };
  }
  const fields = spec as Record<string, Field<any, any>>;
  const keys = Object.keys(fields);
  return {
    keys,
    parse(raw) {
      let ok = true;
      const value: Record<string, unknown> = {};
      for (const k of keys) {
        const r = fields[k]!.parse(raw[k]);
        if (r.ok) {
          if (r.value !== undefined) value[k] = r.value;
        } else {
          ok = false;
          const fallback = fields[k]!.fallback;
          if (fallback !== undefined) value[k] = fallback;
        }
      }
      return { ok, value };
    },
    format(values, strip) {
      const out: Record<string, Raw> = {};
      for (const k in values) {
        const f = fields[k] as Field<any, any> | undefined;
        const v = values[k];
        if (v === undefined || v === null) continue;
        const raw = f ? f.format(v) : looseFormat(v);
        if (raw === undefined) continue;
        if (strip && f?.hasDefault && same(raw, f.format(f.fallback))) continue;
        out[k] = raw;
      }
      return out;
    },
  };
}
