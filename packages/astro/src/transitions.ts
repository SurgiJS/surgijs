/**
 * Turns the declarative shadow roots in `root` into live ones. Astro's `<ClientRouter />` parses the
 * next page with `DOMParser`, and a parser that is not the document's own leaves
 * `<template shadowrootmode>` as an inert child instead of a shadow root.
 *
 * `setHTMLUnsafe` creates the roots the way the page parser does, so an element that attaches its
 * own root in its constructor still can. The host is parsed again on its own, because the context
 * element of `setHTMLUnsafe` never receives a root and a whole body would turn its scripts inert.
 * Browsers without it get an imperative root.
 */
export function expandShadowRoots(root: ParentNode): void {
  for (const template of root.querySelectorAll<HTMLTemplateElement>('template[shadowrootmode]')) {
    const host = template.parentNode;
    // A template inside a host that was parsed again is detached by now.
    if (!(host instanceof Element) || !template.isConnected || host.shadowRoot) continue;
    if (typeof host.setHTMLUnsafe === 'function') {
      const holder = host.ownerDocument.createElement('div');
      holder.setHTMLUnsafe(host.outerHTML);
      const parsed = holder.firstElementChild;
      if (parsed) {
        host.replaceWith(parsed);
        continue;
      }
    }
    try {
      const shadow = host.attachShadow({
        mode: template.getAttribute('shadowrootmode') === 'closed' ? 'closed' : 'open',
        delegatesFocus: template.hasAttribute('shadowrootdelegatesfocus'),
      });
      shadow.append(template.content);
      template.remove();
      expandShadowRoots(shadow);
    } catch {
      // A host that cannot take a shadow root keeps its template.
    }
  }
}

// The new document is expanded before the swap, so each element upgrades with its shadow root in place and hydrates it.
if (typeof document !== 'undefined') {
  document.addEventListener('astro:before-swap', (e) => expandShadowRoots((e as Event & { newDocument: Document }).newDocument));
}
