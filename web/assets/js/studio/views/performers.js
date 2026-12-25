/* Choosing who does a task, and naming someone new without leaving the task. */
import { chosen, editable, studio, edit, render } from '../session.js';
import { html, $, patch } from '../html.js';
import { field, input, select } from '../ui.js';
import { ask, menu, toast } from '../layers.js';
import { humanise, plural } from '../format.js';
import { addObject, isPerformer, item, setAt } from '../edit.js';
import { idLine, watchLine } from './naming.js';

/* The option that means "someone who is not in the list yet". It can never be an ID. */
export const NEW = '+new';
/* What a list shows while several tasks or objects differ. */
export const MIXED = '+mixed';
export const performersOf = (model) => model.objects.filter((object) => isPerformer(model.sim, object.type));
const nameOf = (person) => person.name || humanise(person.id);
export const performerOptions = (people) => people.map((person) => [person.id, nameOf(person)]);

/* Someone with this name, or a new actor. Works on the copy that an edit is changing, so the
   performer and the task that needs them are undone together. */
function hire(sim, name) {
  const wanted = name.trim().toLowerCase();
  const known = performersOf(studio.model).find((person) => nameOf(person).toLowerCase() === wanted);
  return known?.id || addObject(sim, { name: name.trim(), type: 'actor' }, studio.project.settings);
}

/* The ID of the person that a name means: someone who is there already, or the one who would be added. */
const idOfPerson = (name) => hire(structuredClone(studio.model.sim), name);

/* ---------- In the New task dialog ---------- */
const nameField = (label, hint) =>
  field(
    label,
    html`${input(null, '', { name: 'person', placeholder: 'For example, Baker', max: 120 })}${idLine('person')}`,
    { hint }
  );
export const performerFields = (people, chosen) =>
  people.length
    ? html`${field(
        'Performer',
        select(null, [...performerOptions(people), [NEW, 'New performer…'], ['', 'Nobody yet']], chosen, {
          name: 'performer'
        })
      )}`
    : nameField('Performer', 'Who or what does it. They are added to Objects as an actor.');
/* Asks for a name as soon as someone new is chosen. The cursor goes there only after a choice with the
   pointer, because someone who moves through the list with the keyboard may only be passing. */
export function watchPerformer(form) {
  let pointed = false;
  watchLine(form, 'person', idOfPerson);
  form.addEventListener('pointerdown', () => (pointed = true));
  form.addEventListener('keydown', () => (pointed = false));
  $('[name=performer]', form)?.addEventListener('change', (event) => {
    const isNew = event.target.value === NEW;
    patch(
      $('[data-person]', form),
      isNew ? nameField('Name of the new performer', 'They are added to Objects as an actor.') : ''
    );
    if (isNew && pointed) $('[name=person]', form).focus();
  });
}
/* What the form says about the performer: { id }, { name } for someone new, or { error }. Nobody is an
   answer only when it was chosen, because a task that nobody does is a Problem. */
export function performerFrom(data) {
  const chosen = data.get('performer');
  const name = String(data.get('person') || '').trim();
  if (chosen && chosen !== NEW) return { id: chosen };
  if (chosen === NEW && !name) return { error: 'Name the new performer, or choose someone else.' };
  if (chosen === '') return { id: '' };
  return name ? { name } : { error: 'Say who or what does it.' };
}
export const performerId = (sim, who) => (who.name ? hire(sim, who.name) : who.id);

/* ---------- For a task that exists ---------- */
/* A list changes the task at once, so naming someone new is a button beside it and never one of its options. */
export const givePerformer = (taskId, id) => edit((sim) => give(sim, taskId, id), { flash: true });
/* Stands for every selected task, where a task's ID is expected. */
export const ALL = '+all';
const give = (sim, taskId, id) => {
  for (const one of taskId === ALL ? chosen('task') : [taskId])
    setAt(item(sim, 'task', one) || {}, 'actor_id', id);
};
/* Someone else for a task, those with nothing else to do at that time first. */
export function giveMenu(anchor, taskId) {
  const model = studio.model;
  const task = model.taskById.get(taskId);
  const busy = (id) =>
    model.timed.some(
      (other) =>
        other.id !== taskId && other.performerId === id && other.start < task.end && other.end > task.start
    );
  const others = performersOf(model)
    .filter((person) => person.id !== task.performerId)
    .map((person) => ({ person, busy: busy(person.id) }))
    .sort((a, b) => a.busy - b.busy);
  menu(
    anchor,
    [
      ...others.map(({ person, busy: taken }) => ({
        text: nameOf(person),
        icon: person.type,
        key: taken ? 'Busy then' : 'Free then',
        run: () => givePerformer(taskId, person.id)
      })),
      others.length ? '-' : null,
      { text: 'New performer…', icon: 'plus', run: () => newPerformer(taskId) }
    ],
    { label: `Give ${task.name} to` }
  );
}
async function newPerformer(taskId) {
  if (!editable()) return render();
  const task = studio.model?.taskById.get(taskId);
  const work = taskId === ALL ? plural(chosen('task').length, 'task') : `“${task?.name || humanise(taskId)}”`;
  const name = await ask({
    title: 'New performer',
    label: 'Name',
    placeholder: 'For example, Baker',
    hint: `They are added to Objects as an actor, and given ${work}.`,
    yes: 'Add performer',
    idOf: idOfPerson
  });
  if (!name) return render();
  edit((sim) => give(sim, taskId, hire(sim, name)), { flash: true });
  toast(`${name} now does ${work}.`);
}
export const acts = { 'new-performer': newPerformer };
export const sets = {
  'give-performer': (value, el) => {
    if (value !== MIXED) givePerformer(el.dataset.arg, value);
  }
};
