/* A field for a length of time. Its unit is a list, so the same length can be read and typed in seconds,
   minutes or hours. */
import { studio } from '../state.js';
import { attr, html } from '../html.js';
import { input } from '../ui.js';
import { readDuration } from '../calendar.js';

const SIZE = { seconds: 1 / 60, minutes: 1, hours: 60 };
const SHORT = { seconds: 'sec', minutes: 'min', hours: 'hr' };
/* The largest unit that gives a whole number: 3 hr, 90 min, 45 sec. */
const unitFor = (minutes) =>
  !Number.isFinite(minutes)
    ? 'minutes'
    : minutes && Number.isInteger(minutes / 60)
      ? 'hours'
      : Number.isInteger(minutes)
        ? 'minutes'
        : 'seconds';
const shown = (minutes, unit) =>
  Number.isFinite(minutes) ? String(Number((minutes / SIZE[unit]).toFixed(2))) : '';

/* In the panel, the unit someone chose stays for as long as the same thing is selected. */
const picked = new Map();
let owner = '';
function units() {
  const now = [
    studio.project?.id,
    studio.selection?.kind,
    studio.selection?.ids || studio.selection?.id
  ].join();
  if (now !== owner) picked.clear();
  owner = now;
  return picked;
}
/* set or name: as for any input. minutes: the length now, or nothing. text: what to show for a length that
   cannot be read. */
export function lengthField({ set = null, name, minutes, text = '', label = 'Duration', placeholder }) {
  const unit = (set && units().get(set)) || unitFor(minutes);
  return input(set, shown(minutes, unit) || text, {
    name,
    label,
    placeholder,
    exact: Number.isFinite(minutes) ? minutes : null,
    unit: html`<select
      data-set="length-unit"
      data-arg="${set || name}"
      data-unit="${unit}"
      aria-label="Unit of ${label}"
      title="Read and type it in seconds, minutes or hours"
    >
      ${Object.entries(SHORT).map(
        ([id, text]) => html`<option value="${id}" ${attr('selected', id === unit)}>${text}</option>`
      )}
    </select>`
  });
}
const listOf = (box) => box.closest('.unit').querySelector('select');
/* What a field says: { minutes, unit }. A number alone is in the unit beside it. Words such as 1h 15m say
   their own. A length that nobody changed is exact, even where its number is rounded. */
export function lengthIn(box) {
  const unit = listOf(box).dataset.unit;
  const text = box.value.trim();
  if (box.dataset.exact && box.value === box.defaultValue && !box.matches('[aria-invalid]'))
    return { minutes: Number(box.dataset.exact), unit };
  if (/^\d*\.?\d+$/.test(text)) return { minutes: Math.round(text * SIZE[unit] * 60) / 60, unit };
  const minutes = readDuration(text);
  const own = /^[\d.]+\s*([hms])[a-z]*$/i.exec(text)?.[1].toLowerCase();
  return { minutes, unit: { h: 'hours', m: 'minutes', s: 'seconds' }[own] || unitFor(minutes) };
}
/* The same, for a field in the panel, which goes on in the unit that was typed. */
export function typedLength(box) {
  const length = lengthIn(box);
  if (length.minutes > 0) units().set(box.dataset.set, length.unit);
  return length;
}
export const sets = {
  /* The length stays what it is. Only its number changes, and nothing in the project. */
  'length-unit': (unit, list) => {
    const box = list.closest('.unit').querySelector('input');
    const { minutes } = lengthIn(box);
    list.dataset.unit = unit;
    if (box.dataset.set) units().set(box.dataset.set, unit);
    if (!Number.isFinite(minutes)) return;
    box.dataset.exact = minutes;
    box.value = box.defaultValue = shown(minutes, unit);
  }
};
