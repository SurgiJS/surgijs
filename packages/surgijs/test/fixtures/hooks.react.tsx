// @ts-nocheck: `react` resolves to `@surgijs/core/react` when the dialect compiles this file.
import * as React from 'react';

export const log: string[] = [];
export const runs = { body: 0, hook: 0 };

interface CounterOptions {
  value?: number;
  defaultValue?: number;
  onChange?: (value: number) => void;
}

function useCounter({ value, defaultValue = 0, onChange }: CounterOptions) {
  runs.hook++;
  const [inner, setInner] = React.useState(defaultValue);
  const controlled = value !== undefined;
  const current = controlled ? value : inner;
  const set = React.useCallback(
    (next: number | ((prev: number) => number)) => {
      const n = typeof next === 'function' ? next(current) : next;
      if (!controlled) setInner(n);
      onChange?.(n);
    },
    [controlled, current, onChange],
  );
  return [current, set] as const;
}

export interface CounterProps extends CounterOptions {
  label?: string;
}

export function Counter(props: CounterProps) {
  runs.body++;
  const { value, defaultValue, onChange, label = 'count' } = props;
  const [count, setCount] = useCounter({ value, defaultValue, onChange });
  const doubled = React.useMemo(() => count * 2, [count]);
  const ref = React.useRef<HTMLButtonElement>(null);
  React.useEffect(() => {
    log.push(`effect ${count}`);
    return () => {
      log.push(`cleanup ${count}`);
    };
  }, [count]);
  return (
    <div>
      <button ref={ref} data-doubled={doubled} onClick={() => setCount((c) => c + 1)}>
        {label}: {count}
      </button>
      <span>{doubled}</span>
    </div>
  );
}
