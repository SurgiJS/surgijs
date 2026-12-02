import { describe, expect, it } from 'vitest';
import { matchPath, parseQuery, stringifyQuery } from '@surgijs/router';
import { buildPath, parsePattern, resolveUrl, splitUrl } from '../src/path';

describe('matchPath', () => {
  it('matches static, param, optional and splat segments', () => {
    expect(matchPath('/users/:id', '/users/42')).toEqual({ id: '42' });
    expect(matchPath('/users/:id', '/users')).toBeNull();
    expect(matchPath('/users/:id?', '/users')).toEqual({});
    expect(matchPath('/users/:id?', '/users/7')).toEqual({ id: '7' });
    expect(matchPath('/files/*rest', '/files/a/b/c')).toEqual({ rest: 'a/b/c' });
    expect(matchPath('/files/*rest', '/files')).toEqual({ rest: '' });
    expect(matchPath('/', '/')).toEqual({});
  });

  it('ignores a trailing slash and decodes segments', () => {
    expect(matchPath('/a/:x', '/a/b%20c/')).toEqual({ x: 'b c' });
    expect(matchPath('/a/:x', '/a/%E0%A4%A')).toEqual({ x: '%E0%A4%A' });
  });

  it('is case-insensitive unless asked', () => {
    expect(matchPath('/About', '/about')).toEqual({});
    expect(matchPath('/About', '/about', { caseSensitive: true })).toBeNull();
  });

  it('rejects optional and splat segments that are not last', () => {
    expect(() => parsePattern('/:a?/b')).toThrow();
    expect(() => parsePattern('/*rest/b')).toThrow();
  });
});

describe('buildPath', () => {
  it('fills params and encodes them', () => {
    const segs = parsePattern('/users/:id/posts/:slug?');
    expect(buildPath(segs, { id: 'a b', slug: 'x/y' })).toBe('/users/a%20b/posts/x%2Fy');
    expect(buildPath(segs, { id: 1 })).toBe('/users/1/posts');
    expect(() => buildPath(segs, {})).toThrow();
  });
});

describe('query', () => {
  it('repeats keys into arrays and round-trips', () => {
    const q = parseQuery('?a=1&b=x&b=y&c=%20&flag');
    expect(q).toEqual({ a: '1', b: ['x', 'y'], c: ' ', flag: '' });
    expect(parseQuery(stringifyQuery(q))).toEqual(q);
  });

  it('ignores __proto__', () => {
    const q = parseQuery('?__proto__=x&a=1');
    expect(Object.keys(q)).toEqual(['a']);
    expect(({} as any).x).toBeUndefined();
  });
});

describe('resolveUrl', () => {
  const from = splitUrl('/a/b/c?x=1#h');
  it('resolves absolute targets, and relative ones against the current path as a directory', () => {
    expect(resolveUrl('/z', from)).toBe('/z');
    expect(resolveUrl('d', from)).toBe('/a/b/c/d');
    expect(resolveUrl('./d', from)).toBe('/a/b/c/d');
    expect(resolveUrl('..', from)).toBe('/a/b');
    expect(resolveUrl('../d', from)).toBe('/a/b/d');
    expect(resolveUrl('../../../d', from)).toBe('/d');
    expect(resolveUrl('../../../../d', from)).toBe('/d');
    expect(resolveUrl('?y=2', from)).toBe('/a/b/c?y=2');
    expect(resolveUrl('#top', from)).toBe('/a/b/c?x=1#top');
    expect(resolveUrl('', from)).toBe('/a/b/c?x=1#h');
  });
});
