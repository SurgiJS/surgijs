import { DestroyRef, Injector, runInInjectionContext } from '@angular/core';
import { createApp, defineComponent, effectScope, h, nextTick } from 'vue';
import { renderToString } from 'vue/server-renderer';
import { describe, expect, it, vi } from 'vitest';
import { createRouter, defineRoute, memoryHistory, type RouteDef } from '@surgijs/router';
import { ROUTER, fromRouter as ngFromRouter, injectLoaderData, injectOutlet, injectParams, provideRouter } from '@surgijs/router/angular';
import { fromLoaderData, fromOutlet, fromParams, link, fromRouter as svFromRouter } from '@surgijs/router/svelte';
import { RouterLink, RouterView, createRouterPlugin, fromRouter as vueFromRouter, useLoaderData, useParams } from '@surgijs/router/vue';

const tick = () => new Promise<void>((r) => setTimeout(r, 0));

const Home = defineComponent({ render: () => h('h1', 'home') });
const Broken = defineComponent({ props: { error: null as never }, render() { return h('p', { class: 'error' }, `failed: ${(this.error as Error).message}`); } });
const User = defineComponent({
  setup() {
    const params = useParams();
    const data = useLoaderData<{ name: string }>();
    return () => h('section', [h('h2', `user ${params.value.id}`), h('p', { class: 'name' }, data.value?.name)]);
  },
});
const Layout = defineComponent({
  render: () => h('div', { class: 'layout' }, [h(RouterLink, { to: '/users/7', activeClass: 'on' }, () => 'Seven'), h(RouterView)]),
});

const vueRoutes = (): RouteDef[] => [
  {
    path: '/',
    component: Layout,
    children: [
      { path: '', component: Home },
      { path: 'users/:id', component: User, load: async () => ({ name: 'Ada' }) },
      { path: 'broken', component: Home, errorComponent: Broken, load: () => Promise.reject(new Error('nope')) },
    ],
  },
];

describe('vue adapter', () => {
  const mountApp = async (url: string) => {
    const router = createRouter({ routes: vueRoutes(), history: memoryHistory(url), intercept: false });
    await router.ready();
    const el = document.createElement('div');
    document.body.append(el);
    const app = createApp({ render: () => h(RouterView) }).use(createRouterPlugin(router));
    app.mount(el);
    return { router, el, app };
  };

  it('renders nested routes, params and loader data and follows navigation', async () => {
    const { router, el, app } = await mountApp('/users/7');
    expect(el.querySelector('h2')?.textContent).toBe('user 7');
    expect(el.querySelector('.name')?.textContent).toBe('Ada');
    expect(el.querySelector('a')?.className).toBe('on');
    await router.navigate('/');
    await nextTick();
    expect(el.querySelector('h1')?.textContent).toBe('home');
    expect(el.querySelector('a')?.className).toBe('');
    app.unmount();
  });

  it('navigates from RouterLink and renders error components', async () => {
    const { router, el, app } = await mountApp('/');
    el.querySelector('a')!.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, button: 0 }));
    await tick();
    expect(router.get().path).toBe('/users/7');
    await router.navigate('/broken');
    await nextTick();
    expect(el.querySelector('.error')?.textContent).toBe('failed: nope');
    app.unmount();
  });

  it('server-renders', async () => {
    const router = createRouter({ routes: vueRoutes(), url: '/users/7' });
    await router.ready();
    const html = await renderToString(createApp({ render: () => h(RouterView) }).use(createRouterPlugin(router)));
    expect(html).toContain('user 7');
    expect(html).toContain('Ada');
  });

  it('fromRouter needs a scope and ends with it', () => {
    const router = createRouter({ routes: [{ path: '/' }, { path: '/a' }], history: memoryHistory('/') });
    expect(() => vueFromRouter(router, (s) => s.path)).toThrow(/effect scope/);
    const scope = effectScope();
    const path = scope.run(() => vueFromRouter(router, (s) => s.path))!;
    void router.navigate('/a');
    return tick().then(() => {
      expect(path.value).toBe('/a');
      scope.stop();
      void router.navigate('/');
      return tick().then(() => expect(path.value).toBe('/a'));
    });
  });
});

describe('svelte adapter', () => {
  const user = defineRoute({ path: '/users/:id', component: 'User', load: async () => 'data', errorComponent: 'Err' });

  it('is a readable store', async () => {
    const router = createRouter({ routes: [{ path: '/' }, user], history: memoryHistory('/') });
    const seen: unknown[] = [];
    const stop = fromParams(router).subscribe((v) => seen.push(v));
    await router.navigate('/users/4');
    expect(seen).toEqual([{}, { id: '4' }]);
    stop();
    await router.navigate('/');
    expect(seen).toHaveLength(2);
    let data: unknown;
    fromLoaderData(router).subscribe((v) => (data = v))();
    expect(data).toBeUndefined();
    const paths: string[] = [];
    svFromRouter(router, (s) => s.path).subscribe((v) => paths.push(v))();
    expect(paths).toEqual(['/']);
  });

  it('gives what an outlet renders, including an error', async () => {
    const router = createRouter({
      routes: [{ path: '/', component: 'Layout', children: [{ path: 'x', component: 'X', load: () => Promise.reject(new Error('bad')) }, { path: 'y', component: 'Y' }] }],
      history: memoryHistory('/y'),
    });
    let top: any;
    let inner: any;
    fromOutlet(router, 0).subscribe((v) => (top = v));
    fromOutlet(router, 1).subscribe((v) => (inner = v));
    expect(top).toMatchObject({ component: 'Layout', next: 1 });
    expect(inner).toMatchObject({ component: 'Y', next: 2 });
    await router.navigate('/x');
    expect(top.component).toBe('Layout');
    expect(inner.component).toBeNull();
    expect((inner.error as Error).message).toBe('bad');
  });

  it('link action navigates on a plain click', async () => {
    history.replaceState(null, '', '/');
    const router = createRouter({ routes: [{ path: '/' }, { path: '/a' }], history: memoryHistory('/'), intercept: false });
    const a = document.createElement('a');
    a.href = '/a';
    document.body.append(a);
    const action = link(a, { router });
    a.addEventListener('click', (e) => e.preventDefault());
    a.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, button: 0 }));
    await tick();
    expect(router.get().path).toBe('/a');
    action.destroy();
  });
});

describe('angular adapter', () => {
  const run = <T>(router: ReturnType<typeof createRouter>, fn: () => T) => {
    const injector = Injector.create({ providers: [provideRouter(router)] });
    return { injector, value: runInInjectionContext(injector, fn) };
  };

  it('gives signals that end with the injection context', async () => {
    const router = createRouter({ routes: [{ path: '/' }, { path: '/users/:id', load: async () => 'D' }], history: memoryHistory('/') });
    const { injector, value: params } = run(router, () => injectParams());
    expect(injector.get(ROUTER)).toBe(router);
    expect(params()).toEqual({});
    await router.navigate('/users/2');
    expect(params()).toEqual({ id: '2' });
    injector.destroy();
    await router.navigate('/');
    expect(params()).toEqual({ id: '2' });
  });

  it('gives loader data and an outlet view, with errors as data', async () => {
    const router = createRouter({
      routes: [{ path: '/', component: 'L', children: [{ path: 'u', component: 'U', load: async () => 'D' }, { path: 'e', component: 'E', load: () => Promise.reject(new Error('x')) }] }],
      history: memoryHistory('/u'),
    });
    await router.ready();
    const { value } = run(router, () => ({ data: injectLoaderData(), top: injectOutlet(0), inner: injectOutlet(1) }));
    expect(value.data()).toBe('D');
    expect(value.top()).toMatchObject({ component: 'L', next: 1 });
    expect(value.inner()).toMatchObject({ component: 'U' });
    await router.navigate('/e');
    expect(value.inner()).toMatchObject({ component: null });
    expect((value.inner()!.error as Error).message).toBe('x');
  });

  it('accepts an explicit DestroyRef', () => {
    const router = createRouter({ routes: [{ path: '/' }], history: memoryHistory('/') });
    const onDestroy = vi.fn();
    const ref = { onDestroy } as unknown as DestroyRef;
    ngFromRouter(router, (s) => s.path, { destroyRef: ref });
    expect(onDestroy).toHaveBeenCalledTimes(1);
  });
});
