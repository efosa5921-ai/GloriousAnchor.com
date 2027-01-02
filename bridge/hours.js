/**
 * Hours within a watch. The leader keeps all of it; everybody else may take some of its hours, one at least.
 *
 * A person's hours are kept as whole hours from the start of the watch, [from, to], in people[uid].part[watch]. Nothing
 * is kept for somebody who takes the whole watch, so everything recorded before this existed still means what it meant.
 */
import { Problem } from './store.js';

/** What was asked for: [from, to], or undefined for the whole watch. */
export function partFrom(v, length) {
  if (v == null) return undefined;
  const [from, to] = Array.isArray(v) && v.length === 2 ? v : [];
  if (!Number.isInteger(from) || !Number.isInteger(to) || from < 0 || to > length || to <= from) throw new Problem(409, 'not-possible', 'Please choose your hours again.');
  return to - from === length ? undefined : [from, to];
}
/** The hours somebody keeps of a watch, always as [from, to]. */
export const hoursOf = (p, id, length) => p?.part?.[id] || [0, length];
export const overlap = (a, b) => a[0] < b[1] && b[0] < a[1];
export const sameHours = (a, b) => JSON.stringify(a || null) === JSON.stringify(b || null);
export function setPart(p, id, part) { if (part) (p.part = p.part || {})[id] = part; else if (p.part) delete p.part[id]; }
/** Hours of watches that somebody no longer has are forgotten. */
export function tidyParts(p) { if (!p.part) return; for (const id of Object.keys(p.part)) if (!p.slots.includes(id)) delete p.part[id]; if (!Object.keys(p.part).length) delete p.part; }
/** The same hours of the day in a watch of another length, `shift` hours after the start of the new one; the nearest ones when it does not reach so far. */
export function fitPart(part, shift, length) { const from = Math.min(length - 1, Math.max(0, part[0] + shift)); const to = Math.max(from + 1, Math.min(length, part[1] + shift)); return to - from < length ? [from, to] : undefined; }
