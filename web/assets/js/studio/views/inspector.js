/* The side panel: the moment, or whatever is selected, with forms that edit the Starting State. */
import { btn, icon, tabs } from '../ui.js';
import { studio, edit, render, select as choose, openProblems } from '../session.js';
import { label, status } from '../model.js';
import { glyph, performerMark } from '../parts.js';
import * as edits from '../edit.js';
import { humanise, ID_PATTERN, plural, prop } from '../format.js';
import { panels } from './panels.js';
import { html } from '../html.js';
import { menu, toast } from '../layers.js';
import { taskPanel } from './task-panel.js';
import { objectPanel } from './object-panel.js';
import { correct, suggestedStart } from '../corrections.js';
import { running, refuse, setField, moved, now } from './panel-parts.js';

const modes = () =>
  html`<div class="side-modes">
    ${tabs(
      'Side panel',
      [
        ['inspector', 'Inspector'],
        ...(studio.screen === 'editor' ? [] : [['source', 'Source']]),
        ['agent', 'Agent']
      ],
      studio.sidePanel,
      'side'
    )}${btn('side-close', '', { icon: 'x', cls: 'icon', label: 'Close the panel' })}
  </div>`;

export function side(model) {
  const body =
    studio.sidePanel === 'source'
      ? panels.source()
      : studio.sidePanel === 'agent'
        ? panels.agent()
        : model
          ? inspector(model)
          : '';
  return html`<i
      class="split"
      role="separator"
      tabindex="0"
      aria-orientation="${studio.dock === 'bottom' && studio.sidePanel === 'source' ? 'horizontal' : 'vertical'}"
      aria-label="Resize the panel"
      aria-valuenow="${studio.sideWidth[studio.sidePanel]}"
      aria-valuemin="280"
      aria-valuemax="900"
      data-split="side"
    ></i
    >${studio.sidePanel === 'inspector' ? '' : modes()}${body}`;
}
function inspector(model) {
  const selection = studio.selection;
  if (!selection) return moment(model);
  const task =
    {
      task: () => taskPanel(model, model.taskById.get(selection.id)),
      object: () => objectPanel(model, model.byId.get(selection.id)),
      location: () =>
        panels.location(
          model,
          model.locations.find((location) => location.id === selection.id)
        )
    }[selection.kind] || (() => panels[selection.kind]?.(model, selection));
  return task() || moment(model);
}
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
function moment(model) {
  const time = studio.time;
  const on = model.timed.filter((task) => status(task, time) === 'active');
  const next = model.timed.filter((task) => task.start > time).slice(0, on.length ? 2 : 3);
  const plain =
    model.events.findLast((event) => event.time <= time && typeof event.to !== 'number') ||
    model.events.findLast((event) => event.time <= time);
  const at = plain?.time;
  const last = model.events.filter((event) => event.time === at);
  const broke = openProblems().filter(
    (problem) => problem.time != null && Math.abs(problem.time - time) < 0.5
  );
  return html`<header class="side-head">
      <h2>At <span data-moment>${label(model, time)}</span></h2>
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
      )}
      <div class="sec">
        <h3>Happening now</h3>
        ${
          on.length
            ? on.map((x) => running(model, x))
            : html`<p class="soft">
                ${
                  !model.timed.length
                    ? 'There are no tasks yet.'
                    : model.blocked
                      ? 'No task is active.'
                      : time >= model.end
                        ? 'The run has finished.'
                        : 'No task is active.'
                }
              </p>`
        }
      </div>
      ${
        last.length
          ? html`<div class="sec">
              <h3>Last change<span>${label(model, at)}</span></h3>
              <ul class="list">
                ${last.slice(0, 8).map(
                  (series) =>
                    html`<li>
                      <button
                        type="button"
                        class="entry"
                        data-act="select-object"
                        data-arg="${series.object}"
                      >
                        ${glyph(model.byId.get(series.object))}<span>${model.nameOf(series.object)}</span
                        ><span></span
                        ><span class="d">${prop(series.property).name}: ${moved(model, series)}</span>
                      </button>
                    </li>`
                )}
              </ul>
              ${last.length > 8 ? html`<p class="soft">and ${last.length - 8} more</p>` : ''}
            </div>`
          : ''
      }
      ${
        next.length
          ? html`<div class="sec">
              <h3>Next</h3>
              ${next.map(
                (task) =>
                  html`<button type="button" class="entry" data-act="go-time" data-arg="${task.start}">
                    ${performerMark(task.performer)}<span>${task.name}</span
                    ><span class="t">${label(model, task.start)}</span
                    ><span class="d">${task.performerName}</span>
                  </button>`
              )}
            </div>`
          : ''
      }
    </div>`;
}
function renameId(next) {
  const { kind, id } = studio.selection;
  const to = String(next).trim();
  if (to === id) return;
  if (!ID_PATTERN.test(to))
    return refuse('An ID uses small letters, numbers and underscores, and starts with a letter.');
  if (kind !== 'element' && edits.itemsOf(structuredClone(studio.model.sim), kind).some((x) => x?.id === to))
    return refuse(`Another ${edits.NOUN[kind]} already has the ID ${to}.`);
  let result;
  const { start, ...sources } = studio.project.files;
  if (kind === 'element') {
    if (
      studio.model.displays
        .find((display) => display.id === studio.displayId)
        ?.rectangles.some((x) => x.id === to)
    )
      return refuse(`Another element already has the ID ${to}.`);
    studio.selection = { kind, id: to };
    edit((sim) => edits.renameElement(edits.item(sim, 'display', studio.displayId), id, to), { flash: true });
    return;
  }
  studio.selection = { kind, id: to };
  if (studio.displayId === id) studio.displayId = to;
  edit(
    (sim) => {
      result = edits.rename(sim, sources, kind, id, to);
    },
    { flash: true, sources: () => result.sources }
  );
  toast(result.count ? `Renamed, and updated ${plural(result.count, 'reference')}.` : 'Renamed.');
}
function removeSelected() {
  const selection = studio.selection;
  if (!selection || !studio.model) return;
  if (selection.kind === 'element') return panels.removeElements?.();
  const it = now();
  if (!it) return;
  const name =
    selection.kind === 'task' ? studio.model.taskById.get(selection.id).name : it.name || humanise(it.id);
  const { undo } = panels;
  studio.selection = null;
  edit((sim) => edits.remove(sim, selection.kind, selection.id, studio.model), { flash: true });
  toast(`Deleted ${name}.`, { text: 'Undo', run: undo });
}
function duplicateSelected() {
  const selection = studio.selection;
  if (!selection || !studio.model) return;
  if (selection.kind === 'element') return panels.duplicateElements?.();
  const id = edit((sim) => edits.duplicate(sim, selection.kind, selection.id, studio.model.frame), {
    flash: true
  });
  if (id) choose(selection.kind, id);
}
export function itemMenu(_, el) {
  const kind = studio.selection.kind;
  menu(
    el,
    [
      { text: 'Show in source', icon: 'code', run: () => panels.reveal() },
      kind !== 'connection' && { text: 'Duplicate', icon: 'copy', key: '⌘D', run: duplicateSelected },
      kind === 'task' && {
        text: 'Go to its start',
        icon: 'clock',
        run: () => panels.goto(studio.model.taskById.get(studio.selection.id).start)
      },
      ...panels.extras(kind),
      '-',
      { text: 'Delete', icon: 'trash', key: '⌫', run: removeSelected }
    ].filter(Boolean)
  );
}

export const acts = {
  side: (id) => {
    studio.sidePanel = id;
    render();
  },
  'side-close': () => {
    studio.sidePanel = 'inspector';
    render();
  },
  source: () => {
    studio.sidePanel = studio.sidePanel === 'source' ? 'inspector' : 'source';
    studio.file = studio.selection && studio.selection.kind !== 'task' ? 'start' : studio.file;
    render();
  },
  agent: () => {
    studio.sidePanel = studio.sidePanel === 'agent' ? 'inspector' : 'agent';
    render();
  },
  inspect: (id) => {
    studio.inspect = id;
    render();
  },
  'item-menu': itemMenu,
  delete: removeSelected,
  'duplicate-item': duplicateSelected,
  'edit-changes': (id) => panels.editChanges(id)
};
export const sets = {
  id: renameId,
  name: (value) => {
    const trimmed = value.trim();
    if (studio.selection.kind === 'task')
      return setField('name', trimmed && trimmed !== humanise(studio.selection.id) ? trimmed : undefined);
    if (!trimmed) return refuse('It needs a name.');
    setField('name', trimmed);
  },
  emoji: (value) => setField('emoji', value.trim()),
  description: (value) => setField('description', value.trim()),
  location: (value) => setField('location', value)
};
