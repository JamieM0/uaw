/* Rules: everything the project is tested against, with its result, and a way to write a new one
   without knowing the language. A rule about the run becomes a Constraint. Older checks of the
   Starting State live in the project's settings and still run. */
import { btn, icon, field, group, input, area, select, empty } from '../ui.js';
import { studio, change, edit, configure, recompute, render, undo } from '../session.js';
import { resolve } from '../run.js';
import { addObject, item } from '../edit.js';
import { addRule, checkFor, dropRule, placeOf, putRule, ruleFrom } from '../rules-source.js';
import { SEPARATOR, label } from '../model.js';
import { openAt } from '../source.js';
import { open as showProblem } from './problems.js';
import {
  TEMPLATES,
  fromTemplate,
  findFunction,
  literal,
  readRules,
  setOff,
  writeRules
} from '../custom-rules.js';
import { humanise, prop, show, slug, unique, sentence } from '../format.js';
import { html, $ } from '../html.js';
import { dialog, confirm, menu, toast } from '../layers.js';
import { isNumber } from '../time-axis.js';
import { tracksOf } from '../tracks.js';
import { FILE } from '../project-files.js';
import { RULES, ruleStarts } from './starting-points.js';

const SEVERITY = [
  ['error', 'Error'],
  ['warning', 'Warning'],
  ['info', 'Suggestion']
];
export const tools = () => btn('add-rule', 'New rule', { icon: 'plus', cls: 'line' });
export function rules(model) {
  const own = readRules(studio.project.settings);
  if (!model.constraints.length && !own.rules.length)
    return html`<div class="work">
      ${empty(
        'What must always be true?',
        `A rule is tested against every moment of the run. When one breaks, Studio shows you the minute it happened and what caused it.${model.tasks.length ? '' : ' There is no run yet, so a rule waits for your first task.'}`,
        model.tasks.length ? '' : btn('add-task', 'Add your first task', { icon: 'plus', cls: 'line' }),
        ruleStarts()
      )}
    </div>`;
  const result = (event, off, untested) =>
    off
      ? html`<span class="result off">Off</span>`
      : untested
        ? html`<span class="result off">Not checked</span>`
        : event
          ? html`<button type="button" class="result bad" data-act="problem" data-arg="${event.key}">
              ${icon('problem')}<span class="link"
                >${event.time != null ? `Breaks at ${label(model, event.time)}` : 'Broken'}</span
              >
            </button>`
          : studio.needsCheck || !model.run
            ? html`<span class="result off">Not checked</span>`
            : html`<span class="result">${icon('check')}Holds</span>`;
  const row = (id, note, res, file, act, more) =>
    html`<tr data-key="${id}">
      <td class="whole">
        <button type="button" class="rowlink" data-act="${act}" data-arg="${id}">
          ${sentence(note) || humanise(id)}
        </button>
      </td>
      <td class="d2 soft"><code>${id}</code></td>
      <td class="d3 soft">${file}</td>
      <td>${res}</td>
      <td class="tight">
        ${btn(more, '', { icon: 'more', cls: 'icon', label: `More for ${note || id}`, arg: id, menu: true })}
      </td>
    </tr>`;
  return html`<div class="work">
    ${
      own.error
        ? html`<div class="banner bad">
            ${icon('problem')}
            <p>${own.error}</p>
          </div>`
        : ''
    }
    <table class="table">
      <caption class="sr">
        Rules and their results
      </caption>
      <colgroup>
        <col />
        <col class="c-rule d2" />
        <col class="c-result d3" />
        <col class="c-result" />
        <col class="c-more" />
      </colgroup>
      <thead>
        <tr>
          <th scope="col">Rule</th>
          <th scope="col" class="d2">ID</th>
          <th scope="col" class="d3">Kept in</th>
          <th scope="col">Result</th>
          <th scope="col"><span class="sr">More</span></th>
        </tr>
      </thead>
      <tbody>
        ${model.constraints.map((constraint) =>
          row(
            constraint.id,
            constraint.note,
            result(constraint.problem, false, model.unread.length),
            'Constraints',
            'open-rule',
            'rule-menu'
          )
        )}${own.rules.map((rule) =>
          row(
            rule.id,
            rule.description || rule.name,
            result(
              studio.ownRules.problems.find((problem) => problem.metric_id === rule.id),
              rule.off
            ),
            'Project settings',
            'edit-rule',
            'custom-menu'
          )
        )}
      </tbody>
    </table>
    <button type="button" class="addrow" data-act="add-rule">${icon('plus')}New rule</button>
  </div>`;
}

/* ---------- A new rule ---------- */
const KINDS = [
  ['limit', 'A value stays within a limit', 'For example, flour never drops below 5 kg.'],
  ['end', 'Something is true at the end', 'For example, the oven is clean when the run finishes.'],
  ['never', 'Something never happens', 'For example, the steriliser is never faulty.'],
  ['write', 'Write the check yourself', 'Studio adds an empty Constraint and opens it.']
];
const LIMITS = [
  ['min', 'At least'],
  ['max', 'At most']
];
const thing = (id) => studio.model.nameOf(id);
function propertiesOf(id, numbers) {
  const object = studio.model.byId.get(id);
  const all = [...studio.model.series.values()]
    .filter(
      (series) => series.object === id && series.property !== 'location' && (!numbers || isNumber(series))
    )
    .map((series) => series.property);
  for (const [key, value] of Object.entries(object?.properties || {}))
    if (!all.includes(key) && (!numbers || typeof value === 'number')) all.push(key);
  return all.sort((a, b) => (b === 'state') - (a === 'state') || (b === 'quantity') - (a === 'quantity'));
}
const valuesOf = (id, property) => [
  ...new Set(
    (studio.model.series.get(id + SEPARATOR + property)?.points || [])
      .map((point) => point.value)
      .concat(studio.model.byId.get(id)?.properties?.[property])
      .filter((value) => value != null && typeof value !== 'object')
  )
];
const words = (rule, name = thing(rule.object)) => {
  const what = `${name} ${prop(rule.property).name.toLowerCase()}`;
  return rule.kind === 'limit'
    ? `${what} ${rule.limit === 'min' ? 'never drops below' : 'never goes above'} ${show(rule.value)}`
    : rule.kind === 'end'
      ? `${what} is ${show(rule.value)} at the end`
      : `${what} is never ${show(rule.value)}`;
};
/* Puts a new version of the Constraints in place, once the package has loaded it. */
function put(constraints) {
  const files = studio.project.files;
  const broken = ({ model } = {}) =>
    model?.problems.some((problem) => problem.metric_id === 'constraint.compile.failed');
  if (!broken(studio) && broken(resolve({ ...files, constraints }, { seed: studio.project.seed })))
    throw new Error(
      'Studio cannot change this rule without breaking the code around it. Edit it in Constraints.'
    );
  change({ constraints }, { flash: true });
  recompute();
  render();
}
/* wanted: the kind to begin with. was: a rule to edit, as { id, rule, at }, or to begin a copy from. */
function ruleForm({ wanted, was, copy } = {}) {
  const model = studio.model;
  if (!model) return;
  const most = wanted === 'most';
  const kind = KINDS.some(([id]) => id === wanted) ? wanted : 'limit';
  const first =
    model.byId.get(
      studio.selection?.kind === 'object' ? studio.selection.id : tracksOf(model)[0]?.split(SEPARATOR)[0]
    ) ||
    (kind === 'limit' && model.objects.find((object) => propertiesOf(object.id, true).length)) ||
    model.objects[0];
  const draft = {
    group: wanted === 'model' ? 'model' : 'run',
    kind: model.objects.length ? kind : 'write',
    object: first?.id,
    property: '',
    limit: most ? 'max' : 'min',
    value: '',
    severity: 'error',
    message: '',
    template: 'timing',
    ...(was || copy)?.rule
  };
  /* A name that Studio wrote follows the rule. One that a person wrote stays. */
  if (draft.message && draft.message === words(draft)) draft.message = '';
  const kinds = was ? KINDS.filter(([id]) => id !== 'write') : KINDS;
  const settle = () => {
    if (!draft.object) return;
    const list = propertiesOf(draft.object, draft.kind === 'limit');
    if (!list.includes(draft.property)) {
      draft.property = list[0] || '';
      draft.value = '';
    }
    if (draft.value === '' && draft.property) {
      const value = valuesOf(draft.object, draft.property);
      draft.value =
        draft.kind === 'limit'
          ? most
            ? Math.max(...value.filter((x) => typeof x === 'number'), 0)
            : 0
          : draft.kind === 'end'
            ? (value.at(-1) ?? '')
            : '';
    }
  };
  const body = () => {
    settle();
    const list = draft.object ? propertiesOf(draft.object, draft.kind === 'limit') : [];
    const known = draft.property ? valuesOf(draft.object, draft.property) : [];
    const own = draft.kind === 'write' || draft.group === 'model';
    return html`${group(
      'What should hold',
      html`<div class="choice">
        ${kinds.map(
          ([id, t, hint]) =>
            html`<label
              ><input
                type="radio"
                name="kind"
                value="${id}"
                ${draft.group === 'run' && draft.kind === id ? html`checked` : ''}
                ${id !== 'write' && !model.objects.length ? html`disabled` : ''}
              /><span>${t}</span><small>${hint}</small></label
            >`
        )}${
          was
            ? ''
            : html`<label
                ><input
                  type="radio"
                  name="kind"
                  value="model"
                  ${draft.group === 'model' ? html`checked` : ''}
                /><span>The Starting State is complete</span
                ><small>A ready-made check of the project itself, before it runs.</small></label
              >`
        }
      </div>`
    )}
    ${
      draft.group === 'model'
        ? field(
            'Check',
            select(
              null,
              Object.entries(TEMPLATES)
                .filter(([key]) => key !== 'custom')
                .map(([key, [t]]) => [key, t])
                .concat([['custom', TEMPLATES.custom[0]]]),
              draft.template,
              { name: 'template' }
            )
          )
        : own
          ? ''
          : html`<div class="two">
                ${field(
                  'Object',
                  select(
                    null,
                    model.objects.map((object) => [object.id, object.name || humanise(object.id)]),
                    draft.object,
                    { name: 'object' }
                  )
                )}${field(
                  'Property',
                  select(
                    null,
                    list.length
                      ? list.map((key) => [key, prop(key).name])
                      : [['', draft.kind === 'limit' ? 'It has no numbers' : 'It has no properties']],
                    draft.property,
                    { name: 'property', disabled: !list.length }
                  )
                )}
              </div>
              <div class="two">
                ${draft.kind === 'limit' ? field('Limit', select(null, LIMITS, draft.limit, { name: 'limit' })) : ''}${field(
                  draft.kind === 'limit' ? 'Amount' : draft.kind === 'end' ? 'Must be' : 'Must never be',
                  draft.kind !== 'end' || !known.length || known.length > 12
                    ? input(null, draft.value, {
                        name: 'value',
                        placeholder: draft.kind === 'never' ? 'For example, faulty' : '',
                        number: draft.kind === 'limit',
                        unit:
                          draft.kind === 'limit'
                            ? prop(draft.property).unit || model.byId.get(draft.object)?.properties?.unit
                            : ''
                      })
                    : select(
                        null,
                        known.map((value) => [value, show(value)]),
                        draft.value,
                        { name: 'value' }
                      )
                )}
              </div>`
    }
    ${field(
      'Name',
      input(
        null,
        draft.message ||
          (own
            ? draft.group === 'model'
              ? TEMPLATES[draft.template][0]
              : ''
            : draft.property && draft.value !== ''
              ? words(draft)
              : ''),
        { name: 'message', max: 160, placeholder: own ? 'For example, No tray is lost' : '' }
      ),
      { hint: 'Shown when the rule breaks.' }
    )}${field('When it breaks', select(null, SEVERITY, draft.severity, { name: 'severity' }))}`;
  };
  const handle = dialog({
    title: was ? 'Edit rule' : 'New rule',
    body: body(),
    foot: html`${was ? btn('drop', 'Delete', { cls: 'line start' }) : ''}${btn('dismiss', 'Cancel', { cls: 'line' })}${btn(null, was ? 'Save rule' : 'Add rule', { cls: 'main', type: 'submit' })}`,
    on: {
      drop: () => {
        remove(was.id);
        handle.close();
      }
    },
    ready: (layer) =>
      layer.form.addEventListener('change', (event) => {
        const { name, value } = event.target;
        if (name === 'kind') {
          draft.group = value === 'model' ? 'model' : 'run';
          if (value !== 'model') {
            draft.kind = value;
            draft.value = '';
          }
        } else if (name === 'object') {
          draft.object = value;
          draft.value = '';
        } else if (name === 'property') {
          draft.property = value;
          draft.value = '';
        } else if (name === 'value') draft.value = cast(value);
        else draft[name] = value;
        const was = document.activeElement?.name;
        document.activeElement?.blur?.();
        layer.update(body());
        $(`[name="${was}"]${was === 'kind' ? ':checked' : ''}`, layer.form)?.focus();
      }),
    submit: (data, handle) => {
      const tests = draft.group === 'run' && draft.kind !== 'write';
      if (tests) {
        draft.value = cast(data.get('value') ?? '');
        if (!draft.property) return handle.wrong('object', 'Choose an object that has something to test.');
        if (draft.kind === 'limit' && typeof draft.value !== 'number')
          return handle.wrong('value', 'A limit needs a number.');
        if (draft.value === '')
          return handle.wrong(
            'value',
            `Say what the value must ${draft.kind === 'never' ? 'never ' : ''}be.`
          );
      }
      const message =
        String(data.get('message') || '')
          .trim()
          .replace(/\.$/, '') || (tests ? words(draft) : '');
      if (!message) return handle.wrong('message', 'Give the rule a name, so people know what broke.');
      if (draft.group === 'model') {
        addCustom(message, data.get('severity'), data.get('template'));
        return true;
      }
      if (was) {
        const check = checkFor({ ...draft, message, severity: data.get('severity') });
        put(putRule(studio.project.files.constraints, was.at, check, message, was.rule.message));
        const found = at(was.id);
        toast(found?.problem ? 'Saved. It breaks in this run.' : 'Saved. It holds for the whole run.');
        return true;
      }
      const id = unique(
        draft.kind === 'write'
          ? slug(message) || 'rule'
          : `${draft.object}.${draft.kind === 'limit' ? draft.limit : draft.kind}_${slug(draft.property)}`.replace(
              /[^\w.-]/g,
              '_'
            ),
        model.constraints.map((constraint) => constraint.id)
      );
      const { text, at: place } = addRule(
        studio.project.files.constraints,
        id,
        message,
        checkFor({ ...draft, message, severity: data.get('severity') })
      );
      put(text);
      if (draft.kind === 'write') {
        openAt('constraints', place, { editor: true });
        return true;
      }
      studio.screen = 'simulate';
      studio.view.simulate = 'rules';
      render();
      const found = studio.model?.constraints.find((x) => x.id === id);
      const said = !studio.model?.tasks.length
        ? 'Added. It is tested as soon as there is a task to run.'
        : found?.problem
          ? 'Added. It breaks in this run.'
          : 'Added. It holds for the whole run.';
      toast(said, {
        text: 'See the code',
        run: () => openAt('constraints', found?.at ?? place, { editor: true })
      });
      return true;
    }
  });
}
const cast = (value) =>
  typeof value === 'string' && value.trim() !== '' && Number.isFinite(+value)
    ? +value
    : value === 'true'
      ? true
      : value === 'false'
        ? false
        : value;

/* An example in a project with nothing to test: the thing it is about comes with it. */
function startRule(kind) {
  const { with: example } = RULES.find((start) => start.kind === kind);
  if (!example || studio.model.objects.length) return ruleForm({ wanted: kind });
  const { object, values, rule } = example;
  let made;
  edit(
    (sim) => {
      made = addObject(sim, object, studio.project.settings);
      Object.assign(item(sim, 'object', made).properties, values);
    },
    {
      flash: true,
      sources: () => {
        const message = words(rule, object.name);
        const id = `${made}.${rule.kind === 'limit' ? rule.limit : rule.kind}_${rule.property}`;
        const check = checkFor({ ...rule, object: made, message, severity: 'error' });
        return { constraints: addRule(studio.project.files.constraints, id, message, check).text };
      }
    }
  );
  toast(`Added ${object.name} and the rule. Open the rule to change it.`);
}

/* ---------- Checks kept in settings ---------- */
const camel = (text) => {
  const words = slug(text).split('_');
  return `validate${words.map((x) => x.charAt(0).toUpperCase() + x.slice(1)).join('')}`;
};
function addCustom(name, severity, template) {
  const { list, code, rules: have } = readRules(studio.project.settings);
  const id = unique(
    `custom.${slug(name)}`,
    have.map((r) => r.id)
  );
  const fn = unique(
    camel(name),
    have.map((r) => r.function)
  );
  const entry = {
    id,
    name,
    category: 'Custom',
    severity: severity === 'info' ? 'suggestion' : severity,
    source: 'custom',
    function: fn,
    description: name,
    validation_type: 'computational',
    params: {}
  };
  configure({
    settings: writeRules(
      studio.project.settings,
      [...list, entry],
      `${code.trim() ? `${code.trim()}\n\n` : ''}${fromTemplate(fn, template, name)}\n`
    )
  });
  studio.screen = 'simulate';
  studio.view.simulate = 'rules';
  render();
  if (template === 'custom') editCustom(id);
  else toast('Added.');
}
function editCustom(id) {
  const { list, code } = readRules(studio.project.settings);
  const rule = list.find((r) => r?.id === id);
  const fn = findFunction(code, rule.function);
  dialog({
    title: 'Edit rule',
    cls: 'wide',
    body: html`<div class="two">
        ${field('Name', input(null, rule.name || '', { name: 'name', focus: true, max: 160 }))}${field(
          'When it breaks',
          select(null, SEVERITY, rule.severity === 'suggestion' ? 'info' : rule.severity, {
            name: 'severity'
          })
        )}
      </div>
      ${field('Description', input(null, rule.description || '', { name: 'description' }))}
      ${field('Rule logic', area(null, fn?.text || '', { name: 'code', mono: true, rows: 16 }), {
        hint: 'JavaScript. It reads this.simulation and reports with this.addResult. It runs by itself, without the network.'
      })}${field(
        'Settings, as JSON',
        input(null, JSON.stringify(rule.params ?? {}), { name: 'params', mono: true }),
        { hint: 'The rule reads these as metric.params.' }
      )}`,
    foot: html`${btn('dismiss', 'Cancel', { cls: 'line' })}${btn(null, 'Save rule', { cls: 'main', type: 'submit' })}`,
    submit: (data, handle) => {
      let params;
      try {
        params = JSON.parse(data.get('params') || '{}');
        if (!params || typeof params !== 'object' || Array.isArray(params)) throw 0;
      } catch {
        return handle.wrong('params', 'The settings must be a JSON object, such as {"minimum": 5}.');
      }
      const text = String(data.get('code')).trim();
      if (text && !findFunction(text, rule.function))
        return handle.wrong('code', `Keep the function name ${rule.function}, so Studio can find it.`);
      const next = {
        ...rule,
        name: String(data.get('name')).trim() || rule.name,
        description: String(data.get('description')).trim(),
        severity: data.get('severity') === 'info' ? 'suggestion' : data.get('severity'),
        params
      };
      const body = fn ? code.slice(0, fn.start) + text + code.slice(fn.end) : `${code.trim()}\n\n${text}\n`;
      configure({
        settings: writeRules(
          studio.project.settings,
          list.map((r) => (r === rule ? next : r)),
          body
        )
      });
      return true;
    }
  });
}
function copyCustom(id) {
  const { list, code, rules: have } = readRules(studio.project.settings);
  const rule = list.find((other) => other?.id === id);
  const name = `${rule.name} copy`;
  const next = {
    ...rule,
    id: unique(
      `custom.${slug(name)}`,
      have.map((other) => other.id)
    ),
    name,
    function: unique(
      camel(name),
      have.map((other) => other.function)
    )
  };
  const text = findFunction(code, rule.function)?.text;
  /* The function goes by its new name wherever it says its own. */
  const renamed = text?.replaceAll(
    new RegExp(`(?<![\\w$])${literal(rule.function)}(?![\\w$])`, 'g'),
    () => next.function
  );
  configure({
    settings: writeRules(
      studio.project.settings,
      [...list, next],
      renamed ? `${code.trim()}\n\n${renamed}\n` : code
    )
  });
  editCustom(next.id);
}
function customMenu(id, el) {
  const { list, code, rules: all } = readRules(studio.project.settings);
  const rule = all.find((r) => r.id === id);
  menu(el, [
    { text: 'Edit', icon: 'code', run: () => editCustom(id) },
    { text: 'Duplicate', icon: 'copy', run: () => copyCustom(id) },
    {
      text: rule.off ? 'Turn on' : 'Turn off',
      icon: rule.off ? 'check' : 'minus',
      run: () =>
        configure({ settings: writeRules(studio.project.settings, setOff(list, id, !rule.off), code) })
    },
    '-',
    {
      text: 'Delete',
      icon: 'trash',
      run: async () => {
        if (
          !(await confirm({
            title: `Delete “${rule.name}”?`,
            text: 'This removes the rule and its code from the project.',
            yes: 'Delete rule'
          }))
        )
          return;
        const fn = findFunction(code, rule.function);
        configure({
          settings: writeRules(
            studio.project.settings,
            setOff(list, id, false).filter((r) => r?.id !== id),
            fn ? (code.slice(0, fn.start) + code.slice(fn.end)).replace(/\n{3,}/g, '\n\n').trim() : code
          )
        });
      }
    }
  ]);
}
/* ---------- One rule in Constraints ---------- */
const at = (id) => studio.model?.constraints.find((constraint) => constraint.id === id);
const openCode = (constraint) => openAt('constraints', constraint?.at ?? 0, { editor: true });
/* The rule as the form knows it, or null when it is code of its own. */
function known(id) {
  const constraint = at(id);
  const source = studio.project.files.constraints;
  const place = constraint && placeOf(source, constraint.at);
  const rule = place && ruleFrom(source.slice(place.from, place.to));
  return rule && studio.model.byId.has(rule.object) ? { id, at: constraint.at, rule } : null;
}
function editRule(id) {
  const was = known(id);
  if (was) ruleForm({ was });
  else openCode(at(id));
}
/* A rule from the form begins a new one there. Other code is copied, and opens for its author. */
function duplicate(id) {
  const copy = known(id);
  if (copy) return ruleForm({ copy: { rule: { ...copy.rule, message: '' } } });
  const source = studio.project.files.constraints;
  const constraint = at(id);
  const place = placeOf(source, constraint.at);
  const taken = studio.model.constraints.map((other) => other.id);
  const { text, at: from } = addRule(
    source,
    unique(id, taken),
    `${constraint.note || humanise(id)} (copy)`,
    source.slice(place.from, place.to)
  );
  put(text);
  openAt('constraints', from, { editor: true });
}
function remove(id) {
  const constraint = at(id);
  put(dropRule(studio.project.files.constraints, constraint.at));
  toast(`Deleted “${sentence(constraint.note) || humanise(id)}”.`, { text: 'Undo', run: undo });
}
export const acts = {
  'add-rule': () => ruleForm(),
  'start-rule': startRule,
  'open-rule': editRule,
  'edit-rule': editCustom,
  'custom-menu': customMenu,
  'open-file': (file) => openAt(file, 0, { editor: true }),
  'rule-menu': (id, el) => {
    const constraint = at(id);
    const plain = known(id);
    menu(
      el,
      [
        plain
          ? { text: 'Edit', icon: 'text', run: () => editRule(id) }
          : { text: 'Edit code', icon: 'code', run: () => openCode(constraint) },
        { text: 'Duplicate', icon: 'copy', run: attempt(() => duplicate(id)) },
        plain && { text: `Open in ${FILE.constraints}`, icon: 'code', run: () => openCode(constraint) },
        constraint.problem && {
          text: 'Show the problem',
          icon: 'problem',
          run: () => showProblem(constraint.problem.key)
        },
        '-',
        { text: 'Delete', icon: 'trash', run: attempt(() => remove(id)) }
      ].filter(Boolean)
    );
  }
};
/* Outside a form, what went wrong is a message. */
const attempt = (run) => () => {
  try {
    run();
  } catch (error) {
    toast(error.message);
  }
};
