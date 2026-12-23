/* One pane of the Editor: which file, where the cursor is, and the text. */
import { html } from '../html.js';
import { studio } from '../session.js';
import { cursor, nameOf } from '../source.js';
import { humanise } from '../format.js';
import { btn, icon, pick, input, tabs, select } from '../ui.js';
import { FILE } from '../project-files.js';
import { SOURCES } from '../state.js';
import { monaco } from '../monaco.js';

/* ---------- The panes ---------- */
const code = (slot, id) => html`<div class="code" data-keep data-code="${slot}" data-file="${id}"></div>`;
function trail(id, slot) {
  const bits = [];
  if (studio.fault && id === 'start')
    return html`<span class="bad cut">Line ${studio.fault.line}: ${studio.fault.message}</span>`;
  if (cursor?.slot === slot) {
    const model = studio.model;
    const name =
      {
        task: () => model.taskById.get(cursor.id)?.name,
        object: () => model.nameOf(cursor.id),
        location: () => model.place(cursor.id),
        display: () => model.displays.find((display) => display.id === cursor.id)?.name
      }[cursor.kind]?.() || humanise(cursor.id);
    bits.push(btn('show-thing', name, { cls: 'link here', title: 'Show it in the model' }));
  }
  return html`<span class="cut">${FILE[id] || 'Kept in this project’s settings'}</span
    >${bits.map((b) => html`${icon('right')}${b}`)}`;
}
const partPick = (id) =>
  monaco && studio.selection && (id === 'start' || (id === 'changes' && studio.selection.kind === 'task'))
    ? pick(
        'How much to show',
        [
          ['whole', 'Whole file'],
          ['part', 'This part']
        ],
        studio.editorScope,
        'scope',
        'small'
      )
    : '';
const seed = (id) =>
  id === 'generator'
    ? html`<label class="seed"
        ><span data-tip="The same seed gives the same random values each time.">Seed</span
        >${input('seed', studio.project.seed, { number: true, label: 'Seed for random values' })}</label
      >`
    : '';
const unused = (id) =>
  id === 'generator' && !studio.project.files.generator.trim()
    ? html`<p class="plain-note">
        This file is optional. Use it for things that change as time passes without a task, such as a room
        that cools or customers who arrive.
        ${btn('start-generator', 'Start from an example', { cls: 'link' })}
      </p>`
    : '';
export function pane(position, only, narrow) {
  const id = studio.panes[position];
  const slot = position ? 'right' : 'left';
  const bad = (f) => (f === 'start' && studio.fault ? '!' : '');
  return html`<section class="pane" aria-label="${nameOf(id)}">
    <div class="bar">
      ${tabs(
        position ? 'Right pane' : 'Left pane',
        SOURCES.map(([id, title]) => [
          id,
          title,
          bad(id) ? html`<span class="count bad" aria-label="cannot be read">!</span>` : ''
        ]),
        id,
        `pane-${position}`
      )}
      <div class="tools">
        ${
          position === 0 && studio.needsCheck
            ? btn('check', 'Check now', { icon: 'refresh', cls: 'line' })
            : ''
        }${
          narrow
            ? ''
            : only
              ? btn('split', '', { icon: 'split', cls: 'icon', label: 'Show two files' })
              : position
                ? btn('split', '', { icon: 'x', cls: 'icon', label: 'Show one file' })
                : ''
        }
      </div>
    </div>
    <div class="path">
      ${trail(id, slot)}<span class="path-end"
        >${partPick(id)}${seed(id)}${btn('format', 'Format', {
          icon: 'text',
          arg: slot,
          disabled: !monaco,
          title: monaco ? 'Tidy the spacing of this file' : 'Format needs the full editor'
        })}</span
      >
    </div>
    ${unused(id)}${code(slot, id)}
  </section>`;
}
export function source() {
  const id = studio.file === 'library' ? 'start' : studio.file;
  return html`<section class="pane">
    <div class="path">
      ${select('side-file', SOURCES.slice(0, 4), id, { label: 'File' })}${
        studio.fault && id === 'start'
          ? html`<span class="bad cut">Line ${studio.fault.line}: ${studio.fault.message}</span>`
          : ''
      }${partPick(id)}${seed(id)}${btn('dock-menu', '', {
        icon: 'panel',
        cls: 'icon',
        label: 'Where the source sits',
        menu: true
      })}
    </div>
    ${unused(id)}${code('side', id)}
  </section>`;
}
