import { defineComponent, type ReactiveProps } from '@surgijs/core';

/** A light DOM component: no shadow root, so its children render inside the host. */
export const MyBadge = defineComponent(
  'my-badge',
  (props: ReactiveProps<{}>) => <span style="padding: 0.1rem 0.5rem; border-radius: 1rem; background: #ddf4ff">{props.children}</span>,
  {},
  { shadow: false },
);
