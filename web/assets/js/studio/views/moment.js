/* The panel for a moment: who is doing what, what just changed, what comes next, and the run as a whole. */
import { btn, icon } from '../ui.js';
import { studio, openProblems, render } from '../session.js';
import { busyShare, idleTime, label, status } from '../model.js';
import { glyph, performerClass, performerMark } from '../parts.js';
import { clockAt, dayName } from '../calendar.js';
import { minutes, plural, prop } from '../format.js';
import { html } from '../html.js';
import { correct, suggestedStart } from '../corrections.js';
import { moved, running, section } from './panel-parts.js';
import { causeLinks, causesOf } from './causes.js';

/* Why the clock cannot run, and the way out. */
function blocked(problem) {
  const start = correct(problem) && suggestedStart(problem);
  return html`<div class="sec halt">
    <h3>Playback is blocked</h3>
    <p>${problem.message}. Fix this and the run can be played again.</p>
    <div class="acts">
      ${start ? btn('apply-fix', `Start it at ${start}`, { cls: 'main', arg: problem.key }) : ''}${btn(
        'problem',
        'Show the problem',
        { cls: 'line', arg: problem.key }
      )}
    </div>
  </div>`;
}
/* 2 h 45: short enough for a column. */
const brief = (length) => {
  const whole = Math.round(length);
  const hours = Math.floor(whole / 60);
  return hours ? `${hours} h ${String(whole % 60).padStart(2, '0')}` : `${whole} min`;
};
const when = (model, time) =>
  Math.floor(time / 1440) === Math.floor(studio.time / 1440)
    ? clockAt(model.frame, time)
    : dayName(model.frame, Math.floor(time / 1440));
/* What someone does at this moment, or when they next do something. */
function doing(model, performer) {
  const time = studio.time;
  const on = performer.tasks.filter((task) => status(task, time) === 'active');
  if (on.length)
    return {
      task: on[0],
      text: html`<b>${on[0].name}</b>${on.length > 1 ? ` and ${on.length - 1} more` : ''}`,
      until: `to ${when(model, on[0].end)}`
    };
  if (!performer.tasks.length) return { text: 'No tasks' };
  const next = performer.tasks.find((task) => task.start > time);
  if (next) return { text: html`Free, then ${next.name}`, until: when(model, next.start) };
  /* A run that stops early leaves work that nobody gets to. */
  const missed = performer.tasks.find((task) => !(status(task, Infinity) === 'done'));
  return { text: missed ? html`Not reached: ${missed.name}` : 'Finished' };
}
const person = (model, performer) => {
  const { task, text, until = '' } = doing(model, performer);
  return html`<li>
    <button
      type="button"
      class="person ${performerClass(performer)}"
      data-act="${task ? 'select-task' : 'select-object'}"
      data-arg="${task ? task.id : performer.id}"
    >
      ${performerMark(performer)}<span>${performer.name}</span
      ><span class="n">${busyShare(model, performer)}%</span
      ><span class="n">${brief(model.multi ? performer.busy : idleTime(performer))}</span
      ><span class="now-doing cut">${text}</span><span class="until">${until}</span>${
        task ? html`<span class="meter" data-meter="${task.id}"><i></i></span>` : ''
      }
    </button>
  </li>`;
};
/* The most tasks at once, and the time in the middle of the run when nobody works. */
function shape(model) {
  const edges = model.timed.flatMap((task) => [
    [task.start, 1],
    [task.end, -1]
  ]);
  edges.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  let level = 0;
  let quietFrom = null;
  const out = { most: 0, at: model.start, quiet: 0, first: null };
  for (const [time, step] of edges) {
    if (!level && quietFrom != null && time > quietFrom) {
      out.quiet += time - quietFrom;
      out.first ??= quietFrom;
    }
    level += step;
    if (level > out.most) Object.assign(out, { most: level, at: time });
    quietFrom = level ? null : time;
  }
  return out;
}
function summary(model) {
  const time = studio.time;
  const tally = (state) => model.timed.filter((task) => status(task, time) === state).length;
  const { most, at, quiet, first } = shape(model);
  const jump = (to) =>
    html`<button type="button" class="link" data-act="go-time" data-arg="${to}">${label(model, to)}</button>`;
  return html`<dl class="facts">
    <dt>Span</dt>
    <dd>${minutes(model.end - model.start)}, ${label(model, model.start)} to ${label(model, model.end)}</dd>
    <dt>Tasks</dt>
    <dd>${tally('done')} done, ${tally('active')} active, ${tally('upcoming')} to come</dd>
    <dt>Busiest</dt>
    <dd>${plural(most, 'task')} at once, at ${jump(at)}</dd>
    <dt>Nobody working</dt>
    <dd>${quiet ? html`${minutes(quiet)}, first at ${jump(first)}` : 'Never'}</dd>
  </dl>`;
}
/* What just changed, under the task or the Generator that changed it. Each object is named once, whole,
   with a line for each of its values. */
const MOST = 6;
let all = null;
const byObject = (changes) => {
  const out = new Map();
  for (const change of changes) out.set(change.object, [...(out.get(change.object) || []), change]);
  return [...out];
};
function lastChange(model, last) {
  const groups = new Map();
  const shown = all === last[0].time || last.length === MOST + 1 ? last : last.slice(0, MOST);
  for (const change of shown) {
    const causes = causesOf(model, change.object, change.property, change.time);
    const key = causes.map((cause) => cause.key).join();
    if (!groups.has(key)) groups.set(key, { key, causes, changes: [] });
    groups.get(key).changes.push(change);
  }
  return html`${[...groups.values()].map(
    ({ key, causes, changes }) =>
      html`<div class="caused" data-key="${key}">
        ${causes.length ? html`<h4 class="when">${causeLinks(model, causes)}</h4>` : ''}
        <ul>
          ${byObject(changes).map(
            ([id, values]) =>
              html`<li>
                <button type="button" class="entry changed" data-act="select-object" data-arg="${id}">
                  ${glyph(model.byId.get(id))}<span>${model.nameOf(id)}</span>${values.map(
                    (change) =>
                      html`<span class="was"
                        ><span class="soft">${prop(change.property).name}</span
                        ><span class="moved">${moved(model, change)}</span></span
                      >`
                  )}
                </button>
              </li>`
          )}
        </ul>
      </div>`
  )}${
    shown.length < last.length
      ? btn('all-changes', `Show ${last.length - shown.length} more`, {
          cls: 'link rest-of',
          arg: last[0].time
        })
      : ''
  }`;
}
export const acts = {
  'all-changes': (time) => {
    all = Number(time);
    render();
  }
};
export function moment(model) {
  const time = studio.time;
  const next = model.timed.filter((task) => task.start > time).slice(0, 4);
  const plain =
    model.events.findLast((event) => event.time <= time && typeof event.to !== 'number') ||
    model.events.findLast((event) => event.time <= time);
  const at = plain?.time;
  const last = model.events.filter((event) => event.time === at);
  const loose = model.timed.filter((task) => !task.performer && status(task, time) === 'active');
  const broke = openProblems().filter(
    (problem) => problem.time != null && Math.abs(problem.time - time) < 0.5
  );
  return html`<header class="side-head">
      <h2>At <span data-moment>${label(model, time)}</span></h2>
      <span class="btns">${btn('moment', '', { icon: 'x', cls: 'icon', label: 'Close' })}</span>
    </header>
    <div class="side-body">
      ${model.blocked ? blocked(model.blocked) : ''}${broke.map(
        (problem) =>
          html`<div class="sec">
            <button type="button" class="entry bad" data-act="problem" data-arg="${problem.key}">
              ${icon('problem')}<b>A problem starts here</b><span></span
              ><span class="d">${problem.message}</span>
            </button>
          </div>`
      )}${
        !model.timed.length
          ? html`<div class="sec"><p class="soft">There are no tasks yet.</p></div>`
          : html`${section(
              'moment-people',
              'Performers',
              html`${loose.map((task) => running(model, task))}
                <ul class="people">
                  ${model.everyone.map((performer) => person(model, performer))}
                </ul>`,
              html`<span class="heads"
                ><span title="Share of the run spent at work">Busy</span>${
                  model.multi
                    ? html`<span title="Time at work in the whole run">Worked</span>`
                    : html`<span title="Time without work between their first and last task">Idle</span>`
                }</span
              >`
            )}${
              last.length
                ? section(
                    'moment-changes',
                    'Last change',
                    lastChange(model, last),
                    html`<span>${label(model, at)}</span>`
                  )
                : ''
            }${
              next.length
                ? section(
                    'moment-next',
                    'Next',
                    next.map(
                      (task) =>
                        html`<button type="button" class="entry" data-act="go-time" data-arg="${task.start}">
                          ${performerMark(task.performer)}<span class="cut">${task.name}</span
                          ><span class="t">${when(model, task.start)}</span>
                        </button>`
                    )
                  )
                : ''
            }${section('moment-run', 'The run', summary(model))}`
      }
    </div>`;
}
