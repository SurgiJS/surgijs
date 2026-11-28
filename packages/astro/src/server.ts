import { attrPart, escape, renderToStream } from '@surgijs/core/server';

type View = Parameters<typeof renderToStream>[1];

interface ComponentMeta {
  tag: string;
  render: View;
  schema?: Record<string, unknown>;
  options?: { shadow?: boolean | ShadowRootInit; styles?: string | string[] };
}

type Props = Record<string, unknown>;

/** `defineComponent` returns a class carrying this when it runs without a DOM. */
const meta = (Component: unknown): ComponentMeta | undefined => {
  const m = (Component as { $surgi?: ComponentMeta } | null)?.$surgi;
  return typeof Component === 'function' && m && typeof m.tag === 'string' && typeof m.render === 'function' ? m : undefined;
};

/** What the element makes of an attribute on the client, so a literal `step="2"` reaches the view as `2`. */
function coerce(type: unknown, v: unknown): unknown {
  if (typeof v !== 'string') return v;
  if (type === Boolean) return v !== 'false';
  if (type === Number) return +v;
  if (type === Object || type === Array) {
    try {
      return JSON.parse(v);
    } catch {
      return undefined;
    }
  }
  return v;
}

function slotMarkup(slots: Record<string, string>): string {
  let out = '';
  for (const name in slots) {
    // `astro-slot` is what Astro looks for to know the slot is rendered in place; it is
    // `display: contents`. A named slot sits in a wrapper that carries the `slot` attribute.
    out +=
      name === 'default'
        ? `<astro-slot>${slots[name]}</astro-slot>`
        : `<div slot="${escape(name)}" style="display:contents"><astro-slot name="${escape(name)}">${slots[name]}</astro-slot></div>`;
  }
  return out;
}

async function collect(stream: ReadableStream<string>): Promise<string> {
  const reader = stream.getReader();
  let html = '';
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return html;
    html += value;
  }
}

function check(Component: unknown): boolean {
  return meta(Component) !== undefined;
}

const kebab = (s: string): string => s.replace(/[A-Z]/g, (c) => '-' + c.toLowerCase());
const camel = (s: string): string => s.replace(/-([a-z])/g, (_, c: string) => c.toUpperCase());

/** The prop an attribute stands for: `step-size` sets the `stepSize` prop, as `attributeChangedCallback` does. */
function propName(schema: Record<string, unknown>, name: string): string {
  if (Object.hasOwn(schema, name)) return name;
  const k = camel(name);
  return Object.hasOwn(schema, k) ? k : name;
}

/** The host with its attributes and the slot markup as light DOM, and no shadow root: the element renders on upgrade. */
function bareHost(tag: string, props: Props, slots: Record<string, string>): string {
  let attrs = '';
  for (const k in props) attrs += attrPart(kebab(k), props[k]);
  return `<${tag}${attrs}>${slotMarkup(slots)}</${tag}>`;
}

const warned = new Set<string>();

/**
 * A view compiled for the DOM (a package built before it reaches Astro, such as `@surgijs/ui`)
 * fails in the runtime's `parseTemplate` when its template factory runs without `document`.
 * Only that failure marks a view as DOM-only: a component that reads `window` in its own code
 * throws from its own frame and propagates.
 */
function isDomOnly(error: unknown): boolean {
  if (!(error instanceof ReferenceError) || !/\bdocument is not defined\b/.test(error.message)) return false;
  const top = (error.stack ?? '').split('\n').find((line) => /^\s*at\s|@/.test(line));
  return top !== undefined && /\bparseTemplate\b/.test(top);
}

async function renderToStaticMarkup(
  Component: unknown,
  rawProps: Props,
  slots: Record<string, string> = {},
): Promise<{ html: string }> {
  const { tag, render, schema = {}, options = {} } = meta(Component)!;
  // `attrs` is what the host carries, `values` what the view reads. An explicit `false` stays an attribute,
  // because the element sees an absent one as `undefined`, which a view may default differently.
  const attrs: Props = {};
  const values: Props = {};
  for (const k in rawProps) {
    const v = rawProps[k];
    if (v === undefined || typeof v === 'function' || typeof v === 'symbol') continue;
    const name = propName(schema, k);
    const value = coerce(schema[name], v);
    values[name] = value;
    attrs[name] = value === false && schema[name] === Boolean ? 'false' : v;
  }
  const view: View = (_, host) => render(new Proxy({}, { get: (_t, k) => () => values[k as string] }) as never, host);

  // A light DOM component has no shadow root to adopt: it keeps its children and renders them on upgrade.
  if (options.shadow === false) return { html: bareHost(tag, attrs, slots) };

  const shadow = typeof options.shadow === 'object' ? options.shadow : undefined;
  try {
    const html = await collect(
      renderToStream(tag, view, attrs, {
        children: slotMarkup(slots),
        ...(shadow?.delegatesFocus ? { delegatesFocus: true } : {}),
        ...(options.styles ? { styles: options.styles } : {}),
      }),
    );
    return { html };
  } catch (error) {
    if (!isDomOnly(error)) throw error;
    if (!warned.has(tag)) {
      warned.add(tag);
      console.warn(
        `[@surgijs/astro] <${tag}> has a view compiled for the DOM, so it renders in the browser only (${(error as Error).message}). ` +
          'Render it from a view compiled for the server, as `renderButton` of @surgijs/ui does, to get server markup.',
      );
    }
    return { html: bareHost(tag, attrs, slots) };
  }
}

export default { check, renderToStaticMarkup, supportsAstroStaticSlot: false };
