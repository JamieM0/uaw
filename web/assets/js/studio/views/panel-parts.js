/* Pieces every inspector panel uses. */
import { humanise, showAs, show } from '../format.js';
import { html } from '../html.js';
import { btn, field, group, input, icon } from '../ui.js';
import { edit, studio, render } from '../session.js';
import { savePrefs } from '../state.js';
import { reject } from '../field-errors.js';
import * as edits from '../edit.js';
import { toast } from '../layers.js';
import { performerClass, performerMark } from '../parts.js';
import { face } from './emoji-picker.js';
import { clockAt } from '../calendar.js';
import { idNow } from './naming.js';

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
  field('ID', input('id', idNow(id), { mono: true, arg }), {
    tip: 'Used in the source files. Changing it updates every reference.'
  });
/* said: what the icon stands for, from describe() in emoji-picker.js. */
export const nameField = (emoji, name, said) =>
  group(
    'Name',
    html`<div class="with-start">
      ${face(emoji, said)}${input('name', name || '', {
        live: 'naming',
        max: 200,
        label: 'Name'
      })}
    </div>`
  );
/* A plain space at the edge of a hidden word is dropped by some browsers, and the words run together. */
const NBSP = '\u00a0';
/* A part of a panel, which folds away and stays that way for every item of the same kind.
   end: a button or a fact on the right of its heading. */
export const section = (id, title, body, end = '') => {
  const shut = studio.folded.includes(id);
  return html`<section class="sec" data-key="${id}">
    <h3>
      <button type="button" class="folder" data-act="fold" data-arg="${id}" aria-expanded="${String(!shut)}">
        ${icon(shut ? 'right' : 'down')}${title}</button
      >${end}
    </h3>
    ${shut ? '' : body}
  </section>`;
};
export const props = (...rows) => html`<div class="props">${rows}</div>`;
/* The same, for rows named after the project's own properties. */
export const named = (...rows) => html`<div class="props named">${rows}</div>`;
/* Two numbers that belong together, on one line. */
export const pair = (label, first, second) => group(label, html`<div class="two">${first}${second}</div>`);
export const setField = (path, value, options = {}) =>
  edit((sim) => edits.setAt(edits.item(sim, studio.selection.kind, studio.selection.id), path, value), {
    flash: true,
    ...options
  });
/* The reason stays under the field it is about. Without a field, it is a message. */
export const refuse = (text) => {
  if (!reject(text)) toast(text);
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
    ${performerMark(task.performer)}<b class="cut">${task.name}</b
    ><span class="t">to ${clockAt(model.frame, task.end)}</span
    ><span class="meter" data-meter="${task.id}"><i></i></span>
  </button>`;

const word = (model, change) =>
  change.property === 'location'
    ? change.to
      ? model.place(change.to)
      : 'nowhere'
    : showAs(change.property, change.to) + unitOf(model, change);
/* A quantity is in the unit that its object says. */
const unitOf = (model, change) => {
  const unit = change.property === 'quantity' && model.byId.get(change.object)?.properties?.unit;
  return typeof unit === 'string' && unit ? ` ${unit}` : '';
};
export const moved = (model, change) =>
  html`${
      change.from === undefined
        ? ''
        : html`<span>${change.property === 'location' ? model.place(change.from) : show(change.from)}</span
            >${icon('arrow')}<span class="sr">${NBSP}to${NBSP}</span>`
    }<b>${word(model, change)}</b>`;

/* ---------- What the fields do ---------- */
export const now = () => edits.item(studio.model.sim, studio.selection.kind, studio.selection.id);
export const acts = {
  fold: (id) => {
    studio.folded = studio.folded.includes(id)
      ? studio.folded.filter((other) => other !== id)
      : [...studio.folded, id];
    savePrefs();
    render();
  }
};
