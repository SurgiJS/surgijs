import { describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { createRouter, defineRoute, memoryHistory, p } from '@surgijs/router';

const make = (url: string, route: Parameters<typeof defineRoute>[0], options: Partial<Parameters<typeof createRouter>[0]> = {}) =>
  createRouter({ routes: [route as never], history: memoryHistory(url), ...options });

describe('p.* fields', () => {
  const query = {
    page: p.int({ default: 1, min: 1 }),
    q: p.string({ default: '' }),
    sort: p.enum(['asc', 'desc'] as const, { default: 'asc' }),
    tags: p.array(p.string()),
    open: p.boolean({ default: false }),
    price: p.number(),
    filter: p.json<{ a: number }>(),
  };
  const route = defineRoute({ path: '/list', query });

  it('coerces the query and fills defaults', () => {
    const r = make('/list?page=3&tags=a&tags=b&open&price=2.5&filter=%7B%22a%22%3A1%7D', route);
    expect(r.get().query).toEqual({ page: 3, q: '', sort: 'asc', tags: ['a', 'b'], open: true, price: 2.5, filter: { a: 1 } });
  });

  it('falls back to the default for invalid values', () => {
    const r = make('/list?page=0&sort=up&open=maybe&price=abc', route);
    expect(r.get().status).toBe(200);
    expect(r.get().query).toMatchObject({ page: 1, sort: 'asc', open: false });
    expect(r.get().query.price).toBeUndefined();
  });

  it('does not match when strictQuery is set and a value is invalid', () => {
    const r = make('/list?page=0', route, { strictQuery: true });
    expect(r.get().status).toBe(404);
  });

  it('keeps unknown query keys out of the typed query', () => {
    const r = make('/list?utm=x', route);
    expect(r.get().query.utm).toBeUndefined();
  });
});

describe('typed path params', () => {
  it('does not match a value the field rejects', () => {
    const user = defineRoute({ path: '/users/:id', params: { id: p.int() } });
    const r = make('/users/abc', user);
    expect(r.get().status).toBe(404);
    expect(make('/users/12', user).get().params).toEqual({ id: 12 });
  });
});

describe('Standard Schema', () => {
  it('validates the query with zod', () => {
    const route = defineRoute({ path: '/s', query: z.object({ page: z.coerce.number().int().min(1).catch(1), q: z.string().default('') }) });
    const r = make('/s?page=4&q=hi', route);
    expect(r.get().query).toEqual({ page: 4, q: 'hi' });
    expect(make('/s?page=nope', route).get().query).toEqual({ page: 1, q: '' });
  });

  it('rejects asynchronous schemas', async () => {
    const asyncSchema = { '~standard': { version: 1, vendor: 'x', validate: () => Promise.resolve({ value: {} }) } };
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const r = make('/s', defineRoute({ path: '/s', query: asyncSchema as never }));
    await expect(r.ready()).rejects.toThrow(/asynchronous/);
    error.mockRestore();
  });
});

describe('function specs', () => {
  it('turns the raw query into a value', () => {
    const route = defineRoute({ path: '/f', query: (raw: Record<string, any>) => ({ n: Number(raw.n ?? 0) }) });
    expect(make('/f?n=5', route).get().query).toEqual({ n: 5 });
  });
});

describe('formatting', () => {
  it('writes typed values back and strips defaults in href', () => {
    const route = defineRoute({ path: '/list/:id', params: { id: p.int() }, query: { page: p.int({ default: 1 }), tags: p.array(p.string()) } });
    const r = make('/list/1', route);
    expect(r.href(route, { params: { id: 7 }, query: { page: 2, tags: ['a', 'b'] } })).toBe('/list/7?page=2&tags=a&tags=b');
    expect(r.href(route, { params: { id: 7 }, query: { page: 1 } })).toBe('/list/7');
  });
});
