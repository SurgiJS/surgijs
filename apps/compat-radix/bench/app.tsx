// One bundle per runtime: `react` resolves to React 19 or to @surgijs/compat (see run.mjs).
import * as Checkbox from '@radix-ui/react-checkbox';
import * as Label from '@radix-ui/react-label';
import * as Separator from '@radix-ui/react-separator';
import * as Switch from '@radix-ui/react-switch';
import * as Tabs from '@radix-ui/react-tabs';
import * as Toggle from '@radix-ui/react-toggle';
import * as React from 'react';
import { flushSync } from 'react-dom';
import { createRoot, type Root } from 'react-dom/client';

interface RowProps {
  index: number;
  checked: boolean;
  onToggle(index: number): void;
}

const Row = React.memo(function Row({ index, checked, onToggle }: RowProps) {
  const id = `row-${index}`;
  return (
    <div className="row">
      <Label.Root htmlFor={id}>Row {index}</Label.Root>
      <Checkbox.Root id={id} checked={checked} onCheckedChange={() => onToggle(index)}>
        <Checkbox.Indicator>
          <svg width="15" height="15" viewBox="0 0 15 15" fill="none">
            <path d="M11.4669 3.72684L5.7 9.5L3.5 7.3" stroke="currentColor" strokeWidth="1.5" />
            <path d="M1 1H14V14H1Z" stroke="currentColor" strokeOpacity="0.2" />
          </svg>
        </Checkbox.Indicator>
      </Checkbox.Root>
      <Switch.Root checked={checked} aria-label="enabled">
        <Switch.Thumb />
      </Switch.Root>
      <Toggle.Root pressed={checked} aria-label="bold">
        <b>B</b>
      </Toggle.Root>
      <Separator.Root decorative orientation="vertical" />
      <Tabs.Root value={checked ? 'b' : 'a'}>
        <Tabs.List aria-label="views">
          <Tabs.Trigger value="a">First</Tabs.Trigger>
          <Tabs.Trigger value="b">Second</Tabs.Trigger>
        </Tabs.List>
        <Tabs.Content value="a">
          <p className="panel">
            <span className="hint">Panel</span> <strong>A</strong>
          </p>
        </Tabs.Content>
        <Tabs.Content value="b">
          <p className="panel">
            <span className="hint">Panel</span> <strong>B</strong>
          </p>
        </Tabs.Content>
      </Tabs.Root>
    </div>
  );
});

interface Api {
  toggleAll(): void;
  toggleOne(index: number): void;
}

function App({ rows, api }: { rows: number; api: { current: Api | null } }) {
  const [checked, setChecked] = React.useState(() => new Array<boolean>(rows).fill(false));
  const onToggle = React.useCallback((index: number) => {
    setChecked((prev) => prev.map((value, i) => (i === index ? !value : value)));
  }, []);
  api.current = {
    toggleAll: () => setChecked((prev) => prev.map((value) => !value)),
    toggleOne: onToggle,
  };
  return (
    <main>
      {checked.map((value, i) => (
        <Row key={i} index={i} checked={value} onToggle={onToggle} />
      ))}
    </main>
  );
}

const median = (xs: number[]): number => {
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
};

const settle = async (): Promise<void> => {
  await new Promise((r) => setTimeout(r, 0));
  void document.body.offsetHeight;
};

async function bench(rows: number, runs: number): Promise<Record<string, number>> {
  const times: Record<string, number[]> = { mount: [], updateAll: [], updateOne: [], click: [], unmount: [] };
  const host = document.getElementById('app')!;
  for (let run = -2; run < runs; run++) {
    const api: { current: Api | null } = { current: null };
    const root: Root = createRoot(host);
    const record = (name: string, ms: number): void => {
      if (run >= 0) times[name]!.push(ms);
    };

    let t = performance.now();
    flushSync(() => root.render(<App rows={rows} api={api} />));
    record('mount', performance.now() - t);
    await settle();

    t = performance.now();
    flushSync(() => api.current!.toggleAll());
    record('updateAll', performance.now() - t);
    await settle();

    t = performance.now();
    flushSync(() => api.current!.toggleOne(rows >> 1));
    record('updateOne', performance.now() - t);
    await settle();

    const box = host.querySelectorAll<HTMLButtonElement>('button[role="checkbox"]')[rows >> 2]!;
    t = performance.now();
    box.click();
    await Promise.resolve();
    await Promise.resolve();
    record('click', performance.now() - t);
    await settle();

    t = performance.now();
    flushSync(() => root.unmount());
    record('unmount', performance.now() - t);
    await settle();
  }
  const out: Record<string, number> = {};
  for (const [name, xs] of Object.entries(times)) out[name] = median(xs);
  return out;
}

Object.assign(window, { bench, ready: true });
