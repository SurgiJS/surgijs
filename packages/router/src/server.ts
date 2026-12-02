import type { JSX } from '@surgijs/core';
import { RouterProvider } from './core';
import type { Router, RouterSnapshot } from './router';
import { serializeSnapshot } from './snapshot';

/**
 * Wraps a server view so the routed components under it can read `router`:
 * `renderToString('x-app', withRouter(router, App))`. A router is made per request, so it
 * cannot be a module value the server view imports.
 */
export function withRouter<P>(router: Router, view: (props: P) => unknown): (props: P) => JSX.Element {
  return (props) => RouterProvider({ router, children: () => view(props) as JSX.Element });
}

/** The `<script type="application/json">` that carries the router's data to `readSnapshot()` in the browser. */
export function stateScript(router: Router, options: { sync?: boolean | string[]; id?: string } = {}): string {
  return serializeSnapshot(router.snapshot({ sync: options.sync }) as RouterSnapshot, options.id);
}

/**
 * A `Response` for a rendered page: the status of the matched route, or a redirect with the status
 * and location a guard, `redirect` or `load` chose. Wait for `router.ready()` before rendering.
 */
export function routerResponse(router: Router, html: string | ReadableStream<Uint8Array>, init: ResponseInit = {}): Response {
  const state = router.get();
  const headers = new Headers(init.headers);
  if (state.redirect) {
    headers.set('location', router.href(state.url));
    return new Response(null, { ...init, status: state.redirect.status, headers });
  }
  if (!headers.has('content-type')) headers.set('content-type', 'text/html; charset=utf-8');
  return new Response(html, { ...init, status: state.status, headers });
}
