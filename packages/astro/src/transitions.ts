/**
 * Turns the declarative shadow roots in `root` into live ones. Astro's `<ClientRouter />` parses the
 * next page with `DOMParser`, and a parser that is not the document's own leaves
 * `<template shadowrootmode>` as an inert child instead of a shadow root.
 */
export function expandShadowRoots(root: ParentNode): void {
  for (const template of root.querySelectorAll<HTMLTemplateElement>('template[shadowrootmode]')) {
    const host = template.parentNode;
    if (!(host instanceof Element) || host.shadowRoot) continue;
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
