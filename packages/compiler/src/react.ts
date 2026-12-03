import type { Expression, JSXAttributeItem, JSXChild, JSXElement, JSXFragment } from 'oxc-parser';
import { forEachChild, type Node } from './ast.ts';
import { cleanText, decodeEntities } from './jsx-text.ts';

type Jsx = JSXElement | JSXFragment;

interface Built {
  code: string;
  /** The value and everything in it can be created once, at module load. */
  constant: boolean;
  /** `code` creates an element, so a constant one is worth hoisting. */
  element?: boolean;
}

const isJsx = (n: Node): n is Jsx => n.type === 'JSXElement' || n.type === 'JSXFragment';

const strip = (e: Expression): Expression => {
  while (e.type === 'ParenthesizedExpression') e = e.expression;
  return e;
};

const IDENT = /^[A-Za-z_$][\w$]*$/;
const propKey = (name: string): string => (IDENT.test(name) ? name : JSON.stringify(name));

const escText = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
const escAttr = (s: string): string => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;');

/** HTML tags whose markup parses back to the same tree wherever a template places it. */
const HTML_SAFE = new Set(
  'div span b i em strong small code kbd samp sub sup u s mark abbr cite q time label section article aside header footer nav main figure figcaption blockquote img br hr wbr'.split(
    ' ',
  ),
);
const VOID = new Set(['img', 'br', 'hr', 'wbr']);

const SVG_TAGS = new Set(
  'svg animate animateMotion animateTransform circle clipPath defs desc ellipse feBlend feColorMatrix feComponentTransfer feComposite feConvolveMatrix feDiffuseLighting feDisplacementMap feDistantLight feDropShadow feFlood feFuncA feFuncB feFuncG feFuncR feGaussianBlur feImage feMerge feMergeNode feMorphology feOffset fePointLight feSpecularLighting feSpotLight feTile feTurbulence filter g image line linearGradient marker mask metadata mpath path pattern polygon polyline radialGradient rect set stop switch symbol text textPath tspan use view'.split(
    ' ',
  ),
);

/** Mixed-case SVG attributes the HTML parser restores after lowercasing; other mixed-case names would not round-trip. */
const SVG_CAMEL = new Set(
  'attributeName attributeType baseFrequency baseProfile calcMode clipPathUnits diffuseConstant edgeMode filterUnits glyphRef gradientTransform gradientUnits kernelMatrix kernelUnitLength keyPoints keySplines keyTimes lengthAdjust limitingConeAngle markerHeight markerUnits markerWidth maskContentUnits maskUnits numOctaves pathLength patternContentUnits patternTransform patternUnits pointsAtX pointsAtY pointsAtZ preserveAlpha preserveAspectRatio primitiveUnits refX refY repeatCount repeatDur requiredExtensions requiredFeatures specularConstant specularExponent spreadMethod startOffset stdDeviation surfaceScale systemLanguage tableValues targetX targetY textLength viewBox viewTarget xChannelSelector yChannelSelector zoomAndPan'.split(
    ' ',
  ),
);

/** Props a template cannot express: they are properties, handlers or runtime-only. */
const NOT_STATIC = new Set([
  'key',
  'ref',
  'children',
  'dangerouslySetInnerHTML',
  'innerHTML',
  'style',
  'value',
  'defaultValue',
  'checked',
  'defaultChecked',
  'selected',
  'multiple',
  'muted',
  'autoFocus',
  'suppressHydrationWarning',
  'suppressContentEditableWarning',
  'is',
]);

// These tables mirror the attribute rules of the React DOM runtime (`@surgijs/compat` dom-props).
const BOOLEAN = new Set(
  'allowFullScreen async autoPlay controls default defer disabled disablePictureInPicture disableRemotePlayback formNoValidate hidden inert loop noModule noValidate open playsInline readOnly required reversed scoped seamless itemScope'.split(
    ' ',
  ),
);
const BOOLEANISH = new Set('contentEditable draggable spellCheck value autoReverse externalResourcesRequired focusable preserveAlpha'.split(' '));
const OVERLOADED_BOOLEAN = new Set(['capture', 'download']);
const ALIASES: Record<string, string> = {
  className: 'class',
  htmlFor: 'for',
  acceptCharset: 'accept-charset',
  httpEquiv: 'http-equiv',
  panose1: 'panose-1',
  xHeight: 'x-height',
};
const SVG_KEBAB =
  /^(?:accent|alignment|arabic|baseline|cap|clip(?!PathUnits)|color|dominant|enable|fill|flood|font|glyph(?!Ref)|horiz|image|letter|lighting|marker(?!Height|Units|Width)|overline|paint|pointer|rendering|shape|stop|strikethrough|stroke|text(?!Length)|transform(?=Origin)|underline|unicode|units|v(?=Alphabetic|Hanging|Ideographic|Mathematical)|vector|vert|word|writing)[A-Z]/;

/** DOM attribute for a React prop name. */
export function reactAttributeName(name: string): string {
  if (ALIASES[name]) return ALIASES[name]!;
  if (/^xlink[A-Z]/.test(name)) return 'xlink:' + name.slice(5).toLowerCase();
  if (/^xml[A-Z]/.test(name)) return 'xml:' + name.slice(3).toLowerCase();
  if (SVG_KEBAB.test(name)) return name.replace(/[A-Z]/g, (c) => '-' + c.toLowerCase());
  return name;
}

/** Markup React DOM produces for a literal prop value, `''` when it sets no attribute, `null` when a template cannot hold it. */
function staticAttr(name: string, value: unknown, svg: boolean): string | null {
  if (NOT_STATIC.has(name) || /^on[A-Z]/.test(name) || name.includes(':') || name.startsWith('xmlns')) return null;
  const attr = reactAttributeName(name);
  if (attr.includes(':')) return null;
  if (/[A-Z]/.test(attr) && !(svg && SVG_CAMEL.has(attr))) return null;
  if (value == null) return '';
  let text: string;
  if (BOOLEAN.has(name)) {
    if (!value) return '';
    text = '';
  } else if (OVERLOADED_BOOLEAN.has(name)) {
    if (value === false) return '';
    text = value === true ? '' : String(value);
  } else if (typeof value === 'boolean') {
    if (!attr.startsWith('data-') && !attr.startsWith('aria-') && !BOOLEANISH.has(name)) return '';
    text = String(value);
  } else text = String(value);
  return ` ${svg ? attr : attr.toLowerCase()}="${escAttr(text)}"`;
}

/**
 * Compiles JSX into automatic-runtime `jsx()` calls. Host elements built only from literals are
 * created once at module load, so the reconciler sees the same element and skips the subtree.
 * With `templates`, a static host subtree inside a host element becomes one `staticElement`
 * that the runtime clones from a parsed template.
 */
export class ReactCompiler {
  readonly helpers = new Map<string, string>();
  readonly hoistedLines: string[] = [];
  readonly src: string;
  readonly templates: boolean;
  private readonly hoisted = new Map<string, string>();
  private uid = 0;

  constructor(src: string, templates: boolean) {
    this.src = src;
    this.templates = templates;
  }

  h(name: string): string {
    let alias = this.helpers.get(name);
    if (!alias) this.helpers.set(name, (alias = `_$${name}`));
    return alias;
  }

  private text(n: Node): string {
    return this.src.slice(n.start, n.end);
  }

  private hoist(prefix: string, body: string): string {
    let name = this.hoisted.get(body);
    if (!name) {
      name = `${prefix}${++this.uid}`;
      this.hoisted.set(body, name);
      this.hoistedLines.push(`const ${name} = /*#__PURE__*/ ${body};`);
    }
    return name;
  }

  /** Source text of `node` with nested JSX compiled. */
  rewrite(node: Node): string {
    if (isJsx(node)) return this.jsx(node);
    let out = '';
    let pos = node.start;
    const walk = (n: Node): void => {
      if (isJsx(n)) {
        out += this.src.slice(pos, n.start) + this.jsx(n);
        pos = n.end;
        return;
      }
      forEachChild(n, walk);
    };
    forEachChild(node, walk);
    return out + this.src.slice(pos, node.end);
  }

  private expr(x: Expression): string {
    const code = this.rewrite(x);
    return strip(x).type === 'SequenceExpression' ? `(${code})` : code;
  }

  jsx(node: Jsx): string {
    return this.lift(this.build(node, null)).code;
  }

  private lift(b: Built): Built {
    return b.element && b.constant ? { code: this.hoist('_el$', b.code), constant: true } : b;
  }

  private tag(node: JSXElement): { code: string; host: string | null } {
    const name = node.openingElement.name;
    if (name.type === 'JSXIdentifier') {
      if (name.name === 'this') return { code: 'this', host: null };
      if (/^[a-z]/.test(name.name) || name.name.includes('-')) return { code: JSON.stringify(name.name), host: name.name };
      return { code: name.name, host: null };
    }
    if (name.type === 'JSXNamespacedName') {
      const full = `${name.namespace.name}:${name.name.name}`;
      return { code: JSON.stringify(full), host: full };
    }
    return { code: this.text(name), host: null };
  }

  /**
   * `svg`: whether host children of the enclosing element are in the SVG namespace, `null` when unknown.
   */
  private build(node: Jsx, svg: boolean | null): Built {
    if (node.type === 'JSXFragment') {
      const children = this.children(node.children, null, false).map((c) => this.lift(c));
      return { code: this.call(this.h('Fragment'), [], children, null), constant: false };
    }
    const { code: tagCode, host } = this.tag(node);
    const childSvg = host === null ? null : host === 'svg' || SVG_TAGS.has(host) ? true : host === 'foreignObject' ? false : host === 'a' ? svg : false;
    const props: string[] = [];
    let key: string | null = null;
    let spread = false;
    let constant = host !== null && !host.includes(':');
    for (const a of node.openingElement.attributes as JSXAttributeItem[]) {
      if (a.type === 'JSXSpreadAttribute') {
        spread = true;
        constant = false;
        props.push(`...${this.expr(a.argument)}`);
        continue;
      }
      const name = a.name.type === 'JSXNamespacedName' ? `${a.name.namespace.name}:${a.name.name.name}` : a.name.name;
      const value = this.lift(this.attrValue(a.value));
      if (!value.constant || name === 'ref') constant = false;
      if (name === 'key' && !spread) key = value.code;
      else props.push(`${propKey(name)}: ${value.code}`);
    }
    let children = this.children(node.children, host === null ? null : childSvg, host !== null);
    if (children.some((c) => !c.constant)) constant = false;
    if (!constant) children = children.map((c) => this.lift(c));
    return { code: this.call(tagCode, props, children, key), constant, element: true };
  }

  private call(tag: string, props: string[], children: Built[], key: string | null): string {
    const list = [...props];
    if (children.length === 1) list.push(`children: ${children[0]!.code}`);
    else if (children.length > 1) list.push(`children: [${children.map((c) => c.code).join(', ')}]`);
    const fn = this.h(children.length > 1 ? 'jsxs' : 'jsx');
    const obj = list.length ? `{ ${list.join(', ')} }` : '{}';
    return `${fn}(${tag}, ${obj}${key === null ? '' : `, ${key}`})`;
  }

  private attrValue(value: any): Built {
    if (value == null) return { code: 'true', constant: true };
    if (value.type === 'Literal') return { code: JSON.stringify(decodeEntities(this.src.slice(value.start + 1, value.end - 1))), constant: true };
    if (value.type === 'JSXExpressionContainer') {
      const e = value.expression;
      if (e.type === 'JSXEmptyExpression') return { code: 'true', constant: true };
      if (isJsx(e)) return this.child(e, null, false);
      return { code: this.expr(e), constant: isLiteral(e) };
    }
    return this.child(value, null, false);
  }

  /** A nested element. Inside a host parent, a static host subtree may become a template. */
  private child(node: Jsx, svg: boolean | null, inHost: boolean): Built {
    if (inHost && this.templates && svg !== null && node.type === 'JSXElement') {
      const count = { n: 0 };
      const html = this.markup(node, svg, count);
      if (html !== null && count.n >= 2) {
        return { code: this.hoist('_st$', `${this.h('staticElement')}(${JSON.stringify(html)}${svg ? ', 1' : ''})`), constant: true };
      }
    }
    return this.build(node, svg);
  }

  private children(list: JSXChild[], svg: boolean | null, inHost: boolean): Built[] {
    const out: Built[] = [];
    for (const c of list) {
      if (c.type === 'JSXText') {
        const t = cleanText(this.text(c));
        if (t) out.push({ code: JSON.stringify(decodeEntities(t)), constant: true });
      } else if (c.type === 'JSXExpressionContainer') {
        const e = c.expression;
        if (e.type === 'JSXEmptyExpression') continue;
        if (isJsx(e)) out.push(this.child(e, svg, inHost));
        else out.push({ code: this.expr(e), constant: isLiteral(e) });
      } else if (c.type === 'JSXSpreadChild') {
        throw new SyntaxError('Spread children are not supported with target "react".');
      } else out.push(this.child(c, svg, inHost));
    }
    return out;
  }

  /** HTML for a host subtree made only of literals, or `null`. Counts elements in `count.n`. */
  private markup(node: JSXElement, svg: boolean, count: { n: number }): string | null {
    const name = node.openingElement.name;
    if (name.type !== 'JSXIdentifier') return null;
    const tag = name.name;
    if (svg ? !SVG_TAGS.has(tag) : !HTML_SAFE.has(tag) && tag !== 'svg') return null;
    const inSvg = svg || tag === 'svg';
    count.n++;
    let html = `<${tag}`;
    for (const a of node.openingElement.attributes as JSXAttributeItem[]) {
      if (a.type !== 'JSXAttribute' || a.name.type !== 'JSXIdentifier') return null;
      const v = a.value;
      let value: unknown;
      if (v == null) value = true;
      else if (v.type === 'Literal') value = decodeEntities(this.src.slice(v.start + 1, v.end - 1));
      else if (v.type === 'JSXExpressionContainer' && v.expression.type !== 'JSXEmptyExpression' && isLiteral(v.expression)) value = literalValue(v.expression);
      else return null;
      const attr = staticAttr(a.name.name, value, inSvg);
      if (attr === null) return null;
      html += attr;
    }
    html += '>';
    if (VOID.has(tag)) return node.children.some((c) => c.type !== 'JSXText' || cleanText(this.text(c))) ? null : html;
    let lastText = false;
    for (const c of node.children) {
      let text: string | null = null;
      if (c.type === 'JSXText') {
        const t = cleanText(this.text(c));
        if (!t) continue;
        text = decodeEntities(t);
      } else if (c.type === 'JSXExpressionContainer') {
        const e = c.expression;
        if (e.type === 'JSXEmptyExpression') continue;
        if (!isLiteral(e)) return null;
        const v = literalValue(e);
        if (typeof v !== 'string' && typeof v !== 'number') return null;
        text = String(v);
      } else if (c.type === 'JSXElement') {
        const inner = this.markup(c, inSvg && tag !== 'foreignObject', count);
        if (inner === null) return null;
        html += inner;
        lastText = false;
        continue;
      } else return null;
      // React creates one text node per child; adjacent texts would merge into one in markup.
      if (lastText || text === '') return null;
      html += escText(text);
      lastText = true;
    }
    return html + `</${tag}>`;
  }
}

function isLiteral(e: Expression): boolean {
  const x = strip(e);
  if (x.type === 'Literal') return !('regex' in x && x.regex) && typeof x.value !== 'bigint';
  if (x.type === 'TemplateLiteral') return x.expressions.length === 0;
  if (x.type === 'UnaryExpression') return (x.operator === '-' || x.operator === '+') && strip(x.argument).type === 'Literal' && typeof (strip(x.argument) as { value: unknown }).value === 'number';
  return false;
}

function literalValue(e: Expression): unknown {
  const x = strip(e);
  if (x.type === 'Literal') return x.value;
  if (x.type === 'TemplateLiteral') return x.quasis[0]!.value.cooked;
  if (x.type === 'UnaryExpression') {
    const v = (strip(x.argument) as { value: number }).value;
    return x.operator === '-' ? -v : v;
  }
  return undefined;
}
