/* Text that a field cannot use. It stays in the field, with the reason under it, until it is put right or
   Escape is pressed. */
import { studio } from './state.js';

const wrong = new Map();
/* The project itself, and not its ID: a sample gets a new ID when it becomes someone's own copy. */
let owner = {};
let current = null;
const keyOf = (set, arg) => `${set} ${arg ?? ''}`;
const keyFor = (el) => keyOf(el.dataset.set, el.dataset.arg);
const isOwner = () =>
  owner.project === studio.project &&
  owner.kind === studio.selection?.kind &&
  owner.id === studio.selection?.id;

/* What is wrong with this field, as { text, value }. What was typed for one thing never shows on another. */
export function errorIn(set, arg) {
  if (!isOwner()) wrong.clear();
  return wrong.get(keyOf(set, arg));
}
/* Runs the setter of a field. Returns true when an earlier error in it was put right. */
export function setting(el, run) {
  const had = wrong.delete(keyFor(el));
  current = el;
  try {
    run();
  } finally {
    current = null;
  }
  return had && !wrong.has(keyFor(el));
}
/* Called by a setter that cannot use its value. False when no field that can hold text is being set. */
export function reject(text) {
  if (!current || /^(select|checkbox|radio|range|color|textarea)/.test(current.type)) return false;
  owner = { project: studio.project, kind: studio.selection?.kind, id: studio.selection?.id };
  wrong.set(keyFor(current), { text, value: current.value });
  return true;
}
/* Enter in a field whose value could not be used, and has not changed since: the reason may be gone. */
export function tryAgain(el) {
  if (!el.matches?.('[data-set][aria-invalid]') || wrong.get(keyFor(el))?.value !== el.value) return false;
  el.dispatchEvent(new Event('change', { bubbles: true }));
  return true;
}
/* Escape: the field gets back what the project says. */
export function putBack(el, render) {
  if (wrong.delete(keyFor(el))) render();
  el.value = el.defaultValue;
}
