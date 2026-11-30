import { describe, expect, it, vi } from 'vitest';
import renderer from '../src/server.ts';
import { Card, Late, Light, Sized } from './fixtures/components.tsx';
import { DomOnly } from './fixtures/dom-view.ts';

const render = (Component: unknown, props = {}, slots = {}) => renderer.renderToStaticMarkup(Component, props, slots);

describe('renderer check', () => {
  it('claims components made by defineComponent', () => {
    expect(renderer.check(Card)).toBe(true);
    expect(renderer.check(Light)).toBe(true);
  });

  it('leaves everything else to other renderers', () => {
    expect(renderer.check(class {})).toBe(false);
    expect(renderer.check(() => null)).toBe(false);
    expect(renderer.check('my-tag')).toBe(false);
    expect(renderer.check(null)).toBe(false);
    expect(renderer.check({ $surgi: { tag: 'x-a', render() {} } })).toBe(false);
  });
});

describe('renderToStaticMarkup', () => {
  it('renders the host with a declarative shadow root, styles and delegated focus', async () => {
    const { html } = await render(Card, { title: 'Hi <b>', step: 2 });
    expect(html).toBe(
      '<x-card title="Hi &lt;b&gt;" step="2"><template shadowrootmode="open" shadowrootdelegatesfocus>' +
        '<style data-s>section { color: red }</style><section><h3>Hi &lt;b&gt;</h3><p><i>2</i><b>undefined</b><u></u></p><slot></slot></section></template></x-card>',
    );
  });

  it('reads literal attribute values the way the element does', async () => {
    const { html } = await render(Card, { step: '5', open: '', items: '["a","b"]', title: 'T' });
    expect(html).toContain('<x-card step="5" open="" items="[&quot;a&quot;,&quot;b&quot;]" title="T">');
    expect(html).toContain('<p><i>5</i><b>true</b><u>a,b</u></p>');
    expect((await render(Card, { open: 'false' })).html).toContain('<b>false</b>');
    expect((await render(Card, { items: 'not json' })).html).toContain('<u></u>');
  });

  it('serializes objects as JSON attributes and drops functions and undefined', async () => {
    const { html } = await render(Card, { items: ['a'], onClick: () => {}, title: undefined, 'data-id': 'x' });
    expect(html).toContain('<x-card items="[&quot;a&quot;]" data-id="x">');
  });

  it('projects slots as light DOM children', async () => {
    const { html } = await render(Card, {}, { default: '<em>text</em>', icon: '<i>*</i>' });
    expect(html).toContain(
      '</template><astro-slot><em>text</em></astro-slot><div slot="icon" style="display:contents"><astro-slot name="icon"><i>*</i></astro-slot></div></x-card>',
    );
  });

  it('waits for async components', async () => {
    expect((await render(Late)).html).toBe('<x-late><template shadowrootmode="open"><b>late</b></template></x-late>');
  });

  it('keeps the children of a light DOM component for the client to render', async () => {
    const { html } = await render(Light, { title: 'x' }, { default: 'child', side: '<i>s</i>' });
    expect(html).toBe(
      '<x-light title="x"><astro-slot>child</astro-slot><div slot="side" style="display:contents"><astro-slot name="side"><i>s</i></astro-slot></div></x-light>',
    );
  });

  it('maps kebab-case attributes to the props they set and reads them by type', async () => {
    const { html } = await render(Sized, { 'step-size': '5', 'is-open': 'false', 'data-id': 'x' });
    expect(html).toContain('<x-sized step-size="5" is-open="false" data-id="x">');
    expect(html).toContain('<p><i>5</i><b>false</b></p>');
    expect((await render(Sized, { stepSize: '7', isOpen: '' })).html).toContain('<p><i>7</i><b>true</b></p>');
  });

  it('keeps an explicit false as an attribute so the element reads the same value', async () => {
    expect((await render(Sized, { isOpen: false })).html).toContain('<x-sized is-open="false">');
    expect((await render(Sized, { isOpen: false })).html).toContain('<b>false</b>');
    expect((await render(Card, { title: false })).html).toContain('<x-card>');
  });

  it('renders the host alone when a precompiled view needs the DOM', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const first = await render(DomOnly, { label: 'Hi' }, { default: 'child' });
    expect(first.html).toBe('<x-dom-only label="Hi"><astro-slot>child</astro-slot></x-dom-only>');
    await render(DomOnly, { label: 'Again' });
    expect(warn).toHaveBeenCalledOnce();
    expect(warn.mock.calls[0]![0]).toContain('<x-dom-only>');
    warn.mockRestore();
  });

  it('does not hide other render errors', async () => {
    const Broken = (await import('@surgijs/core')).defineComponent('x-broken', () => {
      throw new Error('boom');
    });
    await expect(render(Broken)).rejects.toThrow('boom');
  });

  it('does not hide a component that reads a browser global in its own code', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { defineComponent } = await import('@surgijs/core');
    const Reads = defineComponent('x-reads-window', () => (window as { innerWidth: number }).innerWidth as never);
    const ReadsDocument = defineComponent('x-reads-document', () => document.title as never);
    await expect(render(Reads)).rejects.toThrow('window is not defined');
    await expect(render(ReadsDocument)).rejects.toThrow('document is not defined');
    expect(warn).not.toHaveBeenCalled();
    warn.mockRestore();
  });
});
