import { Show, type JSX, type ReactiveProps } from '@surgijs/core';
import { Outlet, useLoaderData, useParams, useRouter } from '@surgijs/router/core';

export const Layout = () => (
  <div class="layout">
    <header>site</header>
    <main>
      <Outlet fallback={<p>empty</p>} />
    </main>
  </div>
);

export const Home = () => <h1>home</h1>;

export const User = () => {
  const params = useParams();
  const data = useLoaderData<{ name: string }>();
  return (
    <section>
      <h2>user {params().id}</h2>
      <Show when={data()}>{(d: { name: string }) => <p class="name">{d.name}</p>}</Show>
    </section>
  );
};

export const Broken = (props: { error?: unknown }) => <p class="error">failed: {String((props.error as Error)?.message)}</p>;

export const Link = (props: ReactiveProps<{ to?: string }>) => {
  const router = useRouter();
  const { to } = props;
  return <a href={router.href(to() ?? '/')}>{props.children}</a>;
};

export const Nav = () => (
  <nav>
    <Link to="/">Home</Link>
    <Link to="/users/7">Seven</Link>
  </nav>
);

export const App = () => (
  <>
    <Nav />
    <Outlet />
  </>
);
