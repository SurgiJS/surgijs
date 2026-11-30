import { flush } from '@surgijs/core';

type Init = Record<string, unknown>;

const MOUSE = /^(click|dblclick|contextmenu|mouse(down|up|move|over|out|enter|leave))$/;
const POINTER = /^pointer(down|up|move|over|out|enter|leave|cancel)$/;
const KEYBOARD = /^key(down|up|press)$/;
const FOCUS = /^(focus|blur|focusin|focusout)$/;

/** A browser-like event: bubbles, crosses shadow roots and can be cancelled unless `init` says otherwise. */
export function createEvent(type: string, init: Init = {}): Event {
  const full = { bubbles: true, composed: true, cancelable: true, ...init };
  // `focus` and `blur` do not bubble in a browser.
  if (/^(focus|blur)$/.test(type) && !('bubbles' in init)) full.bubbles = false;
  const G = globalThis as unknown as Record<string, new (type: string, init: Init) => Event | undefined>;
  const Ctor = POINTER.test(type) ? (G.PointerEvent ?? G.MouseEvent) : MOUSE.test(type) ? G.MouseEvent : KEYBOARD.test(type) ? G.KeyboardEvent : FOCUS.test(type) ? G.FocusEvent : type === 'input' ? G.InputEvent : null;
  if (Ctor) return new Ctor(type, full) as Event;
  return 'detail' in init ? new CustomEvent(type, full) : new Event(type, full);
}

/**
 * Dispatches an event on `target` and flushes the effects it caused, so the DOM is current when the
 * call returns. Returns `false` when a listener called `preventDefault()`.
 */
export function fireEvent(target: EventTarget, event: string | Event, init?: Init): boolean {
  const result = target.dispatchEvent(typeof event === 'string' ? createEvent(event, init) : event);
  flush();
  return result;
}

type Control = HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement;

function setValue(el: Control, value: string | boolean): void {
  const key = typeof value === 'boolean' ? 'checked' : 'value';
  // The native setter bypasses a property the component defined on the instance.
  const proto = Object.getPrototypeOf(el) as object;
  const set = Object.getOwnPropertyDescriptor(proto, key)?.set;
  if (set) set.call(el, value);
  else (el as unknown as Init)[key] = value;
}

fireEvent.click = (target: EventTarget, init?: Init) => fireEvent(target, 'click', init);
fireEvent.keyDown = (target: EventTarget, key: string, init?: Init) => fireEvent(target, 'keydown', { key, ...init });
fireEvent.keyUp = (target: EventTarget, key: string, init?: Init) => fireEvent(target, 'keyup', { key, ...init });
fireEvent.focus = (target: EventTarget) => fireEvent(target, 'focus');
fireEvent.blur = (target: EventTarget) => fireEvent(target, 'blur');
fireEvent.submit = (target: EventTarget) => fireEvent(target, 'submit');
/** Sets the value (or `checked` for a boolean) of a form control, then fires `input`. */
fireEvent.input = (target: Control, value: string | boolean) => (setValue(target, value), fireEvent(target, 'input'));
/** Sets the value (or `checked` for a boolean) of a form control, then fires `change`. */
fireEvent.change = (target: Control, value: string | boolean) => (setValue(target, value), fireEvent(target, 'change'));
