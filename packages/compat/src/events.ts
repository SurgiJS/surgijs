import { HOST, MOUNTED, PORTAL, ROOT, type Fiber } from './fiber.ts';
import { isControlled, restoreControlled, updateValueIfChanged } from './dom-props.ts';
import { flushSyncWork, runDiscrete } from './reconciler.ts';

/** Native events listened to on each root and portal container, with the React name they map to. */
const DELEGATED: Record<string, string> = {
  auxclick: 'AuxClick',
  beforeinput: 'BeforeInput',
  click: 'Click',
  contextmenu: 'ContextMenu',
  copy: 'Copy',
  cut: 'Cut',
  paste: 'Paste',
  dblclick: 'DoubleClick',
  drag: 'Drag',
  dragend: 'DragEnd',
  dragenter: 'DragEnter',
  dragexit: 'DragExit',
  dragleave: 'DragLeave',
  dragover: 'DragOver',
  dragstart: 'DragStart',
  drop: 'Drop',
  focusin: 'Focus',
  focusout: 'Blur',
  input: 'Input',
  change: 'Change',
  keydown: 'KeyDown',
  keypress: 'KeyPress',
  keyup: 'KeyUp',
  mousedown: 'MouseDown',
  mousemove: 'MouseMove',
  mouseout: 'MouseOut',
  mouseover: 'MouseOver',
  mouseup: 'MouseUp',
  pointercancel: 'PointerCancel',
  pointerdown: 'PointerDown',
  pointermove: 'PointerMove',
  pointerout: 'PointerOut',
  pointerover: 'PointerOver',
  pointerup: 'PointerUp',
  gotpointercapture: 'GotPointerCapture',
  lostpointercapture: 'LostPointerCapture',
  touchcancel: 'TouchCancel',
  touchend: 'TouchEnd',
  touchmove: 'TouchMove',
  touchstart: 'TouchStart',
  wheel: 'Wheel',
  submit: 'Submit',
  reset: 'Reset',
  compositionend: 'CompositionEnd',
  compositionstart: 'CompositionStart',
  compositionupdate: 'CompositionUpdate',
  animationend: 'AnimationEnd',
  animationiteration: 'AnimationIteration',
  animationstart: 'AnimationStart',
  transitionend: 'TransitionEnd',
  transitionrun: 'TransitionRun',
  transitionstart: 'TransitionStart',
  transitioncancel: 'TransitionCancel',
};

/** React name → native event, for events React attaches to the element itself. */
const DIRECT: Record<string, string> = {
  Scroll: 'scroll',
  ScrollEnd: 'scrollend',
  Load: 'load',
  Error: 'error',
  Abort: 'abort',
  Toggle: 'toggle',
  BeforeToggle: 'beforetoggle',
  Cancel: 'cancel',
  Close: 'close',
  Invalid: 'invalid',
  MouseEnter: 'mouseenter',
  MouseLeave: 'mouseleave',
  PointerEnter: 'pointerenter',
  PointerLeave: 'pointerleave',
  CanPlay: 'canplay',
  CanPlayThrough: 'canplaythrough',
  DurationChange: 'durationchange',
  Emptied: 'emptied',
  Encrypted: 'encrypted',
  Ended: 'ended',
  LoadedData: 'loadeddata',
  LoadedMetadata: 'loadedmetadata',
  LoadStart: 'loadstart',
  Pause: 'pause',
  Play: 'play',
  Playing: 'playing',
  Progress: 'progress',
  RateChange: 'ratechange',
  Resize: 'resize',
  Seeked: 'seeked',
  Seeking: 'seeking',
  Stalled: 'stalled',
  Suspend: 'suspend',
  TimeUpdate: 'timeupdate',
  VolumeChange: 'volumechange',
  Waiting: 'waiting',
  Select: 'select',
};

const DISCRETE = new Set(
  'cancel click close contextmenu copy cut auxclick dblclick dragend dragstart drop focusin focusout input invalid keydown keypress keyup mousedown mouseup paste pause play pointercancel pointerdown pointerup ratechange reset resize seeked submit touchcancel touchend touchstart volumechange change selectionchange textInput compositionstart compositionend compositionupdate beforeblur afterblur beforeinput blur fullscreenchange focus hashchange popstate select selectstart'.split(
    ' ',
  ),
);

export const isDiscreteEvent = (type: string): boolean => DISCRETE.has(type);

const NATIVE_KEYS = [
  'bubbles', 'cancelable', 'eventPhase', 'isTrusted', 'timeStamp', 'detail', 'view', 'screenX', 'screenY', 'clientX',
  'clientY', 'pageX', 'pageY', 'offsetX', 'offsetY', 'ctrlKey', 'shiftKey', 'altKey', 'metaKey', 'button', 'buttons',
  'relatedTarget', 'movementX', 'movementY', 'pointerId', 'width', 'height', 'pressure', 'tangentialPressure', 'tiltX',
  'tiltY', 'twist', 'pointerType', 'isPrimary', 'code', 'location', 'repeat', 'locale', 'charCode', 'keyCode', 'which',
  'touches', 'targetTouches', 'changedTouches', 'deltaX', 'deltaY', 'deltaZ', 'deltaMode', 'clipboardData', 'data',
  'dataTransfer', 'animationName', 'elapsedTime', 'pseudoElement', 'propertyName', 'newState', 'oldState', 'inputType',
  'isComposing', 'submitter',
];

const NORMALIZE_KEY: Record<string, string> = {
  Esc: 'Escape', Spacebar: ' ', Left: 'ArrowLeft', Up: 'ArrowUp', Right: 'ArrowRight', Down: 'ArrowDown', Del: 'Delete',
  Win: 'OS', Menu: 'ContextMenu', Apps: 'ContextMenu', Scroll: 'ScrollLock', MozPrintableKey: 'Unidentified',
};
const KEY_CODES: Record<number, string> = {
  8: 'Backspace', 9: 'Tab', 12: 'Clear', 13: 'Enter', 16: 'Shift', 17: 'Control', 18: 'Alt', 19: 'Pause', 20: 'CapsLock',
  27: 'Escape', 32: ' ', 33: 'PageUp', 34: 'PageDown', 35: 'End', 36: 'Home', 37: 'ArrowLeft', 38: 'ArrowUp',
  39: 'ArrowRight', 40: 'ArrowDown', 45: 'Insert', 46: 'Delete', 112: 'F1', 113: 'F2', 114: 'F3', 115: 'F4', 116: 'F5',
  117: 'F6', 118: 'F7', 119: 'F8', 120: 'F9', 121: 'F10', 122: 'F11', 123: 'F12', 144: 'NumLock', 145: 'ScrollLock', 224: 'Meta',
};

function eventKey(native: any): string | undefined {
  if (native.key) {
    const k = NORMALIZE_KEY[native.key] ?? native.key;
    if (k !== 'Unidentified') return k;
  }
  if (native.type === 'keypress') {
    const code = native.charCode || (native.keyCode === 13 ? 13 : 0);
    return code === 13 ? 'Enter' : code ? String.fromCharCode(code) : undefined;
  }
  if (native.type === 'keydown' || native.type === 'keyup') return KEY_CODES[native.keyCode] ?? 'Unidentified';
  return native.key;
}

const yes = (): boolean => true;
const no = (): boolean => false;

export class SyntheticEvent {
  [key: string]: any;
  constructor(reactName: string, type: string, native: Event, target: EventTarget | null) {
    this._reactName = reactName;
    this.type = type;
    this.nativeEvent = native;
    this.target = target;
    this.currentTarget = null;
    const n = native as any;
    for (const k of NATIVE_KEYS) if (k in n) this[k] = n[k];
    if ('key' in n || n.type === 'keypress' || n.type === 'keydown' || n.type === 'keyup') this.key = eventKey(n);
    const prevented = n.defaultPrevented != null ? n.defaultPrevented : n.returnValue === false;
    this.defaultPrevented = prevented;
    this.isDefaultPrevented = prevented ? yes : no;
    this.isPropagationStopped = no;
  }
  preventDefault(): void {
    this.defaultPrevented = true;
    const n = this.nativeEvent;
    if (!n) return;
    if (n.preventDefault) n.preventDefault();
    else n.returnValue = false;
    this.isDefaultPrevented = yes;
  }
  stopPropagation(): void {
    const n = this.nativeEvent;
    if (n) {
      if (n.stopPropagation) n.stopPropagation();
      else n.cancelBubble = true;
    }
    this.isPropagationStopped = yes;
  }
  getModifierState(key: string): boolean {
    const n = this.nativeEvent;
    return typeof n.getModifierState === 'function' ? n.getModifierState(key) : !!n[key === 'Control' ? 'ctrlKey' : key.toLowerCase() + 'Key'];
  }
  persist(): void {}
  isPersistent(): boolean {
    return true;
  }
}

/* ------------------------------------------------------------------ fiber lookup */

export function fiberOf(node: any): Fiber | null {
  while (node) {
    const f: Fiber | undefined = node.__rf;
    if (f) return f.flags & MOUNTED ? f : null;
    node = node.parentNode;
  }
  return null;
}

/** Container of the root or portal that owns `f`. */
function ownerContainer(f: Fiber): any {
  for (let p: Fiber | null = f; p; p = p.parent) if (p.tag === ROOT || p.tag === PORTAL) return p.dom;
  return null;
}

const listening = new WeakSet<object>();

export function listenToAll(container: EventTarget): void {
  if (listening.has(container)) return;
  listening.add(container);
  for (const type in DELEGATED) {
    container.addEventListener(type, (e) => dispatchDelegated(e, true, container), true);
    container.addEventListener(type, (e) => dispatchDelegated(e, false, container), false);
  }
}

const MOUSE_DISABLED = new Set(['onClick', 'onClickCapture', 'onDoubleClick', 'onDoubleClickCapture', 'onMouseDown', 'onMouseDownCapture', 'onMouseMove', 'onMouseMoveCapture', 'onMouseUp', 'onMouseUpCapture', 'onMouseEnter']);
const INTERACTIVE = new Set(['button', 'input', 'select', 'textarea']);

function blocked(f: Fiber, name: string): boolean {
  return MOUSE_DISABLED.has(name) && INTERACTIVE.has(f.type) && !!f.props.disabled;
}

const TEXT_INPUT = new Set(['color', 'date', 'datetime', 'datetime-local', 'email', 'month', 'number', 'password', 'range', 'search', 'tel', 'text', 'time', 'url', 'week']);

function changeTrigger(f: Fiber, native: string): boolean {
  const dom = f.dom;
  const tag = f.type;
  if (tag === 'select' || (tag === 'input' && dom.type === 'file')) return native === 'change';
  if (tag === 'input' && (dom.type === 'checkbox' || dom.type === 'radio')) return native === 'click';
  if (tag === 'textarea' || (tag === 'input' && (!dom.type || TEXT_INPUT.has(dom.type)))) return native === 'input' || native === 'change';
  return false;
}

function syntheticType(native: string): string {
  if (native === 'focusin') return 'focus';
  if (native === 'focusout') return 'blur';
  return native;
}

type Listener = [Fiber, (e: any) => void];

function collect(target: Fiber, name: string, capture: boolean): Listener[] {
  const out: Listener[] = [];
  for (let f: Fiber | null = target; f; f = f.parent) {
    if (f.tag !== HOST) continue;
    const h = f.props[name];
    if (typeof h === 'function' && !blocked(f, name)) out.push([f, h]);
  }
  if (capture) out.reverse();
  return out;
}

function run(listeners: Listener[], event: SyntheticEvent): void {
  let error: unknown = null;
  let failed = false;
  for (const [f, h] of listeners) {
    if (event.isPropagationStopped()) break;
    event.currentTarget = f.dom;
    try {
      h(event);
    } catch (e) {
      if (!failed) {
        failed = true;
        error = e;
      }
    }
  }
  event.currentTarget = null;
  if (failed) throw error;
}

function targetOf(native: Event): any {
  let t: any = native.target;
  if (t && t.correspondingUseElement) t = t.correspondingUseElement;
  return t && t.nodeType === 3 ? t.parentNode : t;
}

function dispatchDelegated(native: Event, capture: boolean, container: EventTarget): void {
  const domTarget = targetOf(native);
  let target = fiberOf(domTarget);
  while (target) {
    const owner = ownerContainer(target);
    if (owner === container) break;
    target = owner ? fiberOf(owner.parentNode) : null;
  }
  if (!target) return;
  const t = target;
  const type = native.type;
  let restore: Fiber | null = null;
  runDiscrete(isDiscreteEvent(type), () => {
    let error: unknown = null;
    let failed = false;
    const fire = (listeners: Listener[], event: SyntheticEvent): void => {
      if (!listeners.length) return;
      try {
        run(listeners, event);
      } catch (e) {
        if (!failed) {
          failed = true;
          error = e;
        }
      }
    };
    if (type !== 'change') {
      const name = 'on' + DELEGATED[type]! + (capture ? 'Capture' : '');
      fire(collect(t, name, capture), new SyntheticEvent(name, syntheticType(type), native, domTarget));
    }
    // React's change plugin runs from the bubble listener and fires both phases of `onChange`.
    if (!capture && t.tag === HOST && t.dom === domTarget && changeTrigger(t, type) && updateValueIfChanged(t.dom)) {
      fire(collect(t, 'onChangeCapture', true).concat(collect(t, 'onChange', false)), new SyntheticEvent('onChange', 'change', native, domTarget));
      if (isControlled(t.props)) restore = t;
    }
    if (failed) throw error;
  });
  if (restore) {
    flushSyncWork();
    const f: Fiber = restore;
    if (f.flags & MOUNTED) restoreControlled(f.dom, f.type, f.props);
  }
}

/* ------------------------------------------------------------------ direct listeners */

function direct(node: any, native: Event, capture: boolean): void {
  const f: Fiber | undefined = node.__rf;
  if (!f || !(f.flags & MOUNTED)) return;
  const reactName = node.__rd?.[native.type + (capture ? '!' : '')];
  if (!reactName) return;
  const h = f.props[reactName];
  if (typeof h !== 'function' || blocked(f, reactName)) return;
  const event = new SyntheticEvent(reactName, native.type, native, targetOf(native));
  event.currentTarget = node;
  runDiscrete(isDiscreteEvent(native.type), () => h(event));
}

function directBubble(this: any, native: Event): void {
  direct(this, native, false);
}

function directCapture(this: any, native: Event): void {
  direct(this, native, true);
}

/** Prop listener on a host node: delegated events need nothing; others get a native listener once. */
export function listen(dom: any, name: string, value: unknown): void {
  if (value == null) return;
  const capture = name.endsWith('Capture') && name !== 'onGotPointerCapture' && name !== 'onLostPointerCapture';
  const base = capture ? name.slice(2, -7) : name.slice(2);
  let native = DIRECT[base];
  if (!native) {
    if (!dom.localName?.includes('-') || DELEGATED_REACT.has(base) || base === 'Change') return;
    native = base;
  }
  const key = native + (capture ? '!' : '');
  const map = (dom.__rd ??= {});
  if (map[key]) return;
  map[key] = name;
  dom.addEventListener(native, capture ? directCapture : directBubble, capture);
}

const DELEGATED_REACT = new Set(Object.values(DELEGATED));
