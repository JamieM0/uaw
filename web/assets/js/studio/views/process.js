/* Process: every task in the order it happens. */
import { btn, icon, select, empty } from '../ui.js';
import { studio } from '../session.js';
import { label, status, STATUS_WORDS } from '../model.js';
import { inRun, picked, ring, performerMark, spanHead } from '../parts.js';
import { domain } from '../time-axis.js';
import { humanise, listed, lower, minutes, plural } from '../format.js';
import { clockAt } from '../calendar.js';
import { html } from '../html.js';
import { workStarts } from './starting-points.js';

export const findBox = (view, what) =>
  html`<label class="search"
    >${icon('search')}<input
      class="input"
      type="search"
      data-live="find"
      data-arg="${view}"
      value="${studio.search[view]}"
      placeholder="Find ${what}"
      aria-label="Find ${what}"
  /></label>`;
export const tools = (model) =>
  html`${findBox('process', 'a task')}${
    model.performers.length > 1
      ? select(
          'filter',
          [['', 'Everyone'], ...model.performers.map((performer) => [performer.id, performer.name])],
          studio.typeFilter.process,
          { arg: 'process', label: 'Show tasks for' }
        )
      : ''
  }${btn('add-task', 'Add task', { icon: 'plus', cls: 'line' })}`;
const held = (model, task) =>
  task.reservations
    .map(
      ({ resource, mode, amount }) =>
        `${model.nameOf(resource)}${mode === 'capacity' ? ` (${amount ?? '?'})` : ''}`
    )
    .join(', ');
const words = (cls, text) => html`<td class="${cls} soft" title="${text}">${text}</td>`;
const starts = (model, task) => {
  const names = (ids) => ids.map((id) => lower(model.taskById.get(id)?.name || humanise(id)));
  if (task.all.length || task.any.length)
    return `After ${[task.all.length && listed(names(task.all)), task.any.length && `any of ${listed(names(task.any))}`].filter(Boolean).join(', and ')}`;
  return task.fixed ? 'At a set time' : 'When it can';
};
export function process(model) {
  if (!model.tasks.length)
    return html`<div class="work">
      ${empty(
        'What happens first?',
        'A task is one piece of work: who does it, when it starts and how long it takes. Tasks can wait for each other, so the schedule works itself out. Start with your own, or with a pattern and rename its tasks.',
        html`${btn('add-task', 'Add your first task', { icon: 'plus', cls: 'main' })}${btn(
          'view-model',
          'Add people and things',
          { cls: 'line', arg: 'objects' }
        )}`,
        workStarts()
      )}
    </div>`;
  const query = studio.search.process.trim().toLowerCase();
  const list = model.tasks.filter(
    (task) =>
      (!query ||
        `${task.name} ${task.id} ${task.performerName} ${task.raw.description || ''}`
          .toLowerCase()
          .includes(query)) &&
      (!studio.typeFilter.process || task.performerId === studio.typeFilter.process)
  );
  if (!list.length)
    return html`<div class="work">
      ${empty(
        'No tasks match',
        query ? `Nothing here is called “${studio.search.process.trim()}”.` : 'This performer has no tasks.',
        btn('clear-find', 'Show all tasks', { cls: 'line', arg: 'process' })
      )}
    </div>`;
  /* A column that would say nothing for any task is left out. */
  const placed = model.tasks.some((task) => task.location);
  const holding = model.tasks.some((task) => task.reservations.length);
  return html`<div class="work">
    <table class="table tasks" data-axis="${domain(model).join()}">
      <caption class="sr">
        Tasks in the order they start, with their status at ${label(model, studio.time)}
      </caption>
      <colgroup>
        <col class="c-lead" />
        <col class="c-perf" />
        <col class="c-when" />
        <col class="c-short d3" />
        <col class="c-run" />
        ${placed ? html`<col class="c-mid d3" />` : ''}${holding ? html`<col class="c-mid d2" />` : ''}
        <col class="c-mid d1" />
        <col class="c-changes d3" />
      </colgroup>
      <thead>
        <tr>
          <th scope="col">Task</th>
          <th scope="col">Performer</th>
          <th scope="col">When</th>
          <th scope="col" class="d3">Duration</th>
          <th scope="col">${spanHead(model, 'In the run')}</th>
          ${placed ? html`<th scope="col" class="d3">Location</th>` : ''}${
            holding ? html`<th scope="col" class="d2">Reserves</th>` : ''
          }
          <th scope="col" class="d1">Starts</th>
          <th scope="col" class="d3">Changes</th>
        </tr>
      </thead>
      <tbody>
        ${list.map(
          (task) =>
            html`<tr data-key="${task.id}" aria-selected="${String(picked('task', task.id))}">
              <td>
                <button type="button" class="rowlink" data-act="select-task" data-arg="${task.id}">
                  ${ring(task, studio.time)}<span class="cut" title="${task.name}"
                    >${task.emoji ? `${task.emoji} ` : ''}${task.name}</span
                  >
                </button>
              </td>
              <td title="${task.performerName}">
                <span class="pair"
                  >${performerMark(task.performer)}<span class="cut">${task.performerName}</span></span
                >
              </td>
              <td>
                ${
                  !task.scheduled
                    ? html`<span class="faint">${STATUS_WORDS[status(task, studio.time)]}</span>`
                    : model.multi
                      ? label(model, task.start)
                      : `${clockAt(model.frame, task.start)} to ${clockAt(model.frame, task.end)}`
                }
              </td>
              <td class="d3">${task.scheduled ? minutes(task.end - task.start) : ''}</td>
              <td class="tight">${inRun(model, task)}</td>
              ${placed ? words('d3', task.location ? model.place(task.location) : '') : ''}${
                holding ? words('d2', held(model, task)) : ''
              }${words('d1', starts(model, task))}
              <td class="d3">
                ${
                  task.source
                    ? html`<button type="button" class="link" data-act="show-changes" data-arg="${task.id}">
                        ${task.effects ? plural(task.effects, 'change') : 'Code'}
                      </button>`
                    : ''
                }
              </td>
            </tr>`
        )}
      </tbody>
    </table>
    <button type="button" class="addrow" data-act="add-task">${icon('plus')}Add task</button>
  </div>`;
}
