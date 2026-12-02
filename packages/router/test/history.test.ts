// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createRouter, hashHistory, interceptLinks, memoryHistory, slashHistory, type RouteDef } from '@surgijs/router';

const tick = () => new Promise<void>((r) => setTimeout(r, 0));
const routes: RouteDef[] = [{ path: '/' }, { path: '/a' }, { path: '/b' }, { path: '/a/:x' }];

beforeEach(() => {
  history.replaceState(null, '', '/');
  document.body.innerHTML = '';
});
afterEach(() => vi.restoreAllMocks());

describe('slashHistory', () => {
  it('uses real paths and keeps a base', async () => {
    history.replaceState(null, '', '/admin/a?x=1#h');
    const r = createRouter({ routes, history: slashHistory({ base: '/admin' }) });
    expect(r.get().url).toBe('/a?x=1#h');
    await r.navigate('/b');
    expect(location.pathname).toBe('/admin/b');
    expect(r.href('/b')).toBe('/admin/b');
    r.destroy();
  });

  it('goes back and forward through popstate', async () => {
    const r = createRouter({ routes, history: slashHistory() });
    await r.navigate('/a');
    await r.navigate('/b');
    history.back();
    await tick();
    await tick();
    expect(r.get().path).toBe('/a');
    r.destroy();
  });

  it('puts the entry back when a leave guard blocks a pop', async () => {
    const r = createRouter({ routes, history: slashHistory() });
    await r.navigate('/a');
    await r.navigate('/b');
    r.beforeLeave(() => false);
    history.back();
    await tick();
    await tick();
    await tick();
    expect(r.get().path).toBe('/b');
    expect(location.pathname).toBe('/b');
    r.destroy();
  });
});

describe('hashHistory', () => {
  it('keeps the URL in the hash', async () => {
    const r = createRouter({ routes, history: hashHistory() });
    await r.navigate('/a?x=1');
    expect(location.hash).toBe('#/a?x=1');
    expect(r.href('/b')).toBe('/#/b');
    r.destroy();
  });

  it('supports a custom prefix', async () => {
    const r = createRouter({ routes, history: hashHistory({ prefix: '#!' }) });
    await r.navigate('/a');
    expect(location.hash).toBe('#!/a');
    r.destroy();
  });

  it('owns one key of the hash and leaves the rest', async () => {
    history.replaceState(null, '', '/#other=1');
    const r = createRouter({ routes, history: hashHistory({ key: 'app' }) });
    await r.navigate('/a/1');
    expect(location.hash).toBe('#other=1&app=%2Fa%2F1');
    r.destroy();
    history.replaceState(null, '', '/#app=%2Fb&other=1');
    const r2 = createRouter({ routes, history: hashHistory({ key: 'app' }) });
    expect(r2.get().path).toBe('/b');
    r2.destroy();
  });

  it('accepts a codec', async () => {
    const codec = { parse: (h: string) => (h.startsWith('#@') ? h.slice(2) : null), format: (url: string) => '#@' + url };
    const r = createRouter({ routes, history: hashHistory({ codec }) });
    await r.navigate('/a');
    expect(location.hash).toBe('#@/a');
    r.destroy();
  });
});

describe('memoryHistory', () => {
  it('drops the forward entries after a push', () => {
    const h = memoryHistory('/');
    h.push('/a');
    h.push('/b');
    h.go(-2);
    h.push('/c');
    const seen: string[] = [];
    h.listen((l) => seen.push(l.url));
    h.go(1);
    expect(seen).toEqual([]);
    h.go(-1);
    expect(seen).toEqual(['/']);
  });
});

describe('link interception', () => {
  const setup = () => {
    const r = createRouter({ routes, history: slashHistory() });
    return r;
  };
  const click = (el: Element, init: MouseEventInit = {}) => {
    const e = new MouseEvent('click', { bubbles: true, cancelable: true, composed: true, button: 0, ...init });
    let handled = false;
    const seal = (ev: Event) => {
      handled = ev.defaultPrevented;
      ev.preventDefault();
    };
    window.addEventListener('click', seal, { once: true });
    el.dispatchEvent(e);
    return { defaultPrevented: handled };
  };

  it('navigates on a plain click and leaves modified or native ones', async () => {
    const r = setup();
    document.body.innerHTML = `<a id="l" href="/a">a</a><a id="t" href="/b" target="_blank">b</a><a id="x" href="/b" rel="external">c</a><a id="o" href="https://other.test/a">d</a><a id="d" href="/b" data-native>e</a>`;
    const prevent = (id: string, init?: MouseEventInit) => click(document.getElementById(id)!, init).defaultPrevented;
    expect(prevent('t')).toBe(false);
    expect(prevent('x')).toBe(false);
    expect(prevent('o')).toBe(false);
    expect(prevent('d')).toBe(false);
    expect(prevent('l', { ctrlKey: true })).toBe(false);
    expect(prevent('l', { button: 1 })).toBe(false);
    expect(prevent('l')).toBe(true);
    await tick();
    expect(r.get().path).toBe('/a');
    r.destroy();
  });

  it('finds an anchor inside an open shadow root', async () => {
    const r = setup();
    const host = document.createElement('div');
    document.body.append(host);
    const root = host.attachShadow({ mode: 'open' });
    root.innerHTML = '<a href="/b"><span>go</span></a>';
    const e = click(root.querySelector('span')!);
    expect(e.defaultPrevented).toBe(true);
    await tick();
    expect(r.get().path).toBe('/b');
    r.destroy();
  });

  it('replaces the entry for data-replace', async () => {
    const r = setup();
    document.body.innerHTML = '<a id="l" href="/a" data-replace>a</a>';
    const before = history.length;
    click(document.getElementById('l')!);
    await tick();
    expect(history.length).toBe(before);
    r.destroy();
  });

  it('stops after the returned disposer is called', () => {
    const r = createRouter({ routes, history: slashHistory(), intercept: false });
    const stop = interceptLinks(r);
    stop();
    document.body.innerHTML = '<a id="l" href="/a">a</a>';
    expect(click(document.getElementById('l')!).defaultPrevented).toBe(false);
    r.destroy();
  });
});

describe('review regressions', () => {
  const click = (el: Element) => {
    const e = new MouseEvent('click', { bubbles: true, cancelable: true, composed: true, button: 0 });
    let handled = false;
    window.addEventListener('click', (ev) => ((handled = ev.defaultPrevented), ev.preventDefault()), { once: true });
    el.dispatchEvent(e);
    return handled;
  };

  it('leaves an anchor without href alone', () => {
    const r = createRouter({ routes, history: slashHistory() });
    document.body.innerHTML = '<a id="n">no link</a>';
    expect(click(document.getElementById('n')!)).toBe(false);
    r.destroy();
  });

  it('a foreign hash under a prefix does not move the router', async () => {
    history.replaceState(null, '', '/#!/a');
    const r = createRouter({ routes, history: hashHistory({ prefix: '#!' }) });
    expect(r.get().path).toBe('/a');
    history.pushState(null, '', '/#section');
    window.dispatchEvent(new PopStateEvent('popstate', { state: null }));
    await tick();
    expect(r.get().path).toBe('/a');
    r.destroy();
  });

  it('a foreign hash beside a key does not move the router', async () => {
    history.replaceState(null, '', '/#app=%2Fb');
    const r = createRouter({ routes, history: hashHistory({ key: 'app' }) });
    history.pushState(null, '', '/#section');
    window.dispatchEvent(new PopStateEvent('popstate', { state: null }));
    await tick();
    expect(r.get().path).toBe('/b');
    r.destroy();
  });
});
