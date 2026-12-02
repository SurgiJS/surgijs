import type { RouterSnapshot } from './router';

/** The id of the `<script type="application/json">` the server writes and `readSnapshot` reads. */
export const SNAPSHOT_ID = '__SURGI_DATA__';

/** Reads what `serializeSnapshot` wrote into the page; `undefined` when the page has none. */
export function readSnapshot(id: string = SNAPSHOT_ID): RouterSnapshot | undefined {
  if (typeof document === 'undefined') return undefined;
  const text = document.getElementById(id)?.textContent;
  if (!text) return undefined;
  try {
    return JSON.parse(text) as RouterSnapshot;
  } catch {
    return undefined;
  }
}

/**
 * `<script type="application/json">` markup for a snapshot, safe inside HTML: `<` is escaped, so
 * no value can close the element or open a comment.
 */
export function serializeSnapshot(snapshot: RouterSnapshot, id: string = SNAPSHOT_ID): string {
  const json = JSON.stringify(snapshot).replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');
  return `<script type="application/json" id="${id.replace(/[^\w-]/g, '')}">${json}</script>`;
}
