export const SVG_NS = 'http://www.w3.org/2000/svg';
export const MATH_NS = 'http://www.w3.org/1998/Math/MathML';
const XLINK_NS = 'http://www.w3.org/1999/xlink';
const XML_NS = 'http://www.w3.org/XML/1998/namespace';

/** Props the reconciler handles itself; they never reach the DOM as attributes. */
export const RESERVED = new Set([
  'children',
  'key',
  'ref',
  'dangerouslySetInnerHTML',
  'suppressHydrationWarning',
  'suppressContentEditableWarning',
  'autoFocus',
  'defaultValue',
  'defaultChecked',
  'innerHTML',
]);

export const BOOLEAN = new Set(
  'allowFullScreen async autoPlay controls default defer disabled disablePictureInPicture disableRemotePlayback formNoValidate hidden inert loop noModule noValidate open playsInline readOnly required reversed scoped seamless itemScope'.split(
    ' ',
  ),
);
export const BOOLEANISH = new Set('contentEditable draggable spellCheck value autoReverse externalResourcesRequired focusable preserveAlpha'.split(' '));
export const OVERLOADED_BOOLEAN = new Set(['capture', 'download']);
const PROPERTIES = new Set(['checked', 'multiple', 'muted', 'selected']);
const ALIASES: Record<string, string> = {
  className: 'class',
  htmlFor: 'for',
  acceptCharset: 'accept-charset',
  httpEquiv: 'http-equiv',
  panose1: 'panose-1',
  xHeight: 'x-height',
  xmlnsXlink: 'xmlns:xlink',
};
const SVG_KEBAB =
  /^(?:accent|alignment|arabic|baseline|cap|clip(?!PathUnits)|color|dominant|enable|fill|flood|font|glyph(?!Ref)|horiz|image|letter|lighting|marker(?!Height|Units|Width)|overline|paint|pointer|rendering|shape|stop|strikethrough|stroke|text(?!Length)|transform(?=Origin)|underline|unicode|units|v(?=Alphabetic|Hanging|Ideographic|Mathematical)|vector|vert|word|writing)[A-Z]/;

const attrCache = new Map<string, string>();

/** DOM attribute for a React prop name. */
export function attributeName(name: string): string {
  let a = attrCache.get(name);
  if (a !== undefined) return a;
  if (ALIASES[name]) a = ALIASES[name]!;
  else if (/^xlink[A-Z]/.test(name)) a = 'xlink:' + name.slice(5).toLowerCase();
  else if (/^xml[A-Z]/.test(name)) a = 'xml:' + name.slice(3).toLowerCase();
  else if (SVG_KEBAB.test(name)) a = name.replace(/[A-Z]/g, (c) => '-' + c.toLowerCase());
  else a = name;
  attrCache.set(name, a);
  return a;
}

const UNITLESS = new Set(
  'animationIterationCount aspectRatio borderImageOutset borderImageSlice borderImageWidth boxFlex boxFlexGroup boxOrdinalGroup columnCount columns flex flexGrow flexPositive flexShrink flexNegative flexOrder gridArea gridRow gridRowEnd gridRowSpan gridRowStart gridColumn gridColumnEnd gridColumnSpan gridColumnStart fontWeight lineClamp lineHeight opacity order orphans scale tabSize widows zIndex zoom fillOpacity floodOpacity stopOpacity strokeDasharray strokeDashoffset strokeMiterlimit strokeOpacity strokeWidth MozAnimationIterationCount MozBoxFlex MozBoxFlexGroup MozLineClamp msAnimationIterationCount msFlex msZoom msFlexGrow msFlexNegative msFlexOrder msFlexPositive msFlexShrink msGridColumn msGridColumnSpan msGridRow msGridRowSpan WebkitAnimationIterationCount WebkitBoxFlex WebKitBoxFlexGroup WebkitBoxOrdinalGroup WebkitColumnCount WebkitColumns WebkitFlex WebkitFlexGrow WebkitFlexPositive WebkitFlexShrink WebkitLineClamp'.split(
    ' ',
  ),
);

export function styleValue(name: string, value: unknown): string {
  if (value == null || typeof value === 'boolean' || value === '') return '';
  if (typeof value === 'number' && value !== 0 && !name.startsWith('--') && !UNITLESS.has(name)) return value + 'px';
  return ('' + value).trim();
}

function setStyle(style: CSSStyleDeclaration, name: string, value: unknown): void {
  const v = styleValue(name, value);
  if (name.startsWith('--')) style.setProperty(name, v);
  else if (name === 'float') style.cssFloat = v;
  else (style as any)[name] = v;
}

function updateStyle(dom: HTMLElement, prev: any, next: any): void {
  const style = dom.style;
  if (typeof next === 'string') {
    style.cssText = next;
    return;
  }
  if (typeof prev === 'string') {
    style.cssText = '';
    prev = null;
  }
  if (prev) for (const k in prev) if (!next || !(k in next) || next[k] == null) if (prev[k] != null) setStyle(style, k, null);
  if (next) for (const k in next) if (!prev || prev[k] !== next[k]) setStyle(style, k, next[k]);
}

const toStr = (v: unknown): string => '' + (typeof v === 'function' || typeof v === 'symbol' ? '' : v);

/* ------------------------------------------------------------------ value tracking */

interface Tracker {
  value: string;
}

const isCheckable = (el: any): boolean => el.nodeName === 'INPUT' && (el.type === 'checkbox' || el.type === 'radio');

const valueOf = (el: any): string => (isCheckable(el) ? (el.checked ? 'true' : 'false') : el.value);

/**
 * Wraps the instance's `value`/`checked` so writes from code update the tracked value.
 * A change event fires `onChange` only when the node differs from what was last tracked,
 * which is how writes through the prototype setter (used to bubble form events) still notify.
 */
export function track(el: any): void {
  if (el._valueTracker) return;
  const field = isCheckable(el) ? 'checked' : 'value';
  const desc = Object.getOwnPropertyDescriptor(el.constructor.prototype, field);
  const tracker: Tracker = { value: valueOf(el) };
  el._valueTracker = tracker;
  if (!desc || typeof desc.get !== 'function' || typeof desc.set !== 'function') return;
  const { get, set } = desc;
  Object.defineProperty(el, field, {
    configurable: true,
    enumerable: desc.enumerable,
    get() {
      return get.call(this);
    },
    set(v: unknown) {
      tracker.value = field === 'checked' ? (v ? 'true' : 'false') : '' + v;
      set.call(this, v);
    },
  });
}

/** Whether the node's value moved since the last tracked write; records the new value. */
export function updateValueIfChanged(el: any): boolean {
  const tracker: Tracker | undefined = el._valueTracker;
  if (!tracker) return true;
  const next = valueOf(el);
  if (next === tracker.value) return false;
  tracker.value = next;
  return true;
}

/* ------------------------------------------------------------------ props */

function setAttr(dom: Element, name: string, value: unknown, svg: boolean, custom: boolean): void {
  if (custom && !name.includes('-') && name in dom && typeof value !== 'string') {
    (dom as any)[name] = value;
    return;
  }
  const attr = attributeName(name);
  if (value == null || typeof value === 'function' || typeof value === 'symbol') {
    removeAttr(dom, attr);
    return;
  }
  if (BOOLEAN.has(name)) {
    if (value) dom.setAttribute(attr, '');
    else dom.removeAttribute(attr);
    return;
  }
  if (OVERLOADED_BOOLEAN.has(name)) {
    if (value === true) dom.setAttribute(attr, '');
    else if (value === false) dom.removeAttribute(attr);
    else dom.setAttribute(attr, '' + value);
    return;
  }
  if (typeof value === 'boolean') {
    const prefixed = attr.startsWith('data-') || attr.startsWith('aria-');
    if (!prefixed && !BOOLEANISH.has(name) && !custom) {
      dom.removeAttribute(attr);
      return;
    }
    if (custom && !prefixed) {
      if (value) dom.setAttribute(attr, '');
      else dom.removeAttribute(attr);
      return;
    }
  }
  if (attr.startsWith('xlink:')) dom.setAttributeNS(XLINK_NS, attr, '' + value);
  else if (attr.startsWith('xml:')) dom.setAttributeNS(XML_NS, attr, '' + value);
  else dom.setAttribute(attr, '' + value);
  void svg;
}

function removeAttr(dom: Element, attr: string): void {
  if (attr.startsWith('xlink:')) dom.removeAttributeNS(XLINK_NS, attr.slice(6));
  else if (attr.startsWith('xml:')) dom.removeAttributeNS(XML_NS, attr.slice(4));
  else dom.removeAttribute(attr);
}

export type ListenFn = (dom: Element, name: string, value: unknown) => void;

/** Applies `next` over `prev` (null on mount) for element `dom` of tag `type`. */
export function setProps(dom: any, type: string, prev: any, next: any, svg: boolean, listen: ListenFn): void {
  const custom = type.includes('-') || next.is != null;
  const mount = prev === null;
  if (prev) {
    for (const k in prev) {
      if (k in next || RESERVED.has(k) || prev[k] == null) continue;
      if (k === 'value' || k === 'checked') continue;
      applyProp(dom, type, k, null, prev[k], svg, custom, listen);
    }
  }
  for (const k in next) {
    if (RESERVED.has(k)) continue;
    const v = next[k];
    if (!mount && prev[k] === v) continue;
    if (mount && v == null) continue;
    if (k === 'value' || k === 'checked') {
      if (type === 'input' || type === 'textarea' || type === 'select') continue;
    }
    if (type === 'input' && (k === 'type' || k === 'name')) continue;
    applyProp(dom, type, k, v, mount ? undefined : prev[k], svg, custom, listen);
  }
  if (type === 'input') updateInput(dom, prev, next, mount);
  else if (type === 'textarea') updateTextarea(dom, next, mount);
}

function applyProp(dom: any, type: string, k: string, v: unknown, pv: unknown, svg: boolean, custom: boolean, listen: ListenFn): void {
  if (k.length > 2 && k.charCodeAt(0) === 111 && k.charCodeAt(1) === 110 && k.charCodeAt(2) < 91 && k.charCodeAt(2) > 64) {
    listen(dom, k, v);
    return;
  }
  if (k === 'style') updateStyle(dom, pv, v);
  else if (PROPERTIES.has(k) && !svg) {
    if (k === 'selected' && type === 'option') dom.selected = !!v;
    else dom[k] = !!v;
  } else setAttr(dom, k, v, svg, custom);
}

function updateInput(dom: any, prev: any, next: any, mount: boolean): void {
  const { type, name, value, defaultValue, checked, defaultChecked } = next;
  if (mount || prev.type !== type) {
    if (type != null && typeof type !== 'function' && typeof type !== 'symbol' && typeof type !== 'boolean') dom.type = type;
    else if (!mount) dom.removeAttribute('type');
  }
  const button = type === 'submit' || type === 'reset';
  if (mount) {
    if (value != null || defaultValue != null) {
      if (!(button && value == null)) {
        const initial = value != null ? toStr(value) : defaultValue != null ? toStr(defaultValue) : '';
        if (initial !== dom.value) dom.value = initial;
        dom.defaultValue = initial;
      }
    }
    const c = checked != null ? checked : defaultChecked;
    const initialChecked = typeof c !== 'function' && typeof c !== 'symbol' && !!c;
    dom.checked = initialChecked;
    dom.defaultChecked = !dom.defaultChecked;
    dom.defaultChecked = initialChecked;
  } else {
    if (value != null) {
      if (type === 'number') {
        if ((value === 0 && dom.value === '') || dom.value != value) dom.value = toStr(value);
      } else if (dom.value !== toStr(value)) dom.value = toStr(value);
    } else if (button) {
      dom.removeAttribute('value');
    }
    if (value != null) setDefaultValue(dom, type, value);
    else if (defaultValue != null) setDefaultValue(dom, type, defaultValue);
    else if (prev.defaultValue != null || prev.value != null) dom.removeAttribute('value');
    if (checked == null && defaultChecked != null) dom.defaultChecked = !!defaultChecked;
    if (checked != null) dom.checked = !!checked && typeof checked !== 'function' && typeof checked !== 'symbol';
  }
  if (mount || prev.name !== name) {
    if (name != null && typeof name !== 'function' && typeof name !== 'symbol' && typeof name !== 'boolean') dom.name = toStr(name);
    else if (!mount) dom.removeAttribute('name');
  }
}

function setDefaultValue(dom: any, type: string, value: unknown): void {
  if (type !== 'number' || dom.ownerDocument.activeElement !== dom) {
    if (dom.defaultValue !== toStr(value)) dom.defaultValue = toStr(value);
  }
}

function updateTextarea(dom: any, next: any, mount: boolean): void {
  const { value, defaultValue, children } = next;
  if (mount) {
    let initial = value != null ? value : defaultValue != null ? defaultValue : children;
    if (Array.isArray(initial)) initial = initial[0];
    const text = initial != null ? toStr(initial) : '';
    dom.defaultValue = text;
    if (dom.value !== text) dom.value = text;
    return;
  }
  if (value != null) {
    const s = toStr(value);
    if (s !== dom.value) dom.value = s;
    if (defaultValue == null && dom.defaultValue !== s) dom.defaultValue = s;
  }
  if (defaultValue != null) dom.defaultValue = toStr(defaultValue);
}

/** `<select value>` and `defaultValue`, applied once the options exist. */
export function updateSelect(dom: any, prev: any, next: any): void {
  const multiple = !!next.multiple;
  if (prev === null || !!prev.multiple !== multiple) dom.multiple = multiple;
  let value = next.value;
  if (value == null) {
    if (prev !== null && prev.value == null && !!prev.multiple === multiple) return;
    value = next.defaultValue;
    if (value == null) {
      if (prev !== null && prev.value != null) value = multiple ? [] : '';
      else return;
    }
  }
  const options = dom.options;
  if (multiple) {
    const set = new Set((value as unknown[]).map((v) => '$' + toStr(v)));
    for (let i = 0; i < options.length; i++) {
      const selected = set.has('$' + options[i].value);
      if (options[i].selected !== selected) options[i].selected = selected;
      if (selected) options[i].defaultSelected = true;
    }
    return;
  }
  const s = toStr(value);
  let fallback: any = null;
  for (let i = 0; i < options.length; i++) {
    if (options[i].value === s) {
      options[i].selected = true;
      options[i].defaultSelected = true;
      return;
    }
    if (fallback === null && !options[i].disabled) fallback = options[i];
  }
  if (fallback !== null) fallback.selected = true;
}

export const isControlled = (props: any): boolean => props.value != null || props.checked != null;

/** After an event, puts a controlled input back to the value its props say. */
export function restoreControlled(dom: any, type: string, props: any): void {
  if (type === 'input') {
    if (props.value != null && dom.value !== toStr(props.value)) dom.value = toStr(props.value);
    if (props.checked != null && dom.checked !== !!props.checked) dom.checked = !!props.checked;
    if (props.type === 'radio' && props.name != null && props.checked != null) {
      const root = dom.getRootNode?.() ?? dom.ownerDocument;
      const group = root.querySelectorAll?.(`input[name=${JSON.stringify('' + props.name)}][type="radio"]`) ?? [];
      for (const other of group) {
        if (other === dom || other.form !== dom.form) continue;
        const f = other.__rf;
        if (f && f.props.checked != null && other.checked !== !!f.props.checked) other.checked = !!f.props.checked;
        if (other._valueTracker) updateValueIfChanged(other);
      }
    }
  } else if (type === 'textarea') {
    if (props.value != null && dom.value !== toStr(props.value)) dom.value = toStr(props.value);
  } else if (type === 'select') {
    if (props.value != null) updateSelect(dom, null, props);
  }
}
