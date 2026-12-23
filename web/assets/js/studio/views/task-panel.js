/* The inspector for a task. */
import { performersOf, performerOptions } from './performers.js';
import { STATUS_WORDS, status, DAY, label } from '../model.js';
import { studio, openProblems, edit } from '../session.js';
import * as edits from '../edit.js';
import { clockAt, readDuration } from '../calendar.js';
import { html } from '../html.js';
import { head, byName, nowhere, idField, refuse } from './panel-parts.js';
import { humanise, minutes, parseClock } from '../format.js';
import { icon, field, input, group, select, pick, btn, area } from '../ui.js';
import { performerMark, code } from '../parts.js';
import { toast, dialog, menu } from '../layers.js';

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
    (problem) => problem.context?.task_id === task.id || problem.violation?.tasks?.includes?.(task.id)
  );
  const sub = task.scheduled
    ? `${label(model, task.start)} to ${model.multi && Math.floor(task.end / DAY) !== day ? label(model, task.end) : clockAt(model.frame, task.end)}, ${state.toLowerCase()}`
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
  const token = (id) =>
    html`<span class="token"
      ><span class="cut">${model.taskById.get(id)?.name || humanise(id)}</span
      ><button
        type="button"
        data-act="unlink"
        data-arg="${id}"
        aria-label="Stop waiting for ${model.taskById.get(id)?.name || humanise(id)}"
      >
        ${icon('x')}
      </button></span
    >`;
  return html`${head(html`${task.emoji ? `${task.emoji} ` : ''}${task.name}`, sub)}
    <div class="side-body">
      ${problems.map(
        (problem) =>
          html`<div class="sec">
            <button type="button" class="entry bad" data-act="problem" data-arg="${problem.key}">
              ${icon('problem')}<b>${problem.message}</b>
            </button>
          </div>`
      )}
      <div class="sec form">
        <div class="with-start">
          ${field(
            'Icon',
            input('emoji', raw.emoji || '', { max: 8, label: 'Icon, one emoji' })
          )}${field('Name', input('name', task.name, { max: 200 }))}
        </div>
        ${group(
          'Performer',
          html`<div class="with-start tagged">
            ${performerMark(task.performer)}${
              task.chosen
                ? html`<span class="soft">Chosen at run time. Edit the rule in the source.</span>`
                : html`${select(
                    'give-performer',
                    [
                      ['', 'Nobody yet'],
                      ...(known ? [] : [[task.performerId, `${task.performerId} (missing)`]]),
                      ...performerOptions(people)
                    ],
                    task.performerId,
                    { label: 'Performer', arg: task.id }
                  )}${btn('new-performer', '', {
                    icon: 'plus',
                    cls: 'icon',
                    label: 'New performer',
                    arg: task.id
                  })}`
            }
          </div>`
        )}
        <div class="two">
          ${field(
            'Duration',
            input(
              'duration',
              task.scheduled ? minutes(task.end - task.start) : String(raw.duration ?? ''),
              {}
            )
          )}${field(
            'Ends',
            input('ends', task.scheduled ? clockAt(model.frame, task.end) : '', { disabled: !task.scheduled })
          )}
        </div>
        ${group(
          'Starts',
          html`<div class="form snug">
            ${pick(
              'Starts',
              [
                ['at', 'At a time'],
                ['after', 'After other tasks']
              ],
              waits ? 'after' : 'at',
              'starts',
              'wide'
            )}
            ${
              waits
                ? html`<div class="tokens">
                      ${task.all.map((id) => token(id))}${task.any.map((id) => token(id))}${
                        free.length
                          ? btn('link', '', {
                              icon: 'plus',
                              cls: 'icon',
                              label: 'Wait for another task',
                              menu: true
                            })
                          : ''
                      }
                    </div>
                    ${
                      task.all.length + task.any.length > 1
                        ? select(
                            'join',
                            [
                              ['all', 'When all of them finish'],
                              ['any', 'When any one finishes']
                            ],
                            task.any.length && !task.all.length ? 'any' : 'all',
                            { label: 'How many must finish' }
                          )
                        : ''
                    }${
                      raw.start != null
                        ? html`<div class="with-end">
                            ${input('start', task.scheduled ? clockAt(model.frame, task.start) : '', {
                              label: 'Not before'
                            })}${btn('start-asap', 'As soon as it can', { cls: 'line' })}
                          </div>`
                        : ''
                    }`
                : html`<div class="${model.multi || model.frame.dated ? 'two' : ''}">
                    ${
                      model.frame.dated
                        ? input(
                            'date',
                            task.scheduled
                              ? new Date(model.frame.date(day * DAY + 720)).toISOString().slice(0, 10)
                              : '',
                            { type: 'date', label: 'Date' }
                          )
                        : model.multi
                          ? input('day', day + 1, { label: 'Day', unit: 'day' })
                          : ''
                    }${input('start', task.scheduled ? clockAt(model.frame, task.start) : '', {
                      label: 'Start time',
                      placeholder: '09:30'
                    })}
                  </div>`
            }
          </div>`
        )}
        ${field('Location', select('location', [nowhere, ...model.locations.map(byName)], task.location || ''))}
        ${group(
          'Reserves',
          html`<div class="tokens">
            ${task.reservations.map(
              (reservation, index) =>
                html`<span class="token"
                  ><span class="cut"
                    >${model.nameOf(reservation.resource)}${
                      reservation.mode === 'capacity' ? `, ${reservation.amount ?? '?'}` : ''
                    }</span
                  ><button
                    type="button"
                    data-act="unreserve"
                    data-arg="${index}"
                    aria-label="Stop reserving ${model.nameOf(reservation.resource)}"
                  >
                    ${icon('x')}
                  </button></span
                >`
            )}${btn('reserve', task.reservations.length ? '' : 'Reserve something', {
              icon: 'plus',
              cls: task.reservations.length ? 'icon' : 'line',
              label: task.reservations.length ? 'Reserve something else' : null
            })}
          </div>`,
          {
            hint: task.reservations.length ? '' : 'Equipment or a place that no other task can use meanwhile.'
          }
        )}
        ${field('Description', area('description', raw.description || '', { rows: 3 }))}
      </div>
      <div class="sec">
        <h3>Changes${btn('edit-changes', task.source ? 'Edit' : 'Write', { cls: 'link', arg: task.id })}</h3>
        ${
          task.source
            ? code(trim(task.source.text))
            : html`<p class="soft">
                This task changes nothing yet. Write what is different when it starts or finishes.
              </p>`
        }
      </div>
      <div class="sec form">${idField(task.id)}</div>
    </div>`;
}
/* The body of the handler, without its wrapper, at a readable indent. */
const trim = (text) => {
  const lines = text.split('\n');
  const body = lines.length > 2 ? lines.slice(1, -1) : lines;
  const least = Math.min(...body.filter((l) => l.trim()).map((l) => l.match(/^\s*/)[0].length));
  return body.map((l) => l.slice(least).replace(/ {4}/g, '  ')).join('\n');
};
const onTask = (f) =>
  edit(
    (sim) =>
      f(edits.item(sim, 'task', studio.selection.id), studio.model.taskById.get(studio.selection.id), sim),
    {
      flash: true
    }
  );
function reserve() {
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
    submit: (form) => {
      onTask((task) => {
        (Array.isArray(task.reservations) ? task.reservations : (task.reservations = [])).push({
          resource: form.get('resource'),
          mode: form.get('mode'),
          ...(form.get('mode') === 'capacity' ? { amount: +form.get('amount') || 1 } : {})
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
    menu(
      el,
      model.tasks
        .filter(
          (other) =>
            !blocked.has(other.id) &&
            !task.all.includes(other.id) &&
            !task.any.includes(other.id) &&
            !other.made
        )
        .map((other) => ({
          text: other.name,
          icon: 'task',
          key: other.scheduled ? label(model, other.start) : '',
          run: () =>
            onTask((raw) => {
              const waits = edits.dependencies(raw);
              if (waits.any.length && !waits.all.length) waits.any.push(other.id);
              else waits.all.push(other.id);
              edits.setDependencies(raw, waits);
            })
        }))
    );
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
  duration: (value) => {
    const n = readDuration(value);
    if (!(n > 0)) return refuse('Enter a length of time, such as 30 or 1h 15m.');
    onTask((raw) => edits.setDuration(raw, n));
  },
  ends: (value) => {
    const clock = parseClock(value);
    const task = studio.model.taskById.get(studio.selection.id);
    if (clock == null) return refuse('Enter a time, such as 14:30.');
    let end = Math.floor(task.start / DAY) * DAY + clock;
    while (end <= task.start) end += DAY;
    onTask((raw) => edits.setDuration(raw, end - task.start));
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
    const length = Math.round(+value);
    const task = studio.model.taskById.get(studio.selection.id);
    if (!(length >= 1)) return refuse('Days count from 1.');
    onTask((raw) =>
      edits.setStart(raw, studio.model.frame, (length - 1) * DAY + ((((task.start ?? 0) % DAY) + DAY) % DAY))
    );
  },
  date: (value) => {
    const task = studio.model.taskById.get(studio.selection.id);
    const days = Math.round(
      (Date.parse(`${value}T12:00:00Z`) -
        Date.parse(`${studio.model.frame.date(720).toISOString().slice(0, 10)}T12:00:00Z`)) /
        86400000
    );
    if (!Number.isFinite(days)) return refuse('Choose a date.');
    onTask((raw) =>
      edits.setStart(raw, studio.model.frame, days * DAY + ((((task.start ?? 0) % DAY) + DAY) % DAY))
    );
  },
  join: (how) =>
    onTask((raw) => {
      const task = edits.dependencies(raw);
      const ids = [...task.all, ...task.any];
      edits.setDependencies(raw, how === 'any' ? { any: ids } : { all: ids });
    })
};
