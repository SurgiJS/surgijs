import { act, createElement as h, Component, type ReactNode } from 'react';
import { createRoot, hydrateRoot } from 'react-dom/client';
import { renderToString } from 'react-dom/server';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { createRouter, defineRoute, memoryHistory, p, type RouteDef } from '@surgijs/router';
import { Link, Outlet, RouterProvider, useBeforeLeave, useIsActive, useLoaderData, useLocation, useParams, useQuery, useRouter } from '@surgijs/router/react';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const tick = () => new Promise<void>((r) => setTimeout(r, 0));

const Layout = () => h('div', { className: 'layout' }, h('nav', null, h(Link, { to: '/', activeClass: 'on', exact: true }, 'Home'), h(Link, { to: '/users/7', activeClass: 'on' }, 'Seven')), h(Outlet));
const Home = () => h('h1', null, 'home');
const User = () => {
  const { id } = useParams<typeof user>();
  const data = useLoaderData<{ name: string }>();
  const { tab } = useQuery(user);
  return h('section', null, h('h2', null, `user ${id}`), h('p', { className: 'name' }, data?.name), h('p', { className: 'tab' }, tab));
};
const Broken = (props: { error?: unknown }) => h('p', { className: 'error' }, `failed: ${(props.error as Error).message}`);

const user = defineRoute({ path: 'users/:id', params: { id: p.int() }, query: { tab: p.string({ default: 'a' }) }, component: User, errorComponent: Broken, load: async () => ({ name: 'Ada' }) });
const routes: RouteDef[] = [
  { path: '/', component: Layout, children: [{ path: '', component: Home }, user, { path: 'broken', component: Home, errorComponent: Broken, load: () => Promise.reject(new Error('nope')) }] },
];

let container: HTMLElement;
let root: ReturnType<typeof createRoot>;
beforeAll(() => vi.spyOn(console, 'error').mockImplementation(() => {}));
afterEach(() => {
  act(() => root?.unmount());
  container?.remove();
});

async function mount(router: ReturnType<typeof createRouter>, ui?: ReactNode) {
  await router.ready();
  container = document.body.appendChild(document.createElement('div'));
  root = createRoot(container);
  await act(async () => root.render(h(RouterProvider, { router }, ui)));
}

const html = () => container.innerHTML;

describe('react adapter', () => {
  it('renders routes and updates on navigation', async () => {
    const router = createRouter({ routes, history: memoryHistory('/users/7?tab=b') });
    await mount(router);
    expect(container.querySelector('h2')?.textContent).toBe('user 7');
    expect(container.querySelector('.name')?.textContent).toBe('Ada');
    expect(container.querySelector('.tab')?.textContent).toBe('b');
    await act(async () => void (await router.navigate('/')));
    expect(container.querySelector('h1')?.textContent).toBe('home');
    expect(container.querySelectorAll('.layout')).toHaveLength(1);
  });

  it('Link has a real href, navigates on a plain click and marks the active link', async () => {
    const router = createRouter({ routes, history: memoryHistory('/'), intercept: false });
    await mount(router);
    const links = container.querySelectorAll('a');
    expect(links[1]!.getAttribute('href')).toBe('/users/7');
    expect(links[0]!.className).toBe('on');
    expect(links[1]!.className).toBe('');
    await act(async () => {
      links[1]!.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, button: 0 }));
      await tick();
    });
    expect(router.get().path).toBe('/users/7');
    expect(container.querySelectorAll('a')[1]!.className).toBe('on');
    expect(container.querySelectorAll('a')[0]!.className).toBe('');
  });

  it('leaves modified clicks to the browser', async () => {
    const router = createRouter({ routes, history: memoryHistory('/'), intercept: false });
    await mount(router);
    const e = new MouseEvent('click', { bubbles: true, cancelable: true, button: 0, ctrlKey: true });
    await act(async () => void container.querySelectorAll('a')[1]!.dispatchEvent(e));
    expect(router.get().path).toBe('/');
  });

  it('renders the error component and the nearest boundary gets errors without one', async () => {
    const router = createRouter({ routes, history: memoryHistory('/broken') });
    await mount(router);
    expect(container.querySelector('.error')?.textContent).toBe('failed: nope');

    class Boundary extends Component<{ children?: ReactNode }, { error: Error | null }> {
      override state = { error: null as Error | null };
      static getDerivedStateFromError(error: Error) {
        return { error };
      }
      override render() {
        return this.state.error ? h('i', { className: 'caught' }, this.state.error.message) : this.props.children;
      }
    }
    const bare = createRouter({ routes: [{ path: '/', load: () => Promise.reject(new Error('bare')), component: Home }], history: memoryHistory('/') });
    act(() => root.unmount());
    container.remove();
    await bare.ready();
    container = document.body.appendChild(document.createElement('div'));
    root = createRoot(container);
    await act(async () => root.render(h(Boundary, null, h(RouterProvider, { router: bare }))));
    expect(container.querySelector('.caught')?.textContent).toBe('bare');
  });

  it('hooks give location, active state and the router', async () => {
    const router = createRouter({ routes, history: memoryHistory('/users/7?tab=z#h') });
    const seen: unknown[] = [];
    const Probe = () => {
      seen.push([useLocation().path, useIsActive('/users'), useRouter() === router]);
      return null;
    };
    await mount(router, h(Probe));
    expect(seen.at(-1)).toEqual(['/users/7', true, true]);
  });

  it('removes a leave guard when its component unmounts', async () => {
    const router = createRouter({ routes: [{ path: '/', component: Home }, { path: '/a' }], history: memoryHistory('/') });
    const Guard = () => (useBeforeLeave(() => false), null);
    await mount(router, h(Guard));
    expect((await router.navigate('/a')).type).toBe('blocked');
    act(() => root.unmount());
    expect((await router.navigate('/a')).type).toBe('done');
    root = createRoot(container);
  });

  it('server-renders and hydrates without a mismatch', async () => {
    const make = (url?: string) => createRouter({ routes, ...(url ? { url } : { history: memoryHistory('/users/7') }) });
    const server = make('/users/7');
    await server.ready();
    const markup = renderToString(h(RouterProvider, { router: server }));
    expect(markup).toContain('user 7');
    expect(markup).toContain('Ada');

    const clientRouter = createRouter({ routes, history: memoryHistory('/users/7'), snapshot: server.snapshot() });
    await clientRouter.ready();
    container = document.body.appendChild(document.createElement('div'));
    container.innerHTML = markup;
    const errors = vi.spyOn(console, 'error');
    errors.mockClear();
    await act(async () => void (root = hydrateRoot(container, h(RouterProvider, { router: clientRouter })) as never));
    expect(errors).not.toHaveBeenCalled();
    expect(container.querySelector('h2')?.textContent).toBe('user 7');
    expect(html()).toBe(markup);
  });
});
