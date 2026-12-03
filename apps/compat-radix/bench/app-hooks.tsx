// The same source for React 19 and for @surgijs/compiler's React dialect: Radix Switch and Toggle rows
// with their own state. `render(<Rows />)` takes an element in both.
import * as Label from '@radix-ui/react-label';
import * as Separator from '@radix-ui/react-separator';
import * as Switch from '@radix-ui/react-switch';
import * as Toggle from '@radix-ui/react-toggle';
import { flushSync } from 'react-dom';
import { createRoot, type Root } from 'react-dom/client';

function Row({ index }: { index: number }) {
  const id = `row-${index}`;
  return (
    <div className="row">
      <Label.Root htmlFor={id}>Row {index}</Label.Root>
      <Switch.Root id={id} defaultChecked aria-label="enabled">
        <Switch.Thumb />
      </Switch.Root>
      <Toggle.Root defaultPressed aria-label="bold">
        <b>B</b>
      </Toggle.Root>
      <Separator.Root decorative orientation="vertical" />
    </div>
  );
}

function Rows({ rows }: { rows: number }) {
  return (
    <main>
      {Array.from({ length: rows }, (_, i) => (
        <Row key={i} index={i} />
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
  const times: Record<string, number[]> = { mount: [], clickOne: [], clickAll: [], unmount: [] };
  const host = document.getElementById('app')!;
  for (let run = -2; run < runs; run++) {
    const root: Root = createRoot(host);
    const record = (name: string, ms: number): void => {
      if (run >= 0) times[name]!.push(ms);
    };

    let t = performance.now();
    flushSync(() => root.render(<Rows rows={rows} />));
    record('mount', performance.now() - t);
    await settle();

    const switches = host.querySelectorAll<HTMLButtonElement>('button[role="switch"]');
    t = performance.now();
    switches[rows >> 1]!.click();
    await Promise.resolve();
    await Promise.resolve();
    record('clickOne', performance.now() - t);
    await settle();

    t = performance.now();
    for (const s of switches) s.click();
    await Promise.resolve();
    await Promise.resolve();
    record('clickAll', performance.now() - t);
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
