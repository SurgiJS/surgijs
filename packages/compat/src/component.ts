import { enqueueClassUpdate } from './reconciler.ts';

export class Component<P = any, S = any> {
  static contextType?: unknown;
  props: P;
  context: unknown;
  state: S = undefined as S;
  refs: Record<string, unknown> = {};
  constructor(props: P, context?: unknown) {
    this.props = props;
    this.context = context;
  }
  setState(partial: Partial<S> | ((s: S, p: P) => Partial<S> | null) | null, callback?: () => void): void {
    enqueueClassUpdate(this, partial, callback);
  }
  forceUpdate(callback?: () => void): void {
    enqueueClassUpdate(this, null, callback, true);
  }
}
(Component.prototype as any).isReactComponent = {};

export class PureComponent<P = any, S = any> extends Component<P, S> {}
(PureComponent.prototype as any).isPureReactComponent = true;
