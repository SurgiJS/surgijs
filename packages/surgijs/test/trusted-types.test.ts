import { afterEach, describe, expect, it, vi } from 'vitest';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetModules();
});

const load = () => import('../src/dom');

describe('Trusted Types', () => {
  it('routes template markup through a surgijs policy', async () => {
    const createHTML = vi.fn((h: string) => h);
    const createPolicy = vi.fn((_name: string) => ({ createHTML }));
    vi.stubGlobal('trustedTypes', { createPolicy });
    const { template } = await load();
    const el = template('<p>hi</p>')() as HTMLElement;
    template('<b>again</b>')();
    expect(el.outerHTML).toBe('<p>hi</p>');
    expect(createPolicy).toHaveBeenCalledTimes(1);
    expect(createPolicy.mock.calls[0]?.[0]).toBe('surgijs');
    expect(createHTML).toHaveBeenCalledTimes(2);
  });

  it('wraps svg roots before sanitising', async () => {
    const createHTML = vi.fn((h: string) => h);
    vi.stubGlobal('trustedTypes', { createPolicy: () => ({ createHTML }) });
    const { parseTemplate } = await load();
    const node = parseTemplate('<circle/>', 2) as Element;
    expect(node.localName).toBe('circle');
    expect(createHTML).toHaveBeenCalledWith('<svg><circle/></svg>');
  });

  it('assigns plain strings when createPolicy throws', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.stubGlobal('trustedTypes', {
      createPolicy: () => {
        throw new TypeError('Policy "surgijs" disallowed');
      },
    });
    const { parseTemplate } = await load();
    expect((parseTemplate('<i>x</i>', 0) as Element).outerHTML).toBe('<i>x</i>');
    parseTemplate('<i>y</i>', 0);
    expect(warn).toHaveBeenCalledOnce();
    expect(warn.mock.calls[0]![0]).toMatch(/"surgijs" was refused.*allow-duplicates/);
    warn.mockRestore();
  });

  it('keeps the policy off the global object', async () => {
    const policy = { createHTML: (h: string) => h };
    vi.stubGlobal('trustedTypes', { createPolicy: () => policy });
    (await load()).parseTemplate('<p/>', 0);
    const exposed = Reflect.ownKeys(globalThis).filter((k) => Object.getOwnPropertyDescriptor(globalThis, k)?.value === policy);
    expect(exposed).toEqual([]);
  });

  it('creates one policy per runtime copy', async () => {
    const createPolicy = vi.fn((_name: string) => ({ createHTML: (h: string) => h }));
    vi.stubGlobal('trustedTypes', { createPolicy });
    (await load()).parseTemplate('<p/>', 0);
    vi.resetModules();
    (await load()).parseTemplate('<p/>', 0);
    expect(createPolicy.mock.calls.map((c) => c[0])).toEqual(['surgijs', 'surgijs']);
  });
});
