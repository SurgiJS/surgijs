import { defineComponent } from '@surgijs/core';
import { insert, template } from '@surgijs/core/internal';

const root = template('<div></div>');

/** What the compiler emits for a view built with `generate: 'dom'`, as a package ships it. */
export const DomOnly = defineComponent<{ label?: string }>(
  'x-dom-only',
  (props) => {
    const el = root();
    insert(el, () => props.label());
    return el as unknown as never;
  },
  { label: String },
);
