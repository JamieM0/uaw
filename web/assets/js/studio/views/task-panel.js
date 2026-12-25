/* The inspector for a task. */
import { performersOf, performerOptions } from './performers.js';
import { STATUS_WORDS, between, status, DAY, label } from '../model.js';
import { editable, studio, openProblems, edit } from '../session.js';
import * as edits from '../edit.js';
import { clockAt, dayName, readDay, writeDay } from '../calendar.js';
import { html } from '../html.js';
import { head, byName, nowhere, idField, nameField, props, refuse, section } from './panel-parts.js';
import { humanise, parseClock } from '../format.js';
import { icon, field, input, group, select, pick, btn, area } from '../ui.js';
import { changesSection } from './task-changes.js';
import { lengthField, typedLength } from './length-field.js';
import { pickTask } from './task-picker.js';
import { describe } from './emoji-picker.js';
import { toast, dialog } from '../layers.js';

/* ---------- A task ---------- */
export function taskPanel(model, task) {
  if (!task) return null;
  const raw = task.raw;
  const people = performersOf(model);
  const state = STATUS_WORDS[status(task, studio.time)] || '';
  const known = !task.performerId || people.some((p) => p.id === task.performerId);
  const waits = [...task.all, ...task.any].length > 0;
  const blocked = edits.dependents(model.sim, task.id);
  const free = model.tasks.filter(
    (other) =>
      !blocked.has(other.id) && !task.all.includes(other.id) && !task.any.includes(other.id) && !other.made
  );
  const day = Math.floor((task.start ?? 0) / DAY);
  const problems = openProblems().filter(
    (problem) => !(problem.after && problem.violation) && problem.tasks?.includes(task.id)
  );
  const sub = task.scheduled
    ? `${between(model, task.start, task.end)}, ${state.toLowerCase()}`
    : 'Not scheduled';
  if (task.made)
    return html`${head(task.name, sub, false)}
      <div class="side-body">
        <div class="sec">
          <p class="soft">
            This task was created while the project ran, so it has no fields to edit here. Change what creates
            it in the source files.
          </p>
        </div>
      </div>`;
  /* In a run of several days many tasks have the same name, so each says its day. */
  const named = (id) => {
    const other = model.taskById.get(id);
    const name = other?.name || humanise(id);
    return html`<span class="cut" title="${name}${other?.scheduled ? `, ${label(model, other.start)}` : ''}"
        >${name}</span
      >${model.multi && other?.scheduled ? html`<small>${dayName(model.frame, Math.floor(other.start / DAY))}</small>` : ''}`;
  };
  const token = (id) =>
    html`<span class="token"
      >${named(id)}<button
        type="button"
        data-act="unlink"
        data-arg="${id}"
        aria-label="Stop waiting for ${model.taskById.get(id)?.name || humanise(id)}"
      >
        ${icon('x')}
      </button></span
    >`;
  const missing = known ? [] : [[task.performerId, `${task.performerId} (missing)`]];
  const starts = task.scheduled ? clockAt(model.frame, task.start) : '';
  const then = model.tasks.filter((other) => other.all.includes(task.id) || other.any.includes(task.id));
  const about = props(
    nameField(raw.emoji, task.name, describe('task', task.id)),
    idField(task.id),
    task.chosen
      ? group('Performer', html`<p class="as-value">Chosen at run time, in the source</p>`)
      : group(
          'Performer',
          html`<div class="with-end">
            ${select(
              'give-performer',
              [['', 'Nobody yet'], ...missing, ...performerOptions(people)],
              task.performerId,
              { label: 'Performer', arg: task.id }
            )}${btn('new-performer', '', {
              icon: 'plus',
              cls: 'icon',
              label: 'New performer',
              arg: task.id
            })}
          </div>`
        ),
    field('Location', select('location', [nowhere, ...model.locations.map(byName)], task.location || '')),
    group('Reserves', reserved(model, task), {
      tip: 'Equipment or a place that no other task can use meanwhile.'
    }),
    field('Description', area('description', raw.description || '', { rows: 2 }))
  );
  const timing = props(
    group(
      'Starts',
      pick(
        'Starts',
        [
          ['at', 'At a time'],
          ['after', 'After others']
        ],
        waits ? 'after' : 'at',
        'starts',
        'wide'
      )
    ),
    waits
      ? group(
          'Waits for',
          html`<div class="tokens">
            ${[...task.all, ...task.any].map((id) => token(id))}${
              free.length
                ? btn('link', '', { icon: 'plus', cls: 'icon', label: 'Wait for another task', menu: true })
                : ''
            }
          </div>`
        )
      : '',
    task.all.length + task.any.length > 1
      ? field(
          'Ready when',
          select(
            'join',
            [
              ['all', 'All of them finish'],
              ['any', 'Any one finishes']
            ],
            task.any.length && !task.all.length ? 'any' : 'all'
          )
        )
      : '',
    !waits && model.frame.dated
      ? field('Date', input('day', task.scheduled ? writeDay(model.frame, day) : '', { type: 'date' }))
      : !waits && model.multi
        ? field('Day', input('day', writeDay(model.frame, day)))
        : '',
    !waits
      ? field('Start time', input('start', starts, { placeholder: '09:30' }))
      : raw.start != null
        ? group(
            'Start time',
            html`<div class="with-end">
              ${input('start', starts, { label: 'Start time' })}${btn('start-asap', 'As soon as it can', {
                cls: 'line',
                title: 'Take away its own start time, so it starts when what it waits for has finished'
              })}
            </div>`
          )
        : '',
    group(
      'Duration',
      lengthField({
        set: 'duration',
        minutes: task.scheduled ? task.end - task.start : task.duration || null,
        text: String(raw.duration ?? '')
      })
    ),
    field(
      'Ends',
      input('ends', task.scheduled ? clockAt(model.frame, task.end) : '', { disabled: !task.scheduled })
    ),
    then.length
      ? group(
          'Then',
          html`<div class="tokens">
            ${then.map(
              (other) =>
                html`<button type="button" class="token" data-act="select-task" data-arg="${other.id}">
                  ${named(other.id)}
                </button>`
            )}
          </div>`,
          { tip: 'The tasks that wait for this one.' }
        )
      : ''
  );
  return html`${head(html`${task.emoji ? `${task.emoji} ` : ''}${task.name}`, sub)}
    <div class="side-body">
      ${problems.map(
        (problem) =>
          html`<div class="sec">
            <button type="button" class="entry bad" data-act="problem" data-arg="${problem.key}">
              ${icon('problem')}<b>${problem.message}</b>
            </button>
          </div>`
      )}${section('task-about', 'Properties', about)}${section('task-timing', 'Timing', timing)}${changesSection(model, task)}
    </div>`;
}
const reserved = (model, task) =>
  html`<div class="tokens">
    ${task.reservations.map((reservation, index) => {
      const name = model.nameOf(reservation.resource);
      return html`<span class="token"
        ><span class="cut"
          >${name}${reservation.mode === 'capacity' ? `, ${reservation.amount ?? '?'}` : ''}</span
        ><button type="button" data-act="unreserve" data-arg="${index}" aria-label="Stop reserving ${name}">
          ${icon('x')}
        </button></span
      >`;
    })}${btn('reserve', task.reservations.length ? '' : 'Reserve something', {
      icon: 'plus',
      cls: task.reservations.length ? 'icon' : 'quiet',
      label: task.reservations.length ? 'Reserve something else' : null
    })}
  </div>`;
const onTask = (f) =>
  edit(
    (sim) =>
      f(edits.item(sim, 'task', studio.selection.id), studio.model.taskById.get(studio.selection.id), sim),
    {
      flash: true
    }
  );
function reserve() {
  if (!editable()) return;
  const model = studio.model;
  const list = model.objects.filter((object) =>
    /equipment|resource|service/.test(edits.baseType(model.sim, object.type))
  );
  const all = [
    ...list,
    ...model.objects.filter((object) => !list.includes(object) && object.type !== 'actor')
  ];
  if (!all.length) return toast('Add equipment or a resource first.');
  dialog({
    title: 'Reserve something',
    body: html`${field('What', select(null, all.map(byName), all[0].id, { name: 'resource' }))}${group(
      'How much',
      html`<div class="choice">
        <label
          ><input type="radio" name="mode" value="exclusive" checked /><span>All of it</span
          ><small>No other task can use it until this one finishes.</small></label
        ><label><input type="radio" name="mode" value="capacity" /><span>Part of its capacity</span></label>
      </div>`
    )}${field('Amount, for part of its capacity', input(null, '1', { name: 'amount', number: true }))}`,
    foot: html`${btn('dismiss', 'Cancel', { cls: 'line' })}${btn(null, 'Reserve', { cls: 'main', type: 'submit' })}`,
    submit: (form, handle) => {
      const part = form.get('mode') === 'capacity';
      if (part && !(Number(form.get('amount')) > 0))
        return handle.wrong('amount', 'Enter an amount above 0.');
      onTask((task) => {
        (Array.isArray(task.reservations) ? task.reservations : (task.reservations = [])).push({
          resource: form.get('resource'),
          mode: form.get('mode'),
          ...(part ? { amount: +form.get('amount') } : {})
        });
      });
      return true;
    }
  });
}
export const acts = {
  link: (_, el) => {
    const model = studio.model;
    const task = model.taskById.get(studio.selection.id);
    const blocked = edits.dependents(model.sim, task.id);
    const free = model.tasks.filter(
      (other) =>
        !blocked.has(other.id) && !task.all.includes(other.id) && !task.any.includes(other.id) && !other.made
    );
    pickTask(el, {
      title: 'Wait for another task',
      tasks: free,
      /* The list opens at the last task that ends before this one starts. */
      now: free.findLast((other) => other.scheduled && other.end <= (task.start ?? Infinity))?.id,
      run: (id) =>
        onTask((raw) => {
          const waits = edits.dependencies(raw);
          if (waits.any.length && !waits.all.length) waits.any.push(id);
          else waits.all.push(id);
          edits.setDependencies(raw, waits);
        })
    });
  },
  unlink: (id) =>
    onTask((raw, task) => {
      const waits = edits.dependencies(raw);
      edits.setDependencies(raw, {
        all: waits.all.filter((x) => x !== id),
        any: waits.any.filter((x) => x !== id)
      });
      if (!raw.depends_on && raw.start == null) edits.setStart(raw, studio.model.frame, task.start ?? 480);
    }),
  starts: (how) => {
    const model = studio.model;
    const task = model.taskById.get(studio.selection.id);
    const waits = task.all.length + task.any.length > 0;
    if (how === (waits ? 'after' : 'at')) return;
    if (how === 'at')
      return onTask((raw) => {
        edits.setDependencies(raw, {});
        edits.setStart(raw, model.frame, task.start ?? 480);
      });
    const blocked = edits.dependents(model.sim, task.id);
    const prev =
      model.timed
        .filter((other) => !blocked.has(other.id) && !other.made && other.end <= (task.start ?? Infinity))
        .sort((a, b) => b.end - a.end)[0] || model.tasks.find((task) => !blocked.has(task.id));
    if (!prev) return refuse('There is no other task to wait for.');
    onTask((raw) => {
      edits.setDependencies(raw, { all: [prev.id] });
      if (prev.end >= task.start) delete raw.start;
    });
  },
  'start-asap': () =>
    onTask((raw) => {
      delete raw.start;
    }),
  reserve,
  unreserve: (i) =>
    onTask((raw) => {
      raw.reservations.splice(+i, 1);
      if (!raw.reservations.length) delete raw.reservations;
    })
};
export const sets = {
  duration: (_, box) => {
    const { minutes, unit } = typedLength(box);
    if (!(minutes > 0)) return refuse('Enter a length of time, such as 30 or 1h 15m.');
    onTask((raw, task, sim) => edits.setDuration(raw, minutes, sim, unit));
  },
  ends: (value) => {
    const clock = parseClock(value);
    const task = studio.model.taskById.get(studio.selection.id);
    if (clock == null) return refuse('Enter a time, such as 14:30.');
    let end = Math.floor(task.start / DAY) * DAY + clock;
    while (end <= task.start) end += DAY;
    onTask((raw, _, sim) => edits.setDuration(raw, end - task.start, sim));
  },
  start: (value) => {
    const clock = parseClock(value);
    const task = studio.model.taskById.get(studio.selection.id);
    if (clock == null) return refuse('Enter a time, such as 09:30.');
    onTask((raw) =>
      edits.setStart(raw, studio.model.frame, Math.floor((task.start ?? 0) / DAY) * DAY + clock)
    );
  },
  day: (value) => {
    const { frame, taskById } = studio.model;
    const task = taskById.get(studio.selection.id);
    const day = readDay(frame, value);
    if (day == null) return refuse(frame.dated ? 'Choose a date in the run.' : 'Days count from 1.');
    onTask((raw) => edits.setStart(raw, frame, day * DAY + ((((task.start ?? 0) % DAY) + DAY) % DAY)));
  },
  join: (how) =>
    onTask((raw) => {
      const task = edits.dependencies(raw);
      const ids = [...task.all, ...task.any];
      edits.setDependencies(raw, how === 'any' ? { any: ids } : { all: ids });
    })
};
