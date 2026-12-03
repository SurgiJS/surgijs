// `@radix-ui/react-slot` on element descriptors. A component that receives `asChild` gets its child as
// `el(type, props)` with the props still getters, so the merged element binds each prop to the signals
// behind it and a state change reaches the child without rendering it again.
import { el, forwardRef, isElement, type PropsBag } from '@surgijs/core/internal';

type Ref = ((node: unknown) => void) | { current: unknown } | null | undefined;

const isHandler = (k: string): boolean => /^on[A-Z]/.test(k);

function composeRefs(...refs: Ref[]): Ref {
  const set = refs.filter(Boolean);
  if (set.length < 2) return set[0];
  return (node) => {
    for (const ref of set) {
      if (typeof ref === 'function') ref(node);
      else if (ref) ref.current = node;
    }
  };
}

/** The getters of `child` over those of `slot`, merged the way Radix merges the values. */
function mergeBags(slot: PropsBag, child: PropsBag): PropsBag {
  const out: PropsBag = { ...slot, ...child };
  for (const k in child) {
    const s = slot[k];
    const c = child[k];
    if (!s || k === 'ref') continue;
    if (isHandler(k)) {
      out[k] = () => {
        const sh = s();
        const ch = c();
        if (!sh || !ch) return sh ?? ch;
        return (...args: unknown[]) => {
          const result = ch(...args);
          sh(...args);
          return result;
        };
      };
    } else if (k === 'style') out[k] = () => ({ ...s(), ...c() });
    else if (k === 'className' || k === 'class') out[k] = () => [s(), c()].filter(Boolean).join(' ');
  }
  return out;
}

function singleElement(value: unknown): unknown {
  return Array.isArray(value) ? value.find(isElement) : value;
}

export function createSlot(_ownerName: string) {
  return forwardRef<PropsBag, Ref>((props, forwardedRef) => {
    const { children, ref: _ref, ...slot } = props;
    return () => {
      const child = singleElement(children?.());
      if (!isElement(child)) return null;
      const merged = mergeBags(slot, child.props);
      const ref = composeRefs(forwardedRef, child.props.ref as Ref);
      if (ref) merged.ref = ref;
      else delete merged.ref;
      return el(child.type, merged);
    };
  });
}

export const Slot = createSlot('Slot');
export const Root = Slot;

export const Slottable = ({ children }: PropsBag) => children?.();
export const createSlottable = (_ownerName: string) => Slottable;
