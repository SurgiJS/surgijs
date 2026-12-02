import type { Raw } from './schema';

export type Params = Record<string, string>;

export const STATIC = 0;
export const PARAM = 1;
export const OPTIONAL = 2;
export const SPLAT = 3;

export interface Segment {
  kind: 0 | 1 | 2 | 3;
  /** The literal for a static segment, the name otherwise (`'*'` for an unnamed splat). */
  name: string;
}

/** `/users/:id/files/*path`: static segments, `:param`, trailing `:param?` and a trailing `*splat`. */
export function parsePattern(pattern: string): Segment[] {
  const segs: Segment[] = [];
  for (const part of pattern.split('/')) {
    if (!part) continue;
    const last = segs[segs.length - 1];
    if (last && last.kind === SPLAT) throw new Error(`@surgijs/router: a splat must be the last segment in "${pattern}"`);
    if (part[0] === '*') segs.push({ kind: SPLAT, name: part.slice(1) || '*' });
    else if (part[0] === ':') {
      const optional = part.endsWith('?');
      const name = part.slice(1, optional ? -1 : undefined);
      if (!name) throw new Error(`@surgijs/router: empty parameter name in "${pattern}"`);
      segs.push({ kind: optional ? OPTIONAL : PARAM, name });
    } else segs.push({ kind: STATIC, name: part });
    if (last && last.kind === OPTIONAL && segs[segs.length - 1]!.kind !== OPTIONAL && part[0] !== '*') {
      throw new Error(`@surgijs/router: an optional parameter must come last in "${pattern}"`);
    }
  }
  return segs;
}

export function patternOf(segs: readonly Segment[]): string {
  return '/' + segs.map((s) => (s.kind === STATIC ? s.name : s.kind === PARAM ? ':' + s.name : s.kind === OPTIONAL ? `:${s.name}?` : '*' + (s.name === '*' ? '' : s.name))).join('/');
}

const WEIGHT = [4, 3, 2, 1] as const;

/** Specificity of a pattern per segment: static beats `:param` beats `:param?` beats `*`. */
export const scoreOf = (segs: readonly Segment[]): number[] => segs.map((s) => WEIGHT[s.kind]);

/** Orders by specificity at the first differing segment; with a common prefix the shorter pattern wins. */
export function compareScores(a: readonly number[], b: readonly number[]): number {
  const n = Math.min(a.length, b.length);
  for (let i = 0; i < n; i++) if (a[i] !== b[i]) return b[i]! - a[i]!;
  return a.length - b.length;
}

function decode(s: string): string {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
}

/** Path segments, decoded one at a time so an encoded `/` stays inside its segment. Trailing slashes do not count. */
export function splitPath(path: string): string[] {
  const out: string[] = [];
  for (const part of path.split('/')) if (part) out.push(decode(part));
  return out;
}

export function matchSegments(segs: readonly Segment[], parts: readonly string[], caseSensitive: boolean): Params | null {
  const params: Params = {};
  let i = 0;
  for (const s of segs) {
    if (s.kind === SPLAT) {
      params[s.name] = parts
        .slice(i)
        .map((p) => p.replace(/\//g, '%2F'))
        .join('/');
      return params;
    }
    if (i >= parts.length) {
      if (s.kind === OPTIONAL) continue;
      return null;
    }
    const part = parts[i++]!;
    if (s.kind === STATIC) {
      if (caseSensitive ? part !== s.name : part.toLowerCase() !== s.name.toLowerCase()) return null;
    } else if (s.name !== '__proto__') params[s.name] = part;
  }
  return i === parts.length ? params : null;
}

/** Matches `pathname` against one pattern, outside of any route table. */
export function matchPath(pattern: string, pathname: string, options: { caseSensitive?: boolean } = {}): Params | null {
  return matchSegments(parsePattern(pattern), splitPath(pathname), options.caseSensitive ?? false);
}

/** The path for `segs` with `params` filled in and percent-encoded. A missing required value throws. */
export function buildPath(segs: readonly Segment[], params: Record<string, unknown>): string {
  let out = '';
  for (const s of segs) {
    if (s.kind === STATIC) out += '/' + encodeURIComponent(s.name);
    else {
      const v = params[s.name];
      if (v === undefined || v === null || v === '') {
        if (s.kind === PARAM) throw new Error(`@surgijs/router: missing path parameter "${s.name}"`);
        break;
      }
      const text = String(v);
      out += '/' + (s.kind === SPLAT ? text.split('/').map((p) => encodeURIComponent(p).replace(/%252F/gi, '%2F')).join('/') : encodeURIComponent(text));
    }
  }
  return out || '/';
}

export function parseQuery(search: string): Record<string, string | string[]> {
  const out: Record<string, string | string[]> = {};
  for (const [k, v] of new URLSearchParams(search)) {
    if (k === '__proto__') continue;
    const prev = out[k];
    if (prev === undefined) out[k] = v;
    else if (Array.isArray(prev)) prev.push(v);
    else out[k] = [prev, v];
  }
  return out;
}

/** `?a=1&b=2&b=3`, or `''` when nothing is left. */
export function stringifyQuery(query: Record<string, Raw>): string {
  const params = new URLSearchParams();
  for (const k in query) {
    const v = query[k];
    if (v === undefined) continue;
    if (Array.isArray(v)) for (const item of v) params.append(k, item);
    else params.append(k, v);
  }
  const s = params.toString();
  return s ? '?' + s : '';
}

export interface UrlParts {
  path: string;
  /** With the leading `?`, or empty. */
  search: string;
  /** With the leading `#`, or empty. */
  hash: string;
}

const KEEP = /%(24|26|2B|2C|3A|3B|3D|40|5B|5D|5E|7C)/g;

/**
 * One spelling per path, the one a browser shows in `location.pathname`: each segment is decoded and
 * encoded again, so `/t/café` and `/t/caf%C3%A9` are the same path and `%2F` stays inside its segment.
 * A run of leading slashes or backslashes becomes one slash, so a path never reads as `//host`.
 */
export function normalizePath(path: string): string {
  const body = path.replace(/^[\\/]+/, '');
  return '/' + body.split('/').map((seg) => encodeURIComponent(decode(seg)).replace(KEEP, (m) => decodeURIComponent(m))).join('/');
}

export function splitUrl(url: string): UrlParts {
  const h = url.indexOf('#');
  const hash = h < 0 ? '' : url.slice(h);
  const rest = h < 0 ? url : url.slice(0, h);
  const q = rest.indexOf('?');
  const search = q < 0 ? '' : rest.slice(q);
  const path = q < 0 ? rest : rest.slice(0, q);
  return { path: normalizePath(path), search: search === '?' ? '' : search, hash: hash === '#' ? '' : hash };
}

export const joinUrl = (u: UrlParts): string => u.path + u.search + u.hash;

/**
 * Resolves `to` against the current location: `/x` is absolute, `x` and `./x` extend the current path,
 * `..` removes a segment, `?q=1` replaces the query and `#id` the hash. A trailing slash on the
 * current path does not change the result. `//host` and targets that start with a backslash throw:
 * browsers read them as another origin.
 */
export function resolveUrl(to: string, from: UrlParts): string {
  if (/^[\\/][\\/]|^\\/.test(to)) throw new Error(`@surgijs/router: "${to}" leaves the site; a target must not start with // or a backslash`);
  if (to === '') return joinUrl(from);
  if (to[0] === '#') return from.path + from.search + (to === '#' ? '' : to);
  if (to[0] === '?') return from.path + (to === '?' ? '' : to);
  if (to[0] === '/') return joinUrl(splitUrl(to));
  const target = splitUrl('/' + to);
  const stack = from.path.split('/').filter(Boolean);
  for (const part of target.path.split('/')) {
    if (!part || part === '.') continue;
    if (part === '..') stack.pop();
    else stack.push(part);
  }
  return '/' + stack.join('/') + target.search + target.hash;
}

/** `#id` for `id` or `#id`; empty stays empty. */
export const hashSuffix = (hash: string): string => (hash === '' ? '' : hash[0] === '#' ? hash : '#' + hash);
