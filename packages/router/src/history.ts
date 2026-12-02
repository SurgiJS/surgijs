export interface HistoryLocation {
  /** Path, query and hash as the router sees them: `/users/42?tab=posts#bio`. */
  url: string;
  state: unknown;
}

/**
 * Where the router keeps its location. A driver maps the router's own URL (`/users/42?x=1`) to a
 * place in the browser: the path, the hash or memory.
 */
export interface HistoryDriver {
  /** `memory` drivers work without a DOM; the router leaves `<a>` clicks to the application for them. */
  readonly kind: 'browser' | 'memory';
  read(): HistoryLocation;
  push(url: string, state?: unknown): void;
  replace(url: string, state?: unknown): void;
  go(delta: number): void;
  /** `delta` is the number of entries moved: negative for back. */
  listen(callback: (location: HistoryLocation, delta: number) => void): () => void;
  /** The `href` for an anchor that navigates to `url`. */
  href(url: string): string;
  /** The router URL an absolute `href` stands for, or `null` when it leaves this router. */
  fromHref(url: URL): string | null;
}

interface Entry {
  i: number;
  s: unknown;
}

const entryOf = (state: unknown): Entry | null =>
  state && typeof state === 'object' && typeof (state as Entry).i === 'number' ? (state as Entry) : null;

/** Keeps an entry index in `history.state`, so a back or forward move reports how far it went. */
function browser(
  place: (url: string) => string,
  read: () => string | null,
  fromHref: (url: URL) => string | null,
): HistoryDriver {
  let index = 0;
  const location = (): HistoryLocation => ({ url: read() ?? '/', state: entryOf(history.state)?.s });
  return {
    kind: 'browser',
    read() {
      const entry = entryOf(history.state);
      if (entry) index = entry.i;
      else history.replaceState({ i: (index = 0) }, '');
      return location();
    },
    push(url, state) {
      history.pushState({ i: ++index, s: state }, '', place(url));
    },
    replace(url, state) {
      history.replaceState({ i: index, s: state }, '', place(url));
    },
    go: (delta) => history.go(delta),
    listen(callback) {
      const onPop = () => {
        const entry = entryOf(history.state);
        // An entry the router did not create (a hand-edited hash) counts as one step forward.
        const i = entry ? entry.i : index + 1;
        if (!entry) history.replaceState({ i }, '');
        const delta = i - index;
        index = i;
        // A hash the router does not own (`<a href="#section">` under a `#!` prefix or a `key`) is not a navigation.
        if (read() === null) return;
        callback(location(), delta);
      };
      window.addEventListener('popstate', onPop);
      return () => window.removeEventListener('popstate', onPop);
    },
    href: place,
    fromHref,
  };
}

const trimBase = (base: string | undefined): string => (base ?? '').replace(/\/+$/, '').replace(/^(?!\/)(?=.)/, '/');

export interface SlashHistoryOptions {
  /** A path prefix the application lives under, such as `/admin`. */
  base?: string;
}

/** Real paths through the History API: `/users/42?tab=posts#bio`. */
export function slashHistory(options: SlashHistoryOptions = {}): HistoryDriver {
  const base = trimBase(options.base);
  const strip = (path: string): string | null => {
    if (!base) return path;
    if (path === base) return '/';
    return path.startsWith(base + '/') ? path.slice(base.length) : null;
  };
  return browser(
    (url) => base + url,
    () => (strip(location.pathname) ?? '/') + location.search + location.hash,
    (url) => {
      if (url.origin !== location.origin) return null;
      const path = strip(url.pathname);
      return path === null ? null : path + url.search + url.hash;
    },
  );
}

/** How a hash holds the router URL. */
export interface HashCodec {
  /** The router URL in `hash` (which starts with `#`, or is empty), or `null` when it holds none. */
  parse(hash: string): string | null;
  /** The next hash for `url`, given the current one. */
  format(url: string, hash: string): string;
}

export interface HashHistoryOptions {
  /** What comes before the URL in the hash: `#` (default), `#!` or `#/app`. */
  prefix?: string;
  /**
   * The router owns one `key=value` pair of the hash and leaves the others alone, so several routers
   * and the host page can share it: `#checkout=%2Fstep%2F2`. Ignores `prefix`.
   */
  key?: string;
  codec?: HashCodec;
}

const withSlash = (url: string): string => (url.startsWith('/') ? url : '/' + url);

function prefixCodec(prefix: string): HashCodec {
  return {
    parse: (hash) => (hash.startsWith(prefix) ? withSlash(hash.slice(prefix.length)) : null),
    format: (url) => prefix + url,
  };
}

function keyCodec(key: string): HashCodec {
  const pairs = (hash: string): string[] => hash.slice(1).split('&').filter(Boolean);
  const owns = (pair: string): boolean => pair.startsWith(key + '=');
  return {
    parse(hash) {
      const pair = pairs(hash).find(owns);
      if (!pair) return null;
      try {
        return withSlash(decodeURIComponent(pair.slice(key.length + 1)));
      } catch {
        return null;
      }
    },
    format(url, hash) {
      const mine = `${key}=${encodeURIComponent(url)}`;
      const rest = pairs(hash);
      const at = rest.findIndex(owns);
      if (at < 0) rest.push(mine);
      else rest[at] = mine;
      return '#' + rest.join('&');
    },
  };
}

/** The router URL lives in `location.hash`, so a static host needs no rewrites. */
export function hashHistory(options: HashHistoryOptions = {}): HistoryDriver {
  const codec = options.codec ?? (options.key ? keyCodec(options.key) : prefixCodec(options.prefix ?? '#'));
  return browser(
    (url) => location.pathname + location.search + codec.format(url, location.hash),
    () => codec.parse(location.hash),
    (url) => {
      if (url.origin !== location.origin || url.pathname !== location.pathname || url.search !== location.search) return null;
      return codec.parse(url.hash);
    },
  );
}

/** History in memory, for servers and tests. `go` notifies listeners at once. */
export function memoryHistory(initial = '/'): HistoryDriver {
  const entries: HistoryLocation[] = [{ url: withSlash(initial), state: undefined }];
  let at = 0;
  const listeners = new Set<(location: HistoryLocation, delta: number) => void>();
  return {
    kind: 'memory',
    read: () => entries[at]!,
    push(url, state) {
      entries.splice(at + 1, entries.length, { url, state });
      at++;
    },
    replace(url, state) {
      entries[at] = { url, state };
    },
    go(delta) {
      const next = Math.max(0, Math.min(entries.length - 1, at + delta));
      const moved = next - at;
      if (!moved) return;
      at = next;
      for (const listener of [...listeners]) listener(entries[at]!, moved);
    },
    listen(callback) {
      listeners.add(callback);
      return () => listeners.delete(callback);
    },
    href: (url) => url,
    fromHref: (url) => (typeof location !== 'undefined' && url.origin !== location.origin ? null : url.pathname + url.search + url.hash),
  };
}
