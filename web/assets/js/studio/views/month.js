/* A month of the run, one cell for each day. */
import { DAY } from '../model.js';
import { studio, openProblems } from '../session.js';
import { dayRange } from '../time-axis.js';
import { html } from '../html.js';
import { clockAt, dayName } from '../calendar.js';
import { plural, minutes } from '../format.js';
import { icon } from '../ui.js';
import { performerClass } from '../parts.js';

/* The most tasks a cell could ever have room to name. */
const MOST = 24;

/* A long run as a calendar. Each day is drawn over the same hours, so days can be compared at a glance. */
export function month(model) {
  const first = Math.floor(model.start / DAY);
  const last = Math.max(first, Math.ceil(model.end / DAY) - 1);
  const today = Math.floor(studio.time / DAY);
  const order = new Map(model.performers.map((performer, index) => [performer.id, index]));
  const pad = model.frame.dated ? (model.frame.date(first * DAY + 720).getUTCDay() + 6) % 7 : 0;
  const cells = Array.from({ length: last - first + 1 }, (_, i) => {
    const day = first + i;
    const hours = dayRange(model, day);
    const tasks = model.timed.filter((task) => Math.floor(task.start / DAY) === day);
    const bad = openProblems().filter(
      (problem) => problem.time != null && Math.floor(problem.time / DAY) === day
    ).length;
    const on = day === today;
    return html`<button
      type="button"
      class="cell ${on ? 'on' : ''}"
      data-act="open-day"
      data-arg="${day}"
      aria-label="${dayName(model.frame, day, 'long')}, ${plural(tasks.length, 'task')}${bad ? `, ${plural(bad, 'problem')}` : ''}"
    >
      <b
        ><span>${dayName(model.frame, day)}</span
        >${bad ? html`<span class="flagcount">${icon('problem')}${bad}</span>` : ''}</b
      ><span class="marks" data-day="${day}" data-axis="${hours[0]},${hours[1]}"
        >${tasks.map((task) => {
          const left = ((task.start - hours[0]) / (hours[1] - hours[0])) * 100;
          const barHeight = 100 / Math.max(3, model.performers.length);
          return html`<i
            class="${performerClass(task.performer)}"
            data-bar="${task.id}"
            style="left:${left.toFixed(2)}%;width:max(3px, ${(
              ((task.end - task.start) / (hours[1] - hours[0])) *
              100
            ).toFixed(
              2
            )}%);top:calc(${barHeight.toFixed(2)}% * ${order.get(task.performerId) ?? 0});height:calc(${barHeight.toFixed(2)}% - 1px);--done:${
              studio.time >= task.end
                ? 100
                : studio.time <= task.start
                  ? 0
                  : ((studio.time - task.start) / (task.end - task.start)) * 100
            }"
          ></i>`;
        })}${on ? html`<i class="day-line" data-dayline></i>` : ''}</span
      ><span class="agenda" aria-hidden="true"
        >${tasks
          .slice(0, MOST)
          .map(
            (task) => html`<span class="cut"><i>${clockAt(model.frame, task.start)}</i> ${task.name}</span>`
          )}</span
      ><small
        >${
          tasks.length
            ? `${plural(tasks.length, 'task')}, ${minutes(tasks.reduce((n, t) => n + t.end - t.start, 0))}`
            : 'No work'
        }</small
      >
    </button>`;
  });
  return html`<div class="work">
    <div class="month">${Array.from({ length: pad }, () => html`<div class="cell"></div>`)}${cells}</div>
  </div>`;
}
