import type { Router, RouterState } from './router';

/** A primary-button click with no modifier that nothing has handled. */
export function isPlainClick(e: MouseEvent): boolean {
  return !e.defaultPrevented && e.button === 0 && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey;
}

/** An anchor the browser must handle itself: another window, a download, `rel="external"` or `data-native`. */
export function isNativeAnchor(a: Element): boolean {
  const target = a.getAttribute('target');
  return (
    (target !== null && target !== '' && target !== '_self') ||
    a.hasAttribute('download') ||
    a.hasAttribute('data-native') ||
    /(^|\s)external(\s|$)/.test(a.getAttribute('rel') ?? '')
  );
}

/**
 * Turns clicks on `<a href>` into router navigations. The anchor is found in the event's composed
 * path, so links inside shadow roots work (an anchor in a closed root is not visible to the document).
 * Modified clicks, other targets, downloads, `rel="external"`, `data-native` and URLs outside the
 * router are left to the browser. `data-replace` on the anchor rewrites the current entry.
 */
export function interceptLinks(router: Router, target: EventTarget = document): () => void {
  const onClick = (e: Event): void => {
    if (!isPlainClick(e as MouseEvent)) return;
    let anchor: HTMLAnchorElement | undefined;
    for (const node of e.composedPath()) {
      const el = node as HTMLAnchorElement;
      if (el.localName === 'a' && typeof el.href === 'string' && el.hasAttribute('href')) {
        anchor = el;
        break;
      }
    }
    if (!anchor || isNativeAnchor(anchor)) return;
    let url: string | null;
    try {
      url = router.history.fromHref(new URL(anchor.href, location.href));
    } catch {
      return;
    }
    if (url === null) return;
    e.preventDefault();
    router.navigate(url, { replace: anchor.hasAttribute('data-replace') }).catch((err) => console.error('[@surgijs/router]', err));
  };
  target.addEventListener('click', onClick);
  return () => target.removeEventListener('click', onClick);
}

/**
 * Scrolls to the element a hash names, else to the top. Pass it as the `scroll` option;
 * back and forward are left to the browser.
 */
export function autoScroll(to: RouterState, _from: RouterState | null, info: { pop: boolean }): void {
  if (info.pop) return;
  if (to.hash) {
    let id = to.hash.slice(1);
    try {
      id = decodeURIComponent(id);
    } catch {
      // Keep the raw id.
    }
    const el = document.getElementById(id);
    if (el) {
      el.scrollIntoView();
      return;
    }
  }
  scrollTo(0, 0);
}
