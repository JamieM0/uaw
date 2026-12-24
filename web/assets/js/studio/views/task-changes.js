/* What a task changes: each change as a sentence, and the form that adds or edits one. */
import { studio, change, recompute, render, select as choose } from '../session.js';
import { html, $ } from '../html.js';
import { btn, icon, field, group, input, pick, select } from '../ui.js';
import { confirm, dialog, toast } from '../layers.js';
import { readingOf } from '../run.js';
import { addChange, dropChange, onlyTask, putChange, readChanges } from '../changes-source.js';
import { SEPARATOR } from '../model.js';
import { code } from '../parts.js';
import { lower, prop, show, showAs, slug } from '../format.js';
import { byName, section } from './panel-parts.js';
import { openAt } from '../source.js';

const reading = () => readingOf(studio.project.files.changes);
const changesOf = (taskId) => readChanges(studio.project.files.changes, reading(), taskId);

/* ---------- In words ---------- */
const WHEN = [
  ['start', 'When it starts'],
  ['during', 'Only while it runs'],
  ['completion', 'When it finishes']
];
const whenOf = (item) => (item.held ? 'during' : item.phase);
const does = (model, item) => {
  const what = lower(prop(item.property).name);
  if (item.kind === 'move') return `moves to ${model.place(item.value)}`;
  if (item.kind === 'change')
    return `${what} goes ${item.value < 0 ? 'down' : 'up'} by ${amount(model, item, Math.abs(item.value))}`;
  if (item.property === 'state') return `becomes ${show(item.value)}`;
  return `${what} becomes ${typeof item.value === 'number' ? amount(model, item, item.value) : show(item.value)}`;
};
const unitOf = (model, item) =>
  prop(item.property).unit ||
  (item.property === 'quantity' && model.byId.get(item.target)?.properties?.unit) ||
  '';
const amount = (model, item, value) =>
  prop(item.property).unit ? showAs(item.property, value) : `${show(value)} ${unitOf(model, item)}`.trim();

/* ---------- In the inspector ---------- */
export function changesSection(model, task) {
  const { items, elsewhere } = changesOf(task.id);
  const rows = WHEN.map(([id, text]) => [
    text,
    items.map((item, index) => [item, index]).filter(([item]) => whenOf(item) === id)
  ]).filter(([, list]) => list.length);
  return section(
    'task-changes',
    'Changes',
    html`${rows.map(
      ([text, list]) =>
        html`<h4 class="when">${text}</h4>
          <ul class="does">
            ${list.map(([item, index]) =>
              item.custom
                ? html`<li class="written">
                    <span class="soft">Custom code</span>${btn('open-change', 'Edit code', {
                      cls: 'link',
                      arg: String(index)
                    })}${code(item.text)}
                  </li>`
                : html`<li>
                    <button type="button" class="does-row" data-act="edit-change" data-arg="${index}">
                      <b>${model.nameOf(item.target)}</b> ${does(model, item)}</button
                    >${btn('drop-change', '', {
                      icon: 'x',
                      cls: 'icon',
                      arg: String(index),
                      label: `Delete: ${model.nameOf(item.target)} ${does(model, item)}`
                    })}
                  </li>`
            )}
          </ul>`
    )}${
      elsewhere
        ? html`<p class="soft">
            Code elsewhere in Changes also has ${elsewhere === 1 ? 'an effect' : `${elsewhere} effects`} here.
          </p>`
        : ''
    }${items.length || elsewhere ? '' : html`<p class="soft">Nothing is different after this task yet.</p>`}
    ${btn('add-change', 'Add change', { icon: 'plus', cls: 'quiet hang' })}`,
    btn('edit-changes', items.length ? 'Edit code' : 'Write code', { cls: 'link', arg: task.id })
  );
}

/* ---------- The form ---------- */
const OTHER = '+other';
const valueNow = (model, object, property) =>
  model.byId.get(object)?.properties?.[property] ??
  model.series.get(object + SEPARATOR + property)?.points.at(-1)?.value;
function propertiesOf(model, id) {
  const all = Object.keys(model.byId.get(id)?.properties || {});
  for (const series of model.series.values())
    if (series.object === id && series.property !== 'location' && !all.includes(series.property))
      all.push(series.property);
  const first = ['state', 'quantity'];
  return [...first.filter((key) => all.includes(key)), ...all.filter((key) => !first.includes(key))];
}
/* The values a property is known to take: from its State Library, then from the run and the Changes. */
function valuesOf(model, object, property) {
  const library = property === 'state' && model.sim.state_libraries?.[model.byId.get(object)?.state_library];
  const seen = (model.series.get(object + SEPARATOR + property)?.points || []).map((point) => point.value);
  return {
    fixed: Boolean(library),
    all: [
      ...new Set([
        ...(library ? (library.states || []).map((state) => state?.id ?? state) : []),
        ...seen,
        valueNow(model, object, property)
      ])
    ].filter((value) => typeof value === 'string' && value)
  };
}
/* What this value has to be: a place, a number, yes or no, one of a library's states, or text. */
function typeOf(model, draft) {
  if (draft.property === 'location') return 'place';
  if (draft.how !== 'set') return 'number';
  if (draft.property === OTHER) return 'any';
  const now = valueNow(model, draft.target, draft.property);
  return typeof now === 'boolean' ? 'yes' : typeof now === 'number' ? 'number' : now == null ? 'any' : 'text';
}
/* Where a new change begins: something this task could use up or make, before the person who does it. */
function firstDraft(model, task) {
  const has = (key) => (object) => typeof object.properties?.[key] === 'number';
  const target =
    model.objects.find((object) => object.type !== 'actor' && has('quantity')(object)) ||
    model.objects.find((object) => object.id !== task.performerId) ||
    model.objects[0];
  return { when: 'completion', target: target.id, property: '', how: 'set', value: '', name: '' };
}
const draftOf = (item) => ({
  when: whenOf(item),
  target: item.target,
  property: item.property,
  how: item.kind === 'change' ? (item.value < 0 ? 'down' : 'up') : 'set',
  value: item.kind === 'change' ? Math.abs(item.value) : item.value,
  name: ''
});
/* The change that the form describes, or { wrong: [field, reason] }. */
function changeFrom(model, draft) {
  const type = typeOf(model, draft);
  const property = draft.property === OTHER ? slug(draft.name) : draft.property;
  if (!property) return { wrong: ['name', 'Name the property that changes.'] };
  const text = String(draft.value).trim();
  let value = draft.value;
  if (type === 'place' && !text) return { wrong: ['value', 'Choose where it goes.'] };
  if (type === 'number') {
    value = text === '' ? NaN : Number(text);
    if (!Number.isFinite(value)) return { wrong: ['value', 'Enter a number.'] };
    if (draft.how !== 'set' && !(value > 0)) return { wrong: ['value', 'Enter a number above 0.'] };
    if (draft.how === 'down') value = -value;
  } else if (type === 'yes') value = String(draft.value) === 'true';
  else if (type === 'any' || type === 'text') {
    if (!text) return { wrong: ['value', 'Say what it becomes.'] };
    /* A value that was not typed here, such as a list, goes back as it was. */
    if (typeof draft.value === 'string')
      value = type === 'any' && Number.isFinite(Number(text)) ? Number(text) : text;
  }
  return {
    kind: property === 'location' ? 'move' : draft.how === 'set' ? 'set' : 'change',
    target: draft.target,
    property,
    value,
    held: draft.when === 'during',
    phase: draft.when === 'completion' ? 'completion' : 'start'
  };
}
const sayAll = (model, task, draft) => {
  const made = changeFrom(model, draft);
  if (made.wrong) return '';
  const lead = {
    start: `When ${task.name} starts`,
    during: `While ${task.name} runs`,
    completion: `When ${task.name} finishes`
  };
  return `${lead[draft.when]}, ${model.nameOf(made.target)} ${does(model, made)}.`;
};
function form(model, task, draft) {
  const list = propertiesOf(model, draft.target);
  if (
    !draft.property ||
    (draft.property !== OTHER && draft.property !== 'location' && !list.includes(draft.property))
  )
    if (draft.keep !== draft.property) {
      draft.property = list.includes('quantity') ? 'quantity' : list[0] || OTHER;
      draft.how = typeof valueNow(model, draft.target, draft.property) === 'number' ? 'down' : 'set';
      draft.value = '';
    }
  const counts = typeof valueNow(model, draft.target, draft.property) === 'number' || draft.how !== 'set';
  const type = typeOf(model, draft);
  const known = valuesOf(model, draft.target, draft.property);
  const extra = (options, value) =>
    value === '' || options.some(([id]) => String(id) === String(value))
      ? options
      : [...options, [value, show(value)]];
  const label =
    { place: 'Where to', number: draft.how === 'set' ? 'New value' : 'By how much' }[type] || 'New value';
  return html`${group('When', pick('When', WHEN, draft.when, 'when', 'wide'))}
    <div class="two">
      ${field(
        'What changes',
        select(null, [...model.byId.values()].map(byName), draft.target, { name: 'target' })
      )}${field(
        'Property',
        select(
          null,
          [
            ...extra(
              list.map((key) => [key, prop(key).name]),
              [OTHER, 'location'].includes(draft.property) ? '' : draft.property
            ),
            ['location', 'Location'],
            [OTHER, 'Another property…']
          ],
          draft.property,
          { name: 'property' }
        )
      )}
    </div>
    ${
      draft.property === OTHER
        ? field(
            'Name of the property',
            input(null, draft.name, { name: 'name', max: 80, placeholder: 'For example, Temperature' })
          )
        : ''
    }
    <div class="two">
      ${field(
        'How',
        select(
          null,
          type === 'place'
            ? [['set', 'Moves to']]
            : [
                ['set', 'Becomes'],
                ...(counts
                  ? [
                      ['up', 'Goes up by'],
                      ['down', 'Goes down by']
                    ]
                  : [])
              ],
          draft.how,
          { name: 'how', disabled: type === 'place' || !counts }
        )
      )}${field(
        label,
        type === 'place'
          ? select(
              null,
              [['', 'Choose a location'], ...extra(model.locations.map(byName), draft.value)],
              draft.value,
              {
                name: 'value'
              }
            )
          : type === 'yes'
            ? select(
                null,
                [
                  ['true', 'Yes'],
                  ['false', 'No']
                ],
                String(draft.value === '' ? true : draft.value),
                { name: 'value' }
              )
            : type === 'text' && known.fixed
              ? select(
                  null,
                  extra(
                    known.all.map((state) => [state, show(state)]),
                    draft.value
                  ),
                  draft.value,
                  { name: 'value' }
                )
              : input(null, typeof draft.value === 'object' ? JSON.stringify(draft.value) : draft.value, {
                  name: 'value',
                  number: type === 'number',
                  unit: type === 'number' ? unitOf(model, draft) : '',
                  choices: type === 'number' ? null : known.all,
                  placeholder: type === 'number' ? '' : known.all[0] ? `For example, ${known.all[0]}` : ''
                })
      )}
    </div>
    <p class="result-line" role="status" data-say>${sayAll(model, task, draft)}</p>`;
}
/* Writes a new source, but only when the package says that no other task changes with it. */
function write(taskId, next) {
  const { effects } = reading();
  if (!onlyTask(effects, readingOf(next).effects, taskId))
    throw new Error(
      'Studio cannot make this change without disturbing the code around it. Select “Edit code” and make it there.'
    );
  change({ changes: next }, { flash: true });
  recompute();
  render();
}
/* A source that does not load has no effects to compare with, so nothing is asked for. */
async function loads() {
  if (reading().effects) return true;
  if (
    await confirm({
      title: 'Fix the Changes source first',
      text: 'It does not load, so Studio cannot add to it safely. The run ignores every change until it does.',
      yes: 'Open Changes',
      danger: false
    })
  )
    openAt('changes', 0, { editor: true });
  return false;
}
async function changeForm(index) {
  const model = studio.model;
  const task = model?.taskById.get(studio.selection?.id);
  if (!task || !(await loads())) return;
  if (!model.objects.length) return toast('Add an object first: a change is always to something.');
  const item = index == null ? null : changesOf(task.id).items[+index];
  if (index != null && (!item || item.custom)) return;
  const draft = item ? { ...draftOf(item), keep: item.property } : firstDraft(model, task);
  const again = (handle, focus) => {
    handle.update(form(model, task, draft));
    if (focus) $(`[name="${focus}"]`, handle.form)?.focus();
  };
  const handle = dialog({
    title: item ? 'Edit change' : `What ${task.name} changes`,
    body: form(model, task, draft),
    foot: html`${item ? btn('drop', 'Delete', { cls: 'line start' }) : ''}${btn('dismiss', 'Cancel', {
      cls: 'line'
    })}${btn(null, item ? 'Save change' : 'Add change', { cls: 'main', type: 'submit' })}`,
    on: {
      when: (id, el) => {
        draft.when = id;
        again(handle);
        el.focus();
      },
      drop: () => {
        write(task.id, dropChange(studio.project.files.changes, reading(), item));
        handle.close();
      }
    },
    ready: ({ form: node }) => {
      node.addEventListener('input', ({ target }) => {
        if (!target.matches('input')) return;
        draft[target.name] = target.value;
        $('[data-say]', node).textContent = sayAll(model, task, draft);
      });
      node.addEventListener('change', ({ target }) => {
        if (!target.matches('select')) return;
        draft[target.name] = target.value;
        if (target.name === 'target') Object.assign(draft, { property: '', keep: null });
        if (target.name === 'property') {
          draft.keep = target.value;
          draft.value = '';
          draft.how = typeof valueNow(model, draft.target, target.value) === 'number' ? 'down' : 'set';
        }
        again(handle, target.name);
      });
    },
    submit: (data, layer) => {
      if (data.has('value')) {
        const text = data.get('value');
        if (typeof draft.value !== 'object' || JSON.stringify(draft.value) !== text) draft.value = text;
      }
      const made = changeFrom(model, draft);
      if (made.wrong) return layer.wrong(...made.wrong);
      const text = studio.project.files.changes;
      write(
        task.id,
        item ? putChange(text, reading(), item, made) : addChange(text, reading(), task.id, made)
      );
      return true;
    }
  });
  if (!item) $('[name=target]', handle.form)?.focus();
}

export const acts = {
  'add-change': () => changeForm(),
  'edit-change': (index) => changeForm(index),
  'drop-change': (index) => {
    const id = studio.selection.id;
    const item = changesOf(id).items[+index];
    if (item) write(id, dropChange(studio.project.files.changes, reading(), item));
  },
  'open-change': (index) => {
    const item = changesOf(studio.selection.id).items[+index];
    if (item) openAt('changes', item.start, { focus: true });
  },
  /* From a table: the task, with its changes in sight. */
  'show-changes': (id) => {
    studio.folded = studio.folded.filter((key) => key !== 'task-changes');
    choose('task', id);
    $('#side [data-key="task-changes"]')?.scrollIntoView({ block: 'nearest' });
  }
};
