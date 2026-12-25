/* Choosing a task: a list to search by name, performer, day or time. Everything that needs a task uses it. */
import { studio } from '../session.js';
import { DAY, label, taskFinder } from '../model.js';
import { clockAt, dayName } from '../calendar.js';
import { html, patch, $ } from '../html.js';
import { icon } from '../ui.js';
import { performerMark } from '../parts.js';
import { popover } from '../layers.js';

/* The tasks of a run of several days, a day at a time. A shorter run is one group without a name. */
export function byDay(model, tasks) {
  if (!model.multi) return [{ key: 'all', name: '', tasks }];
  const groups = new Map();
  for (const task of tasks) {
    const day = task.scheduled ? Math.floor(task.start / DAY) : null;
    if (!groups.has(day))
      groups.set(day, {
        key: `day-${day}`,
        name: day == null ? 'Not scheduled' : dayName(model.frame, day, 'long'),
        tasks: []
      });
    groups.get(day).tasks.push(task);
  }
  return [...groups.values()];
}
const time = (model, task) => (task.scheduled ? clockAt(model.frame, task.start) : 'No time');

/* anchor: the button that opened it. tasks: what can be chosen. now: the ID of the task the list opens at.
   none: the words for choosing no task, where that is an answer. run gets the ID. */
export function pickTask(anchor, { tasks, now, none, title = 'Choose a task', run }) {
  const model = studio.model;
  let shown = [];
  let at = 0;
  const layer = popover(
    anchor,
    html`<div class="menu finder" role="dialog" aria-label="${title}">
      <label class="search"
        >${icon('search')}<input
          class="input"
          type="search"
          role="combobox"
          data-live="find"
          aria-expanded="true"
          aria-controls="finder"
          aria-autocomplete="list"
          aria-label="Find a task"
          placeholder="${model.multi ? 'Name, performer, or day 3' : 'Name, performer or time'}"
          autocomplete="off"
          spellcheck="false"
      /></label>
      <ul id="finder" role="listbox" aria-label="Tasks"></ul>
    </div>`,
    {
      find: (value) => {
        find(value);
        at = 0;
        draw();
      },
      'pick-task': (id) => run(id)
    }
  );
  const find = (query) => {
    const fits = taskFinder(model, query);
    shown = [...(none && !query.trim() ? [null] : []), ...tasks.filter(fits)];
  };
  const option = (task) => {
    const index = shown.indexOf(task);
    return html`<li
      role="option"
      id="finder-${index}"
      data-act="pick-task"
      data-arg="${task?.id ?? ''}"
      aria-selected="${String(index === at)}"
    >
      ${
        task
          ? html`${performerMark(task.performer)}<span class="cut">${task.name}</span
              ><small class="cut">${task.performerName}</small><span class="end">${time(model, task)}</span>`
          : html`<i></i><span>${none}</span>`
      }
    </li>`;
  };
  const draw = (block = 'nearest') => {
    patch(
      $('ul', layer.node),
      shown.length
        ? html`${shown[0] === null ? option(null) : ''}${byDay(model, shown.filter(Boolean)).map(
            (day) =>
              html`${day.name ? html`<li class="grp" role="presentation">${day.name}</li>` : ''}${day.tasks.map(option)}`
          )}`
        : html`<li class="grp">No task matches.</li>`
    );
    $('input', layer.node).setAttribute('aria-activedescendant', shown.length ? `finder-${at}` : '');
    $(`#finder-${at}`, layer.node)?.scrollIntoView({ block });
  };
  layer.node.addEventListener('keydown', (event) => {
    if (/^(Escape|Tab)$/.test(event.key)) return;
    event.stopPropagation();
    if (/^Arrow(Up|Down)$/.test(event.key) && shown.length) {
      event.preventDefault();
      at = (at + (event.key === 'ArrowDown' ? 1 : -1) + shown.length) % shown.length;
      draw();
    } else if (event.key === 'Enter') {
      event.preventDefault();
      const task = shown[at];
      if (!shown.length) return;
      layer.close();
      run(task?.id ?? '');
    }
  });
  find('');
  at = Math.max(
    0,
    shown.findIndex((task) => task?.id === now)
  );
  draw('center');
  $('input', layer.node).focus();
}

/* ---------- In a dialog ---------- */
const inside = (model, name, task, none) =>
  html`<button
      type="button"
      class="input chosen-task"
      data-act="choose-task"
      data-arg="${name}"
      aria-haspopup="dialog"
    >
      ${
        task
          ? html`${performerMark(task.performer)}<span class="cut">${task.name}</span
              ><small>${task.scheduled ? label(model, task.start) : 'No time'}</small>`
          : html`<span class="cut">${none}</span>`
      }${icon('down')}</button
    ><input type="hidden" name="${name}" value="${task?.id ?? ''}" />`;
/* A field that holds one task. Its dialog needs chooseTask among its handlers. */
export const taskField = (model, name, task, none) =>
  html`<div class="task-field" data-task-field="${name}">${inside(model, name, task, none)}</div>`;
export const chooseTask =
  ({ tasks, none }) =>
  (name, button) => {
    const model = studio.model;
    const box = button.parentElement;
    pickTask(button, {
      tasks: tasks(),
      none,
      now: $('[type=hidden]', box).value,
      run: (id) => patch(box, inside(model, name, model.taskById.get(id), none))
    });
  };
