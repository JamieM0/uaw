/* Rules: everything the project is tested against, with its result, and a way to write a new one
   without knowing the language. A rule about the run becomes a Constraint. Older checks of the
   Starting State live in the project's settings and still run. */
import {
  html,
  btn,
  icon,
  dialog,
  confirm,
  field,
  group,
  input,
  area,
  select,
  menu,
  empty,
  toast,
  $
} from '../ui.js';
import { S, change, configure, recompute, render } from '../session.js';
import { KEY, isNumber, label } from '../model.js';
import { openAt } from '../source.js';
import { open as showProblem } from './problems.js';
import { TEMPLATES, fromTemplate, findFunction, readRules, setOff, writeRules } from '../custom-rules.js';
import { FILE } from '../project-store.js';
import { humanise, prop, show, slug, unique, sentence } from '../format.js';

const SEVERITY = [
  ['error', 'Error'],
  ['warning', 'Warning'],
  ['info', 'Suggestion']
];
export const tools = () => btn('add-rule', 'New rule', { icon: 'plus', cls: 'line' });
export function rules(m) {
  const own = readRules(S.project.settings);
  if (!m.constraints.length && !own.rules.length)
    return html`<div class="work">
      ${empty('What must always be true?', 'A rule is tested against every moment of the run. “Flour never runs out” or “the oven is clean by the end” are rules. When one breaks, Studio shows you the minute it happened.', html`${btn('add-rule', 'New rule', { icon: 'plus', cls: 'main' })}${btn('open-file', 'Write one in Constraints', { cls: 'line', arg: 'constraints' })}`)}
    </div>`;
  const result = (p, off) =>
    off
      ? html`<span class="result off">Off</span>`
      : p
        ? html`<button type="button" class="result bad" data-act="problem" data-arg="${p.key}">
            ${icon('problem')}<span class="link"
              >${p.time != null ? `Breaks at ${label(m, p.time)}` : 'Broken'}</span
            >
          </button>`
        : S.behind || !m.run
          ? html`<span class="result off">Not checked</span>`
          : html`<span class="result">${icon('check')}Holds</span>`;
  const row = (id, note, res, file, act, more) =>
    html`<tr data-key="${id}">
      <td title="${note}">
        <button type="button" class="rowlink" data-act="${act}" data-arg="${id}">
          <span class="cut">${sentence(note) || humanise(id)}</span>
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
        ${m.constraints.map((c) => row(c.id, c.note, result(c.problem), 'Constraints', 'open-rule', 'rule-menu'))}${own.rules.map(
          (r) =>
            row(
              r.id,
              r.description || r.name,
              result(
                S.custom.problems.find((p) => p.metric_id === r.id),
                r.off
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
const q = (v) => `'${String(v).replace(/\\/g, '\\\\').replace(/'/g, "\\'").replace(/\n/g, ' ')}'`,
  literal = (v) => (typeof v === 'string' ? q(v) : JSON.stringify(v));
const thing = (id) => S.m.nameOf(id);
function propertiesOf(id, numbers) {
  const o = S.m.byId.get(id),
    all = [...S.m.series.values()]
      .filter((s) => s.object === id && s.property !== 'location' && (!numbers || isNumber(s)))
      .map((s) => s.property);
  for (const [k, v] of Object.entries(o?.properties || {}))
    if (!all.includes(k) && (!numbers || typeof v === 'number')) all.push(k);
  return all.sort((a, b) => (b === 'state') - (a === 'state') || (b === 'quantity') - (a === 'quantity'));
}
const valuesOf = (id, p) => [
  ...new Set(
    (S.m.series.get(id + KEY + p)?.points || [])
      .map((x) => x.v)
      .concat(S.m.byId.get(id)?.properties?.[p])
      .filter((v) => v != null && typeof v !== 'object')
  )
];
const words = (r) => {
  const what = `${thing(r.object)} ${prop(r.property).name.toLowerCase()}`;
  return r.kind === 'limit'
    ? `${what} ${r.limit === 'min' ? 'never drops below' : 'never goes above'} ${show(r.value)}`
    : r.kind === 'end'
      ? `${what} is ${show(r.value)} at the end`
      : `${what} is never ${show(r.value)}`;
};
/* The Constraint as code, in the form its file already uses. */
export function constraint(id, r) {
  const at = `${q(r.object)}, ${q(r.property)}`,
    tail = `objects: [${q(r.object)}], property: ${q(r.property)}, observed: value, expected: ${r.kind === 'limit' ? `{ ${r.limit}: ${literal(r.value)} }` : r.kind === 'end' ? literal(r.value) : `{ not: ${literal(r.value)} }`}, message: ${q(`${r.message}.`)}${r.severity === 'error' ? '' : `, severity: ${q(r.severity)}`} }`;
  if (r.kind === 'write')
    return `(ctx) => {\n    // Return null while the rule holds, or an object that says what broke.\n    // For example: ctx.getAt(time, 'object_id', 'quantity') for each time in ctx.times().\n    return null;\n  }`;
  if (r.kind === 'end')
    return `(ctx) => {\n    const value = ctx.get(${at});\n    return value === ${literal(r.value)} ? null : { ${tail};\n  }`;
  const holds =
    r.kind === 'limit'
      ? `typeof value !== 'number' || value ${r.limit === 'min' ? '>=' : '<='} ${literal(r.value)}`
      : `value !== ${literal(r.value)}`;
  return `(ctx) => {\n    for (const time of ctx.times()) {\n      const value = ctx.getAt(time, ${at});\n      if (${holds}) continue;\n      return { time, ${tail};\n    }\n    return null;\n  }`;
}
function insertConstraint(source, id, note, body) {
  const comment = `// ${String(note).replace(/\s*\n\s*/g, ' ')}`,
    box = /module\.exports\s*=\s*\{/.exec(source);
  if (box) {
    const at = box.index + box[0].length,
      lead = source.slice(at).match(/^\s*?\n([ \t]+)/)?.[1] || '  ',
      text = `\n${lead}${comment}\n${lead}${q(id)}: ${body.replace(/\n/g, `\n${lead.slice(2)}`)},`;
    return {
      text: source.slice(0, at) + text + source.slice(at).replace(/^(?!\s*\n)/, '\n'),
      at: at + text.indexOf('(ctx)')
    };
  }
  const was = source.replace(/\s*$/, ''),
    text = `${was ? '\n\n' : ''}${comment}\nWorkSpec.constraint(${q(id)}, ${body.replace(/\n {2}/g, '\n')});\n`;
  return { text: was + text, at: was.length + text.indexOf('(ctx)') };
}
function newRule() {
  const m = S.m;
  if (!m) return;
  const first = m.byId.get(S.sel?.kind === 'object' ? S.sel.id : S.tracks[0]?.split(KEY)[0]) || m.objects[0],
    r = {
      group: 'run',
      kind: m.objects.length ? 'limit' : 'write',
      object: first?.id,
      property: '',
      limit: 'min',
      value: '',
      severity: 'error',
      message: '',
      template: 'timing'
    };
  const settle = () => {
    if (!r.object) return;
    const list = propertiesOf(r.object, r.kind === 'limit');
    if (!list.includes(r.property)) {
      r.property = list[0] || '';
      r.value = '';
    }
    if (r.value === '' && r.property) {
      const v = valuesOf(r.object, r.property);
      r.value = r.kind === 'limit' ? 0 : r.kind === 'end' ? (v.at(-1) ?? '') : (v[0] ?? '');
    }
  };
  const body = () => {
    settle();
    const list = r.object ? propertiesOf(r.object, r.kind === 'limit') : [],
      known = r.property ? valuesOf(r.object, r.property) : [],
      own = r.kind === 'write' || r.group === 'model';
    return html`${group(
      'What should hold',
      html`<div class="choice">
        ${KINDS.map(([id, t, hint]) => html`<label><input type="radio" name="kind" value="${id}" ${r.group === 'run' && r.kind === id ? html`checked` : ''} ${id !== 'write' && !m.objects.length ? html`disabled` : ''} /><span>${t}</span><small>${hint}</small></label>`)}<label
          ><input type="radio" name="kind" value="model" ${r.group === 'model' ? html`checked` : ''} /><span
            >The Starting State is complete</span
          ><small>A ready-made check of the project itself, before it runs.</small></label
        >
      </div>`
    )}
    ${
      r.group === 'model'
        ? field(
            'Check',
            select(
              null,
              Object.entries(TEMPLATES)
                .filter(([k]) => k !== 'custom')
                .map(([k, [t]]) => [k, t])
                .concat([['custom', TEMPLATES.custom[0]]]),
              r.template,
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
                    m.objects.map((o) => [o.id, o.name || humanise(o.id)]),
                    r.object,
                    { name: 'object' }
                  )
                )}${field('Property', select(null, list.length ? list.map((k) => [k, prop(k).name]) : [['', r.kind === 'limit' ? 'It has no numbers' : 'It has no properties']], r.property, { name: 'property', disabled: !list.length }))}
              </div>
              <div class="two">
                ${r.kind === 'limit' ? field('Limit', select(null, LIMITS, r.limit, { name: 'limit' })) : ''}${field(
                  r.kind === 'limit' ? 'Amount' : r.kind === 'end' ? 'Must be' : 'Must never be',
                  r.kind === 'limit' || !known.length || known.length > 12
                    ? input(null, r.value, {
                        name: 'value',
                        number: r.kind === 'limit',
                        unit:
                          r.kind === 'limit'
                            ? prop(r.property).unit || m.byId.get(r.object)?.properties?.unit
                            : ''
                      })
                    : select(
                        null,
                        known.map((v) => [v, show(v)]),
                        r.value,
                        { name: 'value' }
                      )
                )}
              </div>`
    }
    ${field('Name', input(null, r.message || (own ? (r.group === 'model' ? TEMPLATES[r.template][0] : '') : r.property ? words(r) : ''), { name: 'message', max: 160, placeholder: own ? 'For example, No tray is lost' : '' }), { hint: 'Shown when the rule breaks.' })}${field('When it breaks', select(null, SEVERITY, r.severity, { name: 'severity' }))}`;
  };
  dialog({
    title: 'New rule',
    body: body(),
    foot: html`${btn('dismiss', 'Cancel', { cls: 'line' })}${btn(null, 'Add rule', { cls: 'main', type: 'submit' })}`,
    ready: (d) =>
      d.form.addEventListener('change', (e) => {
        const { name, value } = e.target;
        if (name === 'kind') {
          r.group = value === 'model' ? 'model' : 'run';
          if (value !== 'model') {
            r.kind = value;
            r.value = '';
          }
        } else if (name === 'object') {
          r.object = value;
          r.value = '';
        } else if (name === 'property') {
          r.property = value;
          r.value = '';
        } else if (name === 'value') r.value = cast(value);
        else r[name] = value;
        const was = document.activeElement?.name;
        document.activeElement?.blur?.();
        d.update(body());
        $(`[name="${was}"]${was === 'kind' ? ':checked' : ''}`, d.form)?.focus();
      }),
    submit: (data, d) => {
      const message = String(data.get('message') || '')
        .trim()
        .replace(/\.$/, '');
      if (!message) {
        d.error('Give the rule a name, so people know what broke.');
        return false;
      }
      if (r.group === 'model') {
        addCustom(message, data.get('severity'), data.get('template'));
        return true;
      }
      if (r.kind !== 'write') {
        r.value = cast(data.get('value') ?? '');
        if (!r.property) {
          d.error('Choose an object that has something to test.');
          return false;
        }
        if (r.kind === 'limit' && typeof r.value !== 'number') {
          d.error('A limit needs a number.');
          return false;
        }
        if (r.value === '') {
          d.error('Say what the value must be.');
          return false;
        }
      }
      const id = unique(
          r.kind === 'write'
            ? slug(message) || 'rule'
            : `${r.object}.${r.kind === 'limit' ? r.limit : r.kind}_${slug(r.property)}`.replace(
                /[^\w.-]/g,
                '_'
              ),
          m.constraints.map((c) => c.id)
        ),
        { text, at } = insertConstraint(
          S.project.files.constraints,
          id,
          message,
          constraint(id, { ...r, message, severity: data.get('severity') })
        );
      change({ constraints: text }, { flash: true });
      recompute();
      if (r.kind === 'write') {
        openAt('constraints', at, { editor: true });
        return true;
      }
      S.screen = 'simulate';
      S.view.simulate = 'rules';
      render();
      const c = S.m?.constraints.find((x) => x.id === id);
      toast(c?.problem ? 'Added. It breaks in this run.' : 'Added. It holds for the whole run.', {
        text: 'See the code',
        run: () => openAt('constraints', c?.at ?? at, { editor: true })
      });
      return true;
    }
  });
}
const cast = (v) =>
  typeof v === 'string' && v.trim() !== '' && Number.isFinite(+v)
    ? +v
    : v === 'true'
      ? true
      : v === 'false'
        ? false
        : v;

/* ---------- Checks kept in settings ---------- */
const camel = (t) => {
  const w = slug(t).split('_');
  return `validate${w.map((x) => x.charAt(0).toUpperCase() + x.slice(1)).join('')}`;
};
function addCustom(name, severity, template) {
  const { list, code, rules: have } = readRules(S.project.settings),
    id = unique(
      `custom.${slug(name)}`,
      have.map((r) => r.id)
    ),
    fn = unique(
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
      S.project.settings,
      [...list, entry],
      `${code.trim() ? `${code.trim()}\n\n` : ''}${fromTemplate(fn, template, name)}\n`
    )
  });
  S.screen = 'simulate';
  S.view.simulate = 'rules';
  render();
  if (template === 'custom') editCustom(id);
  else toast('Added.');
}
function editCustom(id) {
  const { list, code } = readRules(S.project.settings),
    rule = list.find((r) => r?.id === id),
    fn = findFunction(code, rule.function);
  dialog({
    title: 'Edit rule',
    cls: 'wide',
    body: html`<div class="two">
        ${field('Name', input(null, rule.name || '', { name: 'name', focus: true, max: 160 }))}${field('When it breaks', select(null, SEVERITY, rule.severity === 'suggestion' ? 'info' : rule.severity, { name: 'severity' }))}
      </div>
      ${field('Description', input(null, rule.description || '', { name: 'description' }))}
      ${field('Rule logic', area(null, fn?.text || '', { name: 'code', mono: true, rows: 16 }), { hint: 'JavaScript. It reads this.simulation and reports with this.addResult. It runs by itself, without the network.' })}${field('Settings, as JSON', input(null, JSON.stringify(rule.params ?? {}), { name: 'params', mono: true }), { hint: 'The rule reads these as metric.params.' })}`,
    foot: html`${btn('dismiss', 'Cancel', { cls: 'line' })}${btn(null, 'Save rule', { cls: 'main', type: 'submit' })}`,
    submit: (data, d) => {
      let params;
      try {
        params = JSON.parse(data.get('params') || '{}');
        if (!params || typeof params !== 'object' || Array.isArray(params)) throw 0;
      } catch {
        d.error('The settings must be a JSON object, such as {"minimum": 5}.');
        return false;
      }
      const text = String(data.get('code')).trim();
      if (text && !findFunction(text, rule.function)) {
        d.error(`Keep the function name ${rule.function}, so Studio can find it.`);
        return false;
      }
      const next = {
          ...rule,
          name: String(data.get('name')).trim() || rule.name,
          description: String(data.get('description')).trim(),
          severity: data.get('severity') === 'info' ? 'suggestion' : data.get('severity'),
          params
        },
        body = fn ? code.slice(0, fn.start) + text + code.slice(fn.end) : `${code.trim()}\n\n${text}\n`;
      configure({
        settings: writeRules(
          S.project.settings,
          list.map((r) => (r === rule ? next : r)),
          body
        )
      });
      return true;
    }
  });
}
function customMenu(id, e) {
  const { list, code, rules: all } = readRules(S.project.settings),
    rule = all.find((r) => r.id === id);
  menu(e, [
    { text: 'Edit', icon: 'code', run: () => editCustom(id) },
    {
      text: rule.off ? 'Turn on' : 'Turn off',
      icon: rule.off ? 'check' : 'minus',
      run: () => configure({ settings: writeRules(S.project.settings, setOff(list, id, !rule.off), code) })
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
            S.project.settings,
            setOff(list, id, false).filter((r) => r?.id !== id),
            fn ? (code.slice(0, fn.start) + code.slice(fn.end)).replace(/\n{3,}/g, '\n\n').trim() : code
          )
        });
      }
    }
  ]);
}
const at = (id) => S.m.constraints.find((c) => c.id === id);
export const acts = {
  'add-rule': newRule,
  'open-rule': (id) => openAt('constraints', at(id)?.at ?? 0, { editor: true }),
  'edit-rule': editCustom,
  'custom-menu': customMenu,
  'open-file': (file) => openAt(file, 0, { editor: true }),
  'rule-menu': (id, e) => {
    const c = at(id);
    menu(e, [
      {
        text: `Open in ${FILE.constraints}`,
        icon: 'code',
        run: () => openAt('constraints', c.at, { editor: true })
      },
      c.problem && { text: 'Show the problem', icon: 'problem', run: () => showProblem(c.problem.key) }
    ]);
  }
};
