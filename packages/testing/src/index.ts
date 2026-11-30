import { flush } from '@surgijs/core';

export { cleanup, render, type RenderOptions, type RenderResult, type Renderable } from './render';
export { createEvent, fireEvent } from './events';
export { installDomStubs, type FakeInternals, type StubOptions } from './stubs';
export { flush };

/** Flushes, waits one microtask and flushes again: for effects that queue more work as they run. */
export async function settle(): Promise<void> {
  flush();
  await Promise.resolve();
  flush();
}
