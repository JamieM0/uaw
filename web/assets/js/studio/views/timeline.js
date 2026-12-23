/* Timeline: who does what, when, with the values that change underneath. */
import { btn, icon, pick, empty } from '../ui.js';
import { studio, render, openProblems } from '../session.js';
import { range, zoom, fit, period, turn } from '../clock.js';
import { DAY, valueAt } from '../model.js';
import { clockAt, dayName } from '../calendar.js';
import {
  barHeight,
  planLane,
  performerMark,
  flags,
  track,
  tickText,
  ticksOf,
  token,
  remPixels
} from '../parts.js';
import { clamp, humanise, minutes, plural, prop, show, showAs } from '../format.js';
import { html, attr } from '../html.js';
import { dialog } from '../layers.js';
import { axis, isNumber } from '../time-axis.js';
import { month } from './month.js';
import { newTask } from './task-dialog.js';
import { workStarts } from './starting-points.js';

const HEAD = 2.25;
export function tools(model) {
  const by = studio.period;
  const day = model.multi && Math.floor((studio.timeRange?.[0] ?? studio.time) / DAY);
  const first = Math.floor(model.start / DAY);
  return html`${
    model.multi
      ? html`${
            /day|week/.test(by)
              ? html`${btn('turn', '', { icon: 'back', cls: 'icon', label: `Previous ${by}`, arg: -1 })}<b
                    class="opt"
                    >${
                      by === 'day'
                        ? dayName(model.frame, day)
                        : model.frame.dated
                          ? `Week of ${dayName(model.frame, day)}`
                          : `Week ${Math.floor((day - first) / 7) + 1}`
                    }</b
                  >${btn('turn', '', { icon: 'fwd', cls: 'icon', label: `Next ${by}`, arg: 1 })}`
              : ''
          }${pick(
            'Period',
            [
              ['day', 'Day'],
              ['week', 'Week'],
              ['month', 'Month']
            ],
            by,
            'period'
          )}<span class="rule opt"></span>`
      : ''
  }
  ${
    by === 'month' && model.multi
      ? ''
      : html`<span class="zoomers acts"
            >${btn('zoom', '', { icon: 'minus', cls: 'icon', label: 'Zoom out', arg: -1 })}${btn('zoom', '', {
              icon: 'plus',
              cls: 'icon',
              label: 'Zoom in',
              arg: 1
            })}${btn('zoom', '', { icon: 'fit', cls: 'icon', label: 'Show the whole run', arg: 0 })}</span
          ><span class="rule opt"></span>`
  }${btn('add-task', 'Add task', { icon: 'plus', cls: 'line' })}`;
}
/* Everyone who works, then anyone the schedule could not place. */
const lanesOf = (model) => {
  const out = model.performers.map((performer) => ({
    performer,
    id: performer.id,
    tasks: performer.tasks
  }));
  const loose = model.timed.filter((task) => !task.performer);
  return loose.length ? [...out, { performer: null, id: '', tasks: loose }] : out;
};

/* The height of a track, and how much of a tall screen it may take as well, in rem. */
const TRACK = [2.75, 1.25];
const CHART = [4, 5];
const charted = (series) => isNumber(series) && series.points.length > 6;
/* How far everything can grow, from 0 to 1, so that the timeline fills the screen it is on. */
function spareRoom(lanes, tracks, lost, height) {
  const total = (spare) =>
    HEAD +
    TRACK[0] +
    (lost ? 3 : 0) +
    lanes.reduce((sum, row) => sum + row.plan.height(spare), 0) +
    tracks.reduce((sum, series) => sum + of(charted(series) ? CHART : TRACK, spare), 0);
  const borders = (lanes.length + tracks.length + 3) / remPixels();
  const left = height / remPixels() - total(0) - borders - 1;
  return clamp(left / (total(1) - total(0)), 0, 1);
}
const of = ([least, more], spare) => least + more * spare;

export function timeline(model, width, height) {
  if (!model.tasks.length)
    return html`<div class="work">
      ${empty(
        'Nothing to run yet',
        'A task says who does something, when it starts and how long it takes. Add your own and it appears here, or start with a pattern and rename its tasks.',
        html`${btn('add-task', 'Add your first task', { icon: 'plus', cls: 'main' })}${btn(
          'view-model',
          'Add people and things',
          { cls: 'line', arg: 'objects' }
        )}`,
        workStarts()
      )}
    </div>`;
  if (model.multi && studio.period === 'month') return month(model);
  const trackWidth = width - token('--lane') - token('--gutter');
  const [from, to] = range(model);
  const timeAxis = axis(from, to, trackWidth);
  const time = studio.time;
  const seen = time >= from && time <= to;
  const rows = lanesOf(model)
    .map((row) => ({
      ...row,
      plan: planLane(
        model,
        row.tasks.filter((task) => task.end > from && task.start < to),
        timeAxis,
        trackWidth,
        { drag: true }
      )
    }))
    .filter((l) => !l.plan.empty || !model.multi || studio.selection?.id === l.id);
  const tracks = studio.tracks.map((key) => model.series.get(key)).filter(Boolean);
  const lost = model.tasks.filter((task) => !task.scheduled);
  const spare = spareRoom(rows, tracks, lost.length, height);
  const lanes = rows.map((row) => ({ ...row, ...row.plan.draw(spare) }));
  const sel = studio.selection?.kind === 'task' && model.taskById.get(studio.selection.id);
  let last;
  return html`<div
    class="tl"
    id="tl"
    data-axis="${from},${to}"
    style="--track:${of(TRACK, spare).toFixed(3)}rem;--chart:${of(CHART, spare).toFixed(3)}rem"
  >
    <div class="tl-in">
      <div class="tl-over tl-under" aria-hidden="true">
        ${timeAxis.ticks.map(
          (tick) =>
            html`<i
              class="g ${model.multi && tick % DAY === 0 ? 'day' : ''}"
              style="left:${timeAxis.percentAt(tick)}%"
            ></i>`
        )}
      </div>
      <div class="tl-row tl-ruler">
        <div class="tl-label">
          <span
            >${
              model.multi && studio.period === 'day'
                ? dayName(model.frame, Math.floor(from / DAY), 'long')
                : 'Performer'
            }</span
          >
        </div>
        <div class="tl-track" data-scrub="view" data-axis="${from},${to}">
          ${ticksOf(model, timeAxis, 1.5).map(
            (x) =>
              html`<span class="tick" data-tick="${x}" style="left:${timeAxis.percentAt(x)}%"
                >${tickText(model, timeAxis, x)}</span
              >`
          )}${flags(model, timeAxis, openProblems())}${
            seen ? html`<span class="now" data-now>${clockAt(model.frame, time)}</span>` : ''
          }
        </div>
      </div>
      ${lanes.map(
        ({ performer, id, bars, height }) =>
          html`<div
            class="tl-row lane ${studio.selection?.kind === 'object' && studio.selection.id === id ? 'sel' : ''}"
            data-key="lane-${id}"
            data-lane="${id}"
            style="height:${height}rem"
          >
            ${
              performer
                ? html`<button
                    type="button"
                    class="tl-label"
                    data-act="select-object"
                    data-arg="${id}"
                    data-tip="Busy ${minutes(performer.busy)}, ${Math.round(
                      (performer.busy / (model.end - model.start || 1)) * 100
                    )}% of the run"
                  >
                    ${performerMark(performer)}<span class="name"
                      ><span class="cut">${performer.name}</span
                      ><small class="cut">Busy ${minutes(performer.busy)}</small></span
                    >
                  </button>`
                : html`<div class="tl-label">
                    ${performerMark(null)}<span class="name"><span class="cut">No performer</span></span>
                  </div>`
            }
            <div class="tl-track tl-clip" data-scrub="view" data-axis="${from},${to}">
              <div class="tl-track">${bars}</div>
            </div>
          </div>`
      )}
      ${
        lost.length
          ? html`<div class="tl-row">
              <div class="tl-label"><i class="glyph">${icon('problem')}</i><span>Not scheduled</span></div>
              <div class="acts lost">
                ${lost.map((x) => btn('select-task', x.name, { cls: 'line', arg: x.id }))}
              </div>
            </div>`
          : ''
      }
      <div class="tl-row tl-head">
        <div class="tl-label"><span>State over time</span>${btn('tracks', 'Choose', { icon: 'tracks' })}</div>
        <div></div>
      </div>
      ${tracks.map((series) => {
        const same = last === series.object;
        const object = model.byId.get(series.object);
        const value = valueAt(series, time)?.value;
        const num = charted(series);
        const text =
          series.property === 'location' ? (x) => (x ? model.place(x) : 'nowhere') : (x) => show(x);
        last = series.object;
        return html`<div
          class="tl-row state ${same ? 'same' : ''} ${num ? 'num' : ''} ${
            studio.selection?.kind === 'object' && studio.selection.id === series.object ? 'sel' : ''
          }"
          data-key="track-${series.object}-${series.property}"
        >
          <button
            type="button"
            class="tl-label"
            data-act="select-object"
            data-arg="${series.object}"
            aria-label="${model.nameOf(series.object)}, ${prop(series.property).name}: ${
              series.property === 'location' ? text(value) : showAs(series.property, value)
            }"
          >
            <span class="name"
              >${same ? '' : html`<span class="cut">${object?.name || humanise(series.object)}</span>`}<small
                class="cut"
                >${prop(series.property).name}</small
              ></span
            ><span class="val cut"
              >${series.property === 'location' ? text(value) : showAs(series.property, value)}</span
            >
          </button>
          <div class="tl-track" data-scrub="view" data-axis="${from},${to}">
            ${track(model, series, timeAxis, time, trackWidth, text)}
          </div>
        </div>`;
      })}
      <div class="tl-rest"><i></i><span></span></div>
      <div class="tl-over" aria-hidden="true">
        ${openProblems()
          .filter((problem) => problem.time != null && problem.time >= from && problem.time <= to)
          .slice(0, 40)
          .map(
            (problem) => html`<i class="broke" style="left:${timeAxis.percentAt(problem.time)}%"></i>`
          )}${sel ? links(model, sel, lanes, timeAxis, trackWidth, spare) : ''}${seen ? html`<i class="head-line"></i>` : ''}
      </div>
    </div>
  </div>`;
}
/* The selected task's dependencies, drawn from the end of one bar to the start of the next. */
function links(model, sel, lanes, timeAxis, trackWidth, spare) {
  const px = remPixels();
  const at = new Map();
  let top = HEAD * px;
  for (const l of lanes) {
    for (const [id, y] of l.at) at.set(id, top + y * px);
    top += l.height * px;
  }
  const xOf = (t) => (timeAxis.percentAt(t) / 100) * trackWidth;
  const thick = barHeight(spare) * px;
  const pairs = [
    ...[...sel.all, ...sel.any].map((id) => [model.taskById.get(id), sel]),
    ...model.timed
      .filter((task) => task.all.includes(sel.id) || task.any.includes(sel.id))
      .map((task) => [sel, task])
  ];
  return html`<svg class="links">
    ${pairs
      .filter(
        ([earlier, later]) =>
          earlier?.scheduled &&
          later?.scheduled &&
          at.has(earlier.id) &&
          at.has(later.id) &&
          at.get(earlier.id) !== at.get(later.id)
      )
      .map(([earlier, later]) => {
        const fromY = at.get(earlier.id);
        const toY = at.get(later.id);
        const down = toY > fromY;
        const fromX = Math.max(xOf(earlier.start) + 4, xOf(earlier.end) - 6);
        const toX = xOf(later.start) + 7;
        const from = down ? fromY + thick : fromY;
        const to = down ? toY : toY + thick;
        const mid = down ? from + 7 : from - 7;
        const s = down ? 1 : -1;
        return html`<path
          d="M${fromX} ${from}V${mid}H${toX}V${to}m-3.5 ${-s * 4}l3.5 ${s * 4}l3.5 ${-s * 4}"
        />`;
      })}
  </svg>`;
}

/* ---------- Choosing tracks ---------- */
function tracks() {
  const model = studio.model;
  const all = [...model.series.values()].filter(
    (series) => series.points.length > 1 || studio.tracks.includes(series.key)
  );
  const quiet = [...model.series.values()].filter((series) => !all.includes(series));
  let chosen = '';
  const list = () => {
    const hit = (chosen ? [...all, ...quiet] : all)
      .filter((series) =>
        `${model.nameOf(series.object)} ${prop(series.property).name}`.toLowerCase().includes(chosen)
      )
      .sort((x, y) => model.nameOf(x.object).localeCompare(model.nameOf(y.object)));
    return html`<label class="search"
        >${icon('search')}<input
          class="input"
          data-live="find"
          placeholder="Search objects and properties"
          aria-label="Search objects and properties"
          value="${chosen}" /></label
      >${
        hit.length
          ? html`<div class="choice scroll tall">
              ${hit.map(
                (series) =>
                  html`<label
                    ><input
                      type="checkbox"
                      data-set="track"
                      data-arg="${series.key}"
                      ${attr('checked', studio.tracks.includes(series.key))}
                    /><span>${model.nameOf(series.object)}</span
                    ><span class="soft">${prop(series.property).name}</span
                    ><small
                      >${
                        series.points.length > 1
                          ? `Changes ${plural(series.points.length - 1, 'time')}`
                          : 'Never changes'
                      }</small
                    ></label
                  >`
              )}
            </div>`
          : html`<p>
              ${
                chosen
                  ? `Nothing matches “${chosen}”.`
                  : 'Nothing changes during this run yet. Give a task some Changes and its effects can be followed here.'
              }
            </p>`
      }`;
  };
  const handle = dialog({
    title: 'State over time',
    body: list(),
    foot: btn('dismiss', 'Done', { cls: 'main' }),
    on: {
      find: (value) => {
        chosen = value.trim().toLowerCase();
        handle.update(list());
      },
      track: (on, el) => {
        const key = el.dataset.arg;
        studio.tracks = on ? [...studio.tracks, key] : studio.tracks.filter((other) => other !== key);
        render();
      }
    }
  });
}
export const acts = {
  'add-task': newTask,
  tracks,
  period,
  turn: (d) => turn(+d),
  zoom: (d) => (+d ? zoom(+d > 0 ? 1.6 : 1 / 1.6) : fit()),
  'open-day': (d) => {
    studio.time = clamp(
      studio.model.timed.find((task) => Math.floor(task.start / DAY) === +d)?.start ?? +d * DAY,
      studio.model.start,
      studio.model.end
    );
    period('day');
  }
};
export { newTask };
