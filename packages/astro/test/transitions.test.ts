// @vitest-environment happy-dom
import { describe, expect, it, vi } from 'vitest';
import { expandShadowRoots } from '../src/transitions.ts';

const parse = (html: string): Document => new DOMParser().parseFromString(html, 'text/html');

describe('expandShadowRoots', () => {
  it('turns a declarative shadow root into a live one', () => {
    const doc = parse(
      '<body><x-a><template shadowrootmode="open" shadowrootdelegatesfocus><style>i{}</style><b>in</b></template><em>light</em></x-a></body>',
    );
    const attach = vi.spyOn(Element.prototype, 'attachShadow');
    expandShadowRoots(doc);
    expect(attach).toHaveBeenCalledWith({ mode: 'open', delegatesFocus: true });
    attach.mockRestore();
    const host = doc.querySelector('x-a')!;
    expect(host.shadowRoot!.mode).toBe('open');
    expect(host.shadowRoot!.innerHTML).toBe('<style>i{}</style><b>in</b>');
    expect(host.innerHTML).toBe('<em>light</em>');
  });

  it('expands roots nested in other roots', () => {
    const doc = parse(
      '<body><x-a><template shadowrootmode="open"><x-b><template shadowrootmode="open"><u>deep</u></template></x-b></template></x-a></body>',
    );
    expandShadowRoots(doc);
    const inner = doc.querySelector('x-a')!.shadowRoot!.querySelector('x-b')!;
    expect(inner.shadowRoot!.innerHTML).toBe('<u>deep</u>');
  });

  it('keeps a root that already exists and leaves plain templates alone', () => {
    const doc = parse('<body><x-a></x-a><template id="plain"><p>p</p></template></body>');
    const host = doc.querySelector('x-a')!;
    host.attachShadow({ mode: 'open' }).innerHTML = '<i>live</i>';
    host.insertAdjacentHTML('beforeend', '<template shadowrootmode="open"><b>again</b></template>');
    expandShadowRoots(doc);
    expect(host.shadowRoot!.innerHTML).toBe('<i>live</i>');
    expect(doc.getElementById('plain')).not.toBeNull();
  });

  it('survives the swap into the live document', () => {
    const doc = parse('<body><x-c><template shadowrootmode="open"><b>moved</b></template></x-c></body>');
    expandShadowRoots(doc);
    document.body.replaceWith(doc.body);
    expect(document.querySelector('x-c')!.shadowRoot!.innerHTML).toBe('<b>moved</b>');
  });

  it('parses the host again with setHTMLUnsafe when the browser has it, so no root is attached imperatively', () => {
    const doc = parse('<body><x-d><template shadowrootmode="open"><b>in</b></template></x-d></body>');
    const parsed: string[] = [];
    const proto = Element.prototype as unknown as { setHTMLUnsafe?: (html: string) => void };
    proto.setHTMLUnsafe = function (this: Element, html: string) {
      parsed.push(html);
      this.innerHTML = html;
    };
    const attach = vi.spyOn(Element.prototype, 'attachShadow');
    try {
      expandShadowRoots(doc);
    } finally {
      delete proto.setHTMLUnsafe;
    }
    expect(parsed).toEqual(['<x-d><template shadowrootmode="open"><b>in</b></template></x-d>']);
    expect(attach).not.toHaveBeenCalled();
    expect(doc.body.innerHTML).toBe('<x-d><template shadowrootmode="open"><b>in</b></template></x-d>');
    attach.mockRestore();
  });
});
