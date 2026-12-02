import { describe, expectTypeOf, it } from 'vitest';
import { createRouter, defineRoute, memoryHistory, p, type RouteParams, type RouteQuery } from '@surgijs/router';

const user = defineRoute({ path: '/users/:id/:tab?', params: { id: p.int() }, query: { page: p.int({ default: 1 }), q: p.string(), tags: p.array(p.string()) } });
const files = defineRoute({ path: '/files/*rest' });
const posts = defineRoute({ path: 'posts/:slug', parent: user });

describe('route types', () => {
  it('infers params and query', () => {
    expectTypeOf<RouteParams<typeof user>>().toEqualTypeOf<{ id: number; tab?: string }>();
    expectTypeOf<RouteQuery<typeof user>>().toEqualTypeOf<{ page: number; q: string | undefined; tags: string[] }>();
    expectTypeOf<RouteParams<typeof files>>().toEqualTypeOf<{ rest: string }>();
    expectTypeOf<RouteParams<typeof posts>>().toEqualTypeOf<{ id: number; tab?: string; slug: string }>();
  });

  it('checks navigation arguments', () => {
    const router = createRouter({ routes: [user, files], history: memoryHistory('/') });
    const check = () => {
    router.navigate(user, { params: { id: 1 }, query: { page: 2 } });
    router.navigate(files, { params: { rest: 'a/b' } });
    router.navigate('/anything', { query: { a: 1 } });
    // @ts-expect-error params are required
    router.navigate(user, {});
    // @ts-expect-error id is a number
    router.navigate(user, { params: { id: {} } });
    // @ts-expect-error unknown query key
    router.href(user, { params: { id: 1 }, query: { nope: 1 } });
    // @ts-expect-error page is a number
    router.href(user, { params: { id: 1 }, query: { page: 'x' } });
    };
    expectTypeOf(check).toBeFunction();
  });
});
