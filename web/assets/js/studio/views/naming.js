/* IDs that follow a name while it is typed, in the panels and in the dialogs that make something new. */
import { studio } from '../state.js';
import { edit, render } from '../session.js';
import { html, $ } from '../html.js';
import { field, input } from '../ui.js';
import { humanise, ID_PATTERN, slug, unique } from '../format.js';
import * as edits from '../edit.js';

export const ID_RULE = 'An ID uses small letters, numbers and underscores, and starts with a letter.';
/* The word in the ID of a thing whose name has no letter or number that an ID can hold. */
const PLAIN = { 'digital-location': 'store', 'digital-object': 'item' };

/* The IDs of one kind that are in use, kept for as long as the project is as it is now. */
const kept = new WeakMap();
export function idsOf(kind) {
  const sim = studio.model?.sim;
  if (!sim) return [];
  if (!kept.has(sim)) kept.set(sim, {});
  return (kept.get(sim)[kind] ||= edits.itemsOf(structuredClone(sim), kind).map((x) => x?.id));
}
/* The ID that a name gives. own: the ID it has now, which it may keep. */
export const idFor = (kind, name, own) =>
  name.trim()
    ? unique(
        slug(name) || `new_${PLAIN[kind] || kind}`,
        idsOf(kind).filter((id) => id !== own)
      )
    : '';

/* ---------- When the ID of something that exists follows its name ----------
   Only an ID that came from the name, and that nothing refers to. One that a person typed stays, and so
   does one that a task, a rule or anything else already uses. */
const cameFrom = (id, name) => {
  const words = slug(name);
  return words
    ? id === words || (id.startsWith(`${words}_`) && /^\d+$/.test(id.slice(words.length + 1)))
    : /^new_[a-z]+(_\d+)?$/.test(id);
};
/* Fields whose text is never an ID of something else. */
const WORDS = new Set(['id', 'type', 'name', 'state', 'description', 'role', 'unit', 'emoji']);
function referredTo(id) {
  const has = (value, key) =>
    typeof value === 'string'
      ? value === id && !WORDS.has(key)
      : Array.isArray(value)
        ? value.some((x) => has(x, key))
        : value && typeof value === 'object'
          ? Object.entries(value).some(([key, x]) => has(x, key))
          : false;
  const { start, ...sources } = studio.project.files;
  return (
    has(studio.model.sim) ||
    Object.values(sources).some((text) => ["'", '"', '`'].some((quote) => text.includes(quote + id + quote)))
  );
}
const KINDS = /^(task|object|location|display|digital-location|digital-object)$/;
const nameOf = (kind, id) =>
  kind === 'task'
    ? studio.model.taskById.get(id)?.name
    : edits.item(structuredClone(studio.model.sim), kind, id)?.name || humanise(id);

/* What is being typed: the thing, whether its ID follows, and the ID so far. */
let typing = null;
const about = () => {
  const { kind, id } = studio.selection || {};
  if (!KINDS.test(kind)) return null;
  if (typing?.kind !== kind || typing.id !== id || typing.model !== studio.model)
    typing = { kind, id, model: studio.model, follows: cameFrom(id, nameOf(kind, id)) && !referredTo(id) };
  return typing;
};
/* The ID that a panel shows: the one so far, while a name is being typed. */
export const idNow = (id) =>
  typing?.id === id && typing.model === studio.model && typing.next != null ? typing.next : id;
/* Every letter of the name. The file changes when the name is finished, so a rename is one step of undo. */
function follow(name) {
  const now = about();
  if (!now?.follows) return;
  now.next = idFor(now.kind, name, now.id);
  const box = $('#side [data-set=id]');
  if (box) box.value = now.next;
}
/* A finished name takes its ID with it. False when the ID stays, and the caller changes only the name. */
export function renameWithId(name) {
  const now = about();
  typing = null;
  const next = now?.follows && idFor(now.kind, name, now.id);
  if (!next || next === now.id) return false;
  const { kind, id } = now;
  studio.selection = { kind, id: next };
  if (studio.displayId === id) studio.displayId = next;
  edit(
    (sim) => {
      edits.rename(sim, {}, kind, id, next);
      const thing = edits.item(sim, kind, next);
      if (kind === 'task' && humanise(next) === name) delete thing.name;
      else thing.name = name;
    },
    { flash: true, was: { kind, id } }
  );
  return true;
}
document.addEventListener('focusout', (event) => {
  if (!event.target.matches?.('#side [data-live=naming]') || !typing) return;
  /* The name went back to what it was, or could not be used. */
  const moved = typing.next != null;
  typing = null;
  if (moved) render();
});
export const sets = { naming: follow };

/* ---------- In a dialog ---------- */
/* A name, and beside it the ID it gives. A person can type another ID. name: the field for the name. */
export const withId = (name) =>
  html`<div class="two named-as">
    ${name}${field('ID', input(null, '', { name: 'own-id', mono: true, max: 250 }), {
      tip: 'Used in the source files. It follows the name until you type one yourself.'
    })}
  </div>`;
export function watchId({ elements }, kind) {
  const [name, id] = [elements.name, elements['own-id']];
  let own = false;
  id.addEventListener('input', () => (own = id.value !== ''));
  name.addEventListener('input', () => {
    if (!own) id.value = idFor(kind, name.value);
  });
}
/* The ID in the form, or what is wrong with it. */
export function idFrom(data, kind) {
  const id = String(data.get('own-id') || '').trim() || idFor(kind, String(data.get('name')));
  if (!ID_PATTERN.test(id)) return { error: ID_RULE };
  if (idsOf(kind).includes(id)) return { error: `Another ${edits.NOUN[kind]} already has the ID ${id}.` };
  return { id };
}
/* A line under a name that says which ID it gives, where the ID cannot be anything else. */
export const idLine = (name) => html`<span class="as-id" data-id-of="${name}">ID <code></code></span>`;
export function watchLine(form, name, of) {
  form.addEventListener('input', (event) => {
    const line = event.target.name === name && $(`[data-id-of="${name}"] code`, form);
    if (line) line.textContent = event.target.value.trim() ? of(event.target.value) : '';
  });
}
