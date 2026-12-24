/* Several tasks or objects at once: how they are chosen, and the panel that changes them together. */
import { studio, chosen, edit, editable, select as choose } from '../session.js';
import * as edits from '../edit.js';
import { duplicateSeveral, shiftTasks } from '../bulk-edits.js';
import { copyChanges } from '../changes-source.js';
import { followFor } from '../clashes.js';
import { readingOf } from '../run.js';
import { between, label } from '../model.js';
import { clockAt, readDuration } from '../calendar.js';
import { html, $$ } from '../html.js';
import { btn, field, group, input, select } from '../ui.js';
import { glyph, performerMark } from '../parts.js';
import { humanise, minutes, plural } from '../format.js';
import { toast } from '../layers.js';
import { byName, head, nowhere, props, refuse, section } from './panel-parts.js';
import { ALL, MIXED, performerOptions, performersOf } from './performers.js';
import { panels } from './panels.js';

/* ---------- Choosing ---------- */
/* A task that was made during the run has no place in the source, so it is never one of several. */
const canJoin = (kind, id) => kind !== 'task' || !studio.model.taskById.get(id)?.made;
const several = (kind, ids, first = ids[0]) =>
  ids.length ? choose(kind, first, ids.length > 1 ? { ids } : {}) : choose(null);
/* A click with Shift takes every row from the first one selected to this one. With Cmd or Ctrl, and on the
   timeline with Shift too, it adds one or takes it away. Returns false for a plain click. */
export function pickMore(kind, id, el, event) {
  if (!(event?.shiftKey || event?.metaKey || event?.ctrlKey) || !el?.matches?.('.rowlink, [data-drag]'))
    return false;
  const have = chosen(kind);
  if (!have.length || !canJoin(kind, id)) return false;
  if (event.shiftKey && el.matches('.rowlink')) {
    const rows = $$('.rowlink', el.closest('.table')).map((row) => row.dataset.arg);
    const from = rows.indexOf(studio.selection.id);
    const to = rows.indexOf(id);
    if (from < 0) return false;
    const between = rows.slice(Math.min(from, to), Math.max(from, to) + 1);
    several(
      kind,
      between.filter((x) => canJoin(kind, x)),
      studio.selection.id
    );
  } else if (have.includes(id))
    several(
      kind,
      have.filter((x) => x !== id)
    );
  else several(kind, [...have, id], id);
  return true;
}
const HERE = '#main .rowlink[data-act^="select-"], #main .tl [data-drag]';
function pickAll() {
  const shown = $$(HERE);
  const kind = shown[0]?.dataset.act.slice(7);
  if (kind)
    several(
      kind,
      shown.map((el) => el.dataset.arg).filter((id) => canJoin(kind, id))
    );
}

/* ---------- The panel ---------- */
/* A list that shows the value they share. While they differ, it says so. */
function shared(set, options, values, extra) {
  const same = new Set(values).size === 1;
  return select(set, same ? options : [[MIXED, 'Different'], ...options], same ? values[0] : MIXED, extra);
}
let amount = '15 min';
const row = (kind, id, mark, name, end) =>
  html`<button type="button" class="entry" data-act="select-${kind}" data-arg="${id}">
    ${mark}<span class="cut">${name}</span><span class="t">${end}</span>
  </button>`;
export function severalPanel(model, kind, ids) {
  const list = kind === 'task' ? tasksPart(model, ids) : objectsPart(model, ids);
  return html`${head(plural(ids.length, kind), list.sub)}
    <div class="side-body">${list.body}${section('several-list', 'Selected', html`${list.rows}`)}</div>`;
}
function tasksPart(model, ids) {
  const tasks = model.tasks.filter((task) => ids.includes(task.id));
  const timed = tasks.filter((task) => task.scheduled);
  const lengths = new Set(timed.map((task) => task.end - task.start));
  return {
    sub: timed.length
      ? between(
          model,
          Math.min(...timed.map((task) => task.start)),
          Math.max(...timed.map((task) => task.end))
        )
      : 'Not scheduled',
    body: html`${section(
      'task-about',
      'Properties',
      props(
        group(
          'Performer',
          html`<div class="with-end">
            ${shared(
              'give-performer',
              [['', 'Nobody yet'], ...performerOptions(performersOf(model))],
              tasks.map((task) => task.performerId || ''),
              { label: 'Performer', arg: ALL }
            )}${btn('new-performer', '', { icon: 'plus', cls: 'icon', label: 'New performer', arg: ALL })}
          </div>`
        ),
        field('Location', places(model, tasks))
      )
    )}${section(
      'task-timing',
      'Timing',
      props(
        group(
          'Move by',
          html`<div class="with-end">
            ${input('shift-by', amount, { label: 'Move by' })}<span class="btns"
              >${btn('shift', 'Earlier', { cls: 'line', arg: -1 })}${btn('shift', 'Later', {
                cls: 'line',
                arg: 1
              })}</span
            >
          </div>`
        ),
        field(
          'Duration',
          input('all-duration', lengths.size === 1 ? minutes([...lengths][0]) : '', {
            placeholder: 'Different'
          })
        )
      )
    )}`,
    rows: tasks.map((task) =>
      row(
        'task',
        task.id,
        performerMark(task.performer),
        task.name,
        task.scheduled
          ? model.multi
            ? label(model, task.start)
            : clockAt(model.frame, task.start)
          : 'Not scheduled'
      )
    )
  };
}
function objectsPart(model, ids) {
  const objects = model.objects.filter((object) => ids.includes(object.id));
  const performer = new Map(model.everyone.map((one) => [one.id, one]));
  return {
    sub: '',
    body: section('object-about', 'Properties', props(field('Location', places(model, objects)))),
    rows: objects.map((object) =>
      row(
        'object',
        object.id,
        performer.has(object.id) ? performerMark(performer.get(object.id)) : glyph(object),
        object.name || humanise(object.id),
        humanise(object.type)
      )
    )
  };
}
const places = (model, items) =>
  shared(
    'all-location',
    [nowhere, ...model.locations.map(byName)],
    items.map((one) => one.location || '')
  );

/* ---------- Changing them, one step of undo each ---------- */
const forEach = (kind, change) => {
  const ids = chosen(kind);
  return edit(
    (sim) =>
      ids
        .map((id) => edits.item(sim, kind, id))
        .filter(Boolean)
        .forEach(change),
    {
      flash: true
    }
  );
};
/* Moves the selected tasks by a number of minutes, and can give them all to someone at the same time. */
export function shiftChosen(by, { to, key } = {}) {
  const model = studio.model;
  const ids = chosen('task');
  const timed = ids.map((id) => model.taskById.get(id)).filter((task) => task.scheduled);
  const first = Math.min(...timed.map((task) => task.start));
  if (!timed.length) return refuse('None of these tasks has a time yet.');
  if (first + by < 0)
    return refuse(
      `The first of them starts at ${clockAt(model.frame, first)}, so there is no room before it.`
    );
  const held =
    edit(
      (sim) => {
        if (to !== undefined) for (const id of ids) edits.setAt(edits.item(sim, 'task', id), 'actor_id', to);
        return by ? shiftTasks(sim, model, ids, by) : [];
      },
      { flash: true, key }
    ) || [];
  const moved = timed.length - held.length;
  const given = ids.filter((id) => model.taskById.get(id).performerId !== to).length;
  const said = [
    by && moved && `Moved ${plural(moved, 'task')} ${minutes(Math.abs(by))} ${by < 0 ? 'earlier' : 'later'}.`,
    held.length &&
      `${plural(held.length, 'task')} could not move that far, because of what ${held.length > 1 ? 'they wait' : 'it waits'} for.`,
    to !== undefined && given && `Gave ${plural(given, 'task')} to ${model.nameOf(to)}.`
  ].filter(Boolean);
  if (said.length) toast(said.join(' '));
  return undefined;
}
/* Copies tasks together with what they change, as one edit. make: gives a Map of each ID to its copy. */
function copyTasks(make) {
  let copies;
  let changes;
  edit((sim) => (copies = make(sim)), {
    flash: true,
    sources: () => {
      const { files } = studio.project;
      changes = copyChanges(files.changes, readingOf(files.changes), copies);
      return { changes: changes.text };
    }
  });
  return copies && { copies, ...changes };
}
/* What came along, in one sentence. Code that could not be copied is never passed over in silence. */
const cameAlong = ({ count, missed }) =>
  missed.length
    ? ' What it changes is written in code that Studio could not copy.'
    : count
      ? ` ${count === 1 ? 'Its change' : `Its ${count} changes`} came along.`
      : '';
const openChanges = ({ missed }) =>
  missed.length ? { text: 'Open Changes', run: () => panels.editChanges(missed[0]) } : undefined;
export function duplicateTask(id) {
  const task = studio.model.taskById.get(id);
  const after = task.scheduled ? followFor(task) : task;
  const done = copyTasks((sim) => new Map([[id, edits.duplicate(sim, 'task', id, null, after.id)]]));
  if (!done) return;
  choose('task', done.copies.get(id));
  const later =
    after === task ? '' : ` It starts after “${after.name}”, when ${task.performer.name} is free.`;
  toast(`Copied “${task.name}”.${cameAlong(done)}${later}`, openChanges(done));
}
export function duplicateChosen(kind) {
  const model = studio.model;
  const make = (sim) => duplicateSeveral(sim, model, kind, chosen(kind));
  const done = kind === 'task' ? copyTasks(make) : { copies: edit(make, { flash: true }) };
  if (!done?.copies) return;
  several(kind, [...done.copies.values()]);
  const { count = 0, missed = [] } = done;
  toast(
    `Copied ${plural(done.copies.size, kind)}${count ? ` with ${plural(count, 'change')}` : ''}. The copies are selected.${
      missed.length
        ? ` What ${missed.map((id) => `“${model.taskById.get(id).name}”`).join(', ')} changes is written in code that Studio could not copy.`
        : ''
    }`,
    openChanges({ missed })
  );
}
export function removeChosen(kind) {
  const model = studio.model;
  const ids = chosen(kind);
  const { undo } = panels;
  if (!editable()) return;
  studio.selection = null;
  edit((sim) => ids.forEach((id) => edits.remove(sim, kind, id, model)), { flash: true });
  toast(`Deleted ${plural(ids.length, kind)}.`, { text: 'Undo', run: undo });
}
export const acts = {
  'select-all': pickAll,
  shift: (way) => shiftChosen(readDuration(amount) * Number(way))
};
export const sets = {
  'shift-by': (value) => {
    if (!(readDuration(value) > 0)) return refuse('Enter a length of time, such as 15 or 1h.');
    amount = minutes(readDuration(value));
    return choose('task', studio.selection.id, { ids: studio.selection.ids });
  },
  'all-duration': (value) => {
    const length = readDuration(value);
    if (!(length > 0)) return refuse('Enter a length of time, such as 30 or 1h 15m.');
    return forEach('task', (task) => edits.setDuration(task, length));
  },
  'all-location': (value) => {
    if (value !== MIXED) forEach(studio.selection.kind, (one) => edits.setAt(one, 'location', value));
  }
};
