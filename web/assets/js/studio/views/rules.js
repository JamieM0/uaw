/* Rules: everything the project is tested against, with its result, and a way to write a new one
   without knowing the language. A rule about the run becomes a Constraint. Older checks of the
   Starting State live in the project's settings and still run. */
import { btn, icon, field, group, input, area, select, empty } from '../ui.js';
import { studio, change, configure, recompute, render } from '../session.js';
import { SEPARATOR, label } from '../model.js';
import { openAt } from '../source.js';
import { open as showProblem } from './problems.js';
import { TEMPLATES, fromTemplate, findFunction, readRules, setOff, writeRules } from '../custom-rules.js';
import { humanise, prop, show, slug, unique, sentence } from '../format.js';
import { html, $ } from '../html.js';
import { dialog, confirm, menu, toast } from '../layers.js';
import { isNumber } from '../time-axis.js';
import { FILE } from '../project-files.js';
import { ruleStarts, workStarts } from './starting-points.js';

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
        `A rule is tested against every moment of the run. When one breaks, Studio shows you the minute it happened and what caused it.${model.tasks.length ? '' : ' First, add some work, so that there is a run to test.'}`,
        btn('open-file', 'Write one in Constraints', { icon: 'code', cls: 'line', arg: 'constraints' }),
        model.tasks.length ? ruleStarts() : workStarts()
      )}
    </div>`;
  const result = (event, off) =>
    off
      ? html`<span class="result off">Off</span>`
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
      <td class="opt soft"><code>${id}</code></td>
      <td class="opt fold soft">${file}</td>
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
        <col class="c-rule opt" />
        <col class="c-result opt fold" />
        <col class="c-result" />
        <col class="c-more" />
      </colgroup>
      <thead>
        <tr>
          <th scope="col">Rule</th>
          <th scope="col" class="opt">ID</th>
          <th scope="col" class="opt fold">Kept in</th>
          <th scope="col">Result</th>
          <th scope="col"><span class="sr">More</span></th>
        </tr>
      </thead>
      <tbody>
        ${model.constraints.map((constraint) =>
          row(
            constraint.id,
            constraint.note,
            result(constraint.problem),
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
const quoted = (value) =>
  `'${String(value).replace(/\\/g, '\\\\').replace(/'/g, "\\'").replace(/\n/g, ' ')}'`;
const literal = (value) => (typeof value === 'string' ? quoted(value) : JSON.stringify(value));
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
const words = (rule) => {
  const what = `${thing(rule.object)} ${prop(rule.property).name.toLowerCase()}`;
  return rule.kind === 'limit'
    ? `${what} ${rule.limit === 'min' ? 'never drops below' : 'never goes above'} ${show(rule.value)}`
    : rule.kind === 'end'
      ? `${what} is ${show(rule.value)} at the end`
      : `${what} is never ${show(rule.value)}`;
};
/* The Constraint as code, in the form its file already uses. */
export function constraint(id, rule) {
  const at = `${quoted(rule.object)}, ${quoted(rule.property)}`;
  const tail = `objects: [${quoted(rule.object)}], property: ${quoted(rule.property)}, observed: value, expected: ${rule.kind === 'limit' ? `{ ${rule.limit}: ${literal(rule.value)} }` : rule.kind === 'end' ? literal(rule.value) : `{ not: ${literal(rule.value)} }`}, message: ${quoted(`${rule.message}.`)}${rule.severity === 'error' ? '' : `, severity: ${quoted(rule.severity)}`} }`;
  if (rule.kind === 'write')
    return `(ctx) => {\n    // Return null while the rule holds, or an object that says what broke.\n    // For example: ctx.getAt(time, 'object_id', 'quantity') for each time in ctx.times().\n    return null;\n  }`;
  if (rule.kind === 'end')
    return `(ctx) => {\n    const value = ctx.get(${at});\n    return value === ${literal(rule.value)} ? null : { ${tail};\n  }`;
  const holds =
    rule.kind === 'limit'
      ? `typeof value !== 'number' || value ${rule.limit === 'min' ? '>=' : '<='} ${literal(rule.value)}`
      : `value !== ${literal(rule.value)}`;
  return `(ctx) => {\n    for (const time of ctx.times()) {\n      const value = ctx.getAt(time, ${at});\n      if (${holds}) continue;\n      return { time, ${tail};\n    }\n    return null;\n  }`;
}
function insertConstraint(source, id, note, body) {
  const comment = `// ${String(note).replace(/\s*\n\s*/g, ' ')}`;
  const opening = /module\.exports\s*=\s*\{/.exec(source);
  if (opening) {
    const at = opening.index + opening[0].length;
    const lead = source.slice(at).match(/^\s*?\n([ \t]+)/)?.[1] || '  ';
    const text = `\n${lead}${comment}\n${lead}${quoted(id)}: ${body.replace(/\n/g, `\n${lead.slice(2)}`)},`;
    return {
      text: source.slice(0, at) + text + source.slice(at).replace(/^(?!\s*\n)/, '\n'),
      at: at + text.indexOf('(ctx)')
    };
  }
  const was = source.replace(/\s*$/, '');
  const text = `${was ? '\n\n' : ''}${comment}\nWorkSpec.constraint(${quoted(id)}, ${body.replace(/\n {2}/g, '\n')});\n`;
  return { text: was + text, at: was.length + text.indexOf('(ctx)') };
}
function newRule(wanted) {
  const model = studio.model;
  if (!model) return;
  const kind = KINDS.some(([id]) => id === wanted) ? wanted : 'limit';
  const first =
    model.byId.get(
      studio.selection?.kind === 'object' ? studio.selection.id : studio.tracks[0]?.split(SEPARATOR)[0]
    ) ||
    (kind === 'limit' && model.objects.find((object) => propertiesOf(object.id, true).length)) ||
    model.objects[0];
  const draft = {
    group: 'run',
    kind: model.objects.length ? kind : 'write',
    object: first?.id,
    property: '',
    limit: 'min',
    value: '',
    severity: 'error',
    message: '',
    template: 'timing'
  };
  const settle = () => {
    if (!draft.object) return;
    const list = propertiesOf(draft.object, draft.kind === 'limit');
    if (!list.includes(draft.property)) {
      draft.property = list[0] || '';
      draft.value = '';
    }
    if (draft.value === '' && draft.property) {
      const value = valuesOf(draft.object, draft.property);
      draft.value = draft.kind === 'limit' ? 0 : draft.kind === 'end' ? (value.at(-1) ?? '') : '';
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
        ${KINDS.map(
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
        )}<label
          ><input
            type="radio"
            name="kind"
            value="model"
            ${draft.group === 'model' ? html`checked` : ''}
          /><span>The Starting State is complete</span
          ><small>A ready-made check of the project itself, before it runs.</small></label
        >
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
  dialog({
    title: 'New rule',
    body: body(),
    foot: html`${btn('dismiss', 'Cancel', { cls: 'line' })}${btn(null, 'Add rule', { cls: 'main', type: 'submit' })}`,
    ready: (handle) =>
      handle.form.addEventListener('change', (event) => {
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
        handle.update(body());
        $(`[name="${was}"]${was === 'kind' ? ':checked' : ''}`, handle.form)?.focus();
      }),
    submit: (data, handle) => {
      const tests = draft.group === 'run' && draft.kind !== 'write';
      if (tests) {
        draft.value = cast(data.get('value') ?? '');
        if (!draft.property) {
          handle.error('Choose an object that has something to test.');
          return false;
        }
        if (draft.kind === 'limit' && typeof draft.value !== 'number') {
          handle.error('A limit needs a number.');
          return false;
        }
        if (draft.value === '') {
          handle.error(`Say what the value must ${draft.kind === 'never' ? 'never ' : ''}be.`);
          return false;
        }
      }
      const message =
        String(data.get('message') || '')
          .trim()
          .replace(/\.$/, '') || (tests ? words(draft) : '');
      if (!message) {
        handle.error('Give the rule a name, so people know what broke.');
        return false;
      }
      if (draft.group === 'model') {
        addCustom(message, data.get('severity'), data.get('template'));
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
      const { text, at } = insertConstraint(
        studio.project.files.constraints,
        id,
        message,
        constraint(id, { ...draft, message, severity: data.get('severity') })
      );
      change({ constraints: text }, { flash: true });
      recompute();
      if (draft.kind === 'write') {
        openAt('constraints', at, { editor: true });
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
        run: () => openAt('constraints', found?.at ?? at, { editor: true })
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
        handle.error('The settings must be a JSON object, such as {"minimum": 5}.');
        return false;
      }
      const text = String(data.get('code')).trim();
      if (text && !findFunction(text, rule.function)) {
        handle.error(`Keep the function name ${rule.function}, so Studio can find it.`);
        return false;
      }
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
function customMenu(id, el) {
  const { list, code, rules: all } = readRules(studio.project.settings);
  const rule = all.find((r) => r.id === id);
  menu(el, [
    { text: 'Edit', icon: 'code', run: () => editCustom(id) },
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
const at = (id) => studio.model.constraints.find((constraint) => constraint.id === id);
export const acts = {
  'add-rule': newRule,
  'open-rule': (id) => openAt('constraints', at(id)?.at ?? 0, { editor: true }),
  'edit-rule': editCustom,
  'custom-menu': customMenu,
  'open-file': (file) => openAt(file, 0, { editor: true }),
  'rule-menu': (id, el) => {
    const constraint = at(id);
    menu(el, [
      {
        text: `Open in ${FILE.constraints}`,
        icon: 'code',
        run: () => openAt('constraints', constraint.at, { editor: true })
      },
      constraint.problem && {
        text: 'Show the problem',
        icon: 'problem',
        run: () => showProblem(constraint.problem.key)
      }
    ]);
  }
};
