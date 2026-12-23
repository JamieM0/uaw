/* Pieces every inspector panel uses. */
import { humanise, showAs, show } from '../format.js';
import { html } from '../html.js';
import { btn, field, input, icon } from '../ui.js';
import { edit, studio, render } from '../session.js';
import * as edits from '../edit.js';
import { toast } from '../layers.js';
import { performerClass, performerMark } from '../parts.js';
import { clockAt } from '../calendar.js';

export const byName = (l) => [l.id, l.name || humanise(l.id)];
export const nowhere = ['', 'Nowhere in particular'];
export const head = (title, sub, more = true) =>
  html`<header class="side-head">
    <h2>${title}</h2>
    <span class="btns"
      >${more ? btn('item-menu', '', { icon: 'more', cls: 'icon', label: 'More', menu: true }) : ''}${btn(
        'deselect',
        '',
        { icon: 'x', cls: 'icon', label: 'Close' }
      )}</span
    >${sub ? html`<p>${sub}</p>` : ''}
  </header>`;
export const idField = (id, arg = '') =>
  field('ID', input('id', id, { mono: true, arg }), {
    hint: 'Used in the source files. Changing it updates every reference.'
  });
export const setField = (path, value, options = {}) =>
  edit((sim) => edits.setAt(edits.item(sim, studio.selection.kind, studio.selection.id), path, value), {
    flash: true,
    ...options
  });
export const refuse = (text) => {
  toast(text);
  render();
};

/* ---------- The moment ---------- */
export const running = (model, task) =>
  html`<button
    type="button"
    class="entry ${performerClass(task.performer)}"
    data-act="select-task"
    data-arg="${task.id}"
  >
    ${performerMark(task.performer)}<b>${task.name}</b
    ><span class="t">to ${clockAt(model.frame, task.end)}</span><span class="d">${task.performerName}</span
    ><span class="meter" data-meter="${task.id}"><i></i></span>
  </button>`;

const word = (model, change) =>
  change.property === 'location'
    ? change.to
      ? model.place(change.to)
      : 'nowhere'
    : showAs(change.property, change.to);
export const moved = (model, change) =>
  html`${
      change.from === undefined
        ? ''
        : html`${
            change.property === 'location' ? model.place(change.from) : show(change.from)
          }${icon('arrow')}`
    }<b>${word(model, change)}</b>`;

/* ---------- What the fields do ---------- */
export const now = () => edits.item(studio.model.sim, studio.selection.kind, studio.selection.id);
