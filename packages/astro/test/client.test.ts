// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';

class Island extends HTMLElement {}
customElements.define('x-island', Island);

afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetModules();
  document.body.replaceChildren();
});

const hydrate = async (slots: Record<string, string>): Promise<HTMLElement> => {
  const { default: client } = await import('../src/client.ts');
  const island = document.createElement('astro-island');
  document.body.append(island);
  await client(island)(Island, {}, slots, { client: 'only' });
  return island.firstElementChild as HTMLElement;
};

describe('client:only slots', () => {
  it('parse through a surgijs-astro Trusted Types policy', async () => {
    const createHTML = vi.fn((h: string) => h.replace('raw', 'trusted'));
    const createPolicy = vi.fn((_name: string) => ({ createHTML }));
    vi.stubGlobal('trustedTypes', { createPolicy });
    const host = await hydrate({ default: '<b>raw</b>', title: '<i>raw</i>' });
    expect(createPolicy).toHaveBeenCalledTimes(1);
    expect(createPolicy.mock.calls[0]?.[0]).toBe('surgijs-astro');
    expect(createHTML).toHaveBeenCalledTimes(2);
    expect(host.innerHTML).toBe('<b>trusted</b><div slot="title" style="display: contents;"><i>trusted</i></div>');
  });

  it('stay plain strings without Trusted Types or when createPolicy throws', async () => {
    expect((await hydrate({ default: '<b>a</b>' })).innerHTML).toBe('<b>a</b>');
    vi.resetModules();
    vi.stubGlobal('trustedTypes', {
      createPolicy: () => {
        throw new TypeError('Policy "surgijs-astro" disallowed');
      },
    });
    expect((await hydrate({ default: '<b>b</b>' })).innerHTML).toBe('<b>b</b>');
  });
});
