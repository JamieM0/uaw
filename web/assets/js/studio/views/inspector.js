/* The side panel: the moment, or whatever is selected, with forms that edit the Starting State. */
import { btn, icon, tabs } from '../ui.js';
import { momentOpen, savePrefs } from '../state.js';
import { widthOf } from '../split.js';
import { chosen, studio, edit, render, select as choose, openProblems } from '../session.js';
import { label, status } from '../model.js';
import { glyph, performerMark } from '../parts.js';
import * as edits from '../edit.js';
import { humanise, ID_PATTERN, plural, prop } from '../format.js';
import { panels } from './panels.js';
import { moment } from './moment.js';
import { html, $ } from '../html.js';
import { menu, toast } from '../layers.js';
import { taskPanel } from './task-panel.js';
import { objectPanel } from './object-panel.js';
import { duplicateChosen, duplicateTask, removeChosen, severalPanel, shiftChosen } from './several.js';
import { correct, suggestedStart } from '../corrections.js';
import { running, refuse, setField, now } from './panel-parts.js';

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

/* pair: there is room for the moment beside what is selected. */
export function side(model, pair) {
  const body =
    studio.sidePanel === 'source'
      ? panels.source()
      : studio.sidePanel === 'agent'
        ? panels.agent()
        : !model
          ? ''
          : pair
            ? html`<div class="half">${inspector(model)}</div>
                <div class="half">${moment(model)}</div>`
            : inspector(model);
  return html`<i
      class="split"
      role="separator"
      tabindex="0"
      aria-orientation="${studio.dock === 'bottom' && studio.sidePanel === 'source' ? 'horizontal' : 'vertical'}"
      aria-label="Resize the panel"
      aria-valuenow="${widthOf(studio.sidePanel)}"
      aria-valuemin="280"
      aria-valuemax="900"
      data-split="side"
    ></i
    >${studio.sidePanel === 'inspector' ? '' : modes()}${body}`;
}
function inspector(model) {
  const selection = studio.selection;
  if (!selection) return moment(model);
  const ids = /^(task|object)$/.test(selection.kind) ? chosen() : [];
  if (ids.length > 1) return severalPanel(model, selection.kind, ids);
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
  if (chosen().length > 1) return removeChosen(selection.kind);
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
  if (chosen().length > 1) return duplicateChosen(selection.kind);
  if (selection.kind === 'task') return duplicateTask(selection.id);
  const id = edit((sim) => edits.duplicate(sim, selection.kind, selection.id, studio.model.frame), {
    flash: true
  });
  if (id) choose(selection.kind, id);
}
export function itemMenu(_, el) {
  const kind = studio.selection.kind;
  const many = kind !== 'element' && chosen().length > 1;
  menu(
    el,
    [
      !many && { text: 'Show in source', icon: 'code', run: () => panels.reveal() },
      kind !== 'connection' && { text: 'Duplicate', icon: 'copy', key: '⌘D', run: duplicateSelected },
      many && kind === 'task' && { text: 'Move 15 min earlier', icon: 'back', run: () => shiftChosen(-15) },
      many && kind === 'task' && { text: 'Move 15 min later', icon: 'fwd', run: () => shiftChosen(15) },
      !many &&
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
  /* With something selected, the panel holds the inspector: this puts the moment back in its place. */
  moment: () => {
    const shown = studio.sidePanel === 'inspector' && !studio.selection && momentOpen();
    studio.moment = !shown;
    studio.sidePanel = 'inspector';
    if (!shown) choose(null);
    else $('.bar [data-act="moment"]')?.focus();
    savePrefs();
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
/* One emoji can be several characters in a row. Letters and digits are never one. */
const oneSign = (text) =>
  !/[\p{L}\p{N}]/u.test(text.replace(/\p{Regional_Indicator}|[0-9#*]\ufe0f?\u20e3/gu, '')) &&
  [...new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(text)].length === 1;
export const sets = {
  id: renameId,
  name: (value) => {
    const trimmed = value.trim();
    if (!trimmed) return refuse('It needs a name.');
    if (studio.selection.kind === 'task' && trimmed === humanise(studio.selection.id))
      return setField('name', undefined);
    setField('name', trimmed);
  },
  emoji: (value) => {
    if (value.trim() && !oneSign(value.trim())) return refuse('Use one emoji, or leave it empty.');
    setField('emoji', value.trim());
  },
  description: (value) => setField('description', value.trim()),
  location: (value) => setField('location', value)
};
