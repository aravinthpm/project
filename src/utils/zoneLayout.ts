/**
 * Pure ordering helpers for customizable zone layouts (Control Tower).
 * Saved order may be stale: it can miss new zones or name removed ones.
 */

/** Saved order first (ignoring unknown ids), then any zone the save predates. */
export function resolveZoneOrder(saved: string[], ids: string[]): string[] {
  const known = saved.filter((z) => ids.includes(z));
  const deduped = Array.from(new Set(known));
  return [...deduped, ...ids.filter((z) => !deduped.includes(z))];
}

/** Swap a zone with its neighbour. Returns the input unchanged at either edge. */
export function swapInOrder(ordered: string[], id: string, dir: -1 | 1): string[] {
  const idx = ordered.indexOf(id);
  const swap = idx + dir;
  if (idx === -1 || swap < 0 || swap >= ordered.length) return ordered;
  const next = [...ordered];
  [next[idx], next[swap]] = [next[swap], next[idx]];
  return next;
}
