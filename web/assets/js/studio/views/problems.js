/* Problems: what is wrong, when it starts, the values that show it, and the way to its source. */
import { html, btn, icon, select, empty } from '../ui.js';
import { S, change, problems as all, recompute, render, select as choose } from '../session.js';
import { pause, setTime } from '../clock.js';
import { KEY, axis, domain, label } from '../model.js';
import { ring, ticksOf, tickText, track, token } from '../parts.js';
import { correct, openProblem } from '../source.js';
import { readRules } from '../custom-rules.js';
import { humanise, plural, prop, sentence, show, showAs } from '../format.js';

const LAYER = {
  document: 'start',
  source: 'changes',
  changes: 'changes',
  generator: 'generator',
  runtime: 'run',
  constraint: 'constraints',
  custom: 'custom'
};
export const origin = (p) =>
  /^changes\.|^\/changes/.test(p.metric_id + p.instance)
    ? 'changes'
    : /^generator\./.test(p.metric_id)
      ? 'generator'
      : p.scope === 'custom'
        ? 'custom'
        : /constraint/.test(p.scope + p.metric_id)
          ? 'constraints'
          : LAYER[p.provenance?.layer] || 'start';
const FROM = [
  ['all', 'From anywhere'],
  ['start', 'Starting State'],
  ['changes', 'Changes'],
  ['generator', 'Generator'],
  ['constraints', 'Constraints'],
  ['run', 'The run'],
  ['custom', 'Custom rules']
];
const WHERE = {
  start: 'in the Starting State',
  changes: 'in Changes',
  generator: 'in the Generator',
  constraints: 'in Constraints',
  run: 'during the run',
  custom: 'from a custom rule'
};
const mark = (p) =>
  icon(
    p.severity === 'info' ? 'info' : 'problem',
    p.severity === 'warning' ? 'warn' : p.severity === 'info' ? 'fine' : ''
  );
const passes = (m) => [
  ...m.constraints.filter((c) => !c.problem).map((c) => ({ id: c.id, note: c.note, from: 'constraints' })),
  ...readRules(S.project.settings)
    .rules.filter((r) => S.custom.passed.includes(r.id))
    .map((r) => ({ id: r.id, note: r.description || r.name, from: 'custom' }))
];

export function problems(m, width) {
  const list = all();
  const n = (s) => list.filter((p) => p.severity === s).length;
  const good = passes(m);
  const kinds = [
    ['all', `All problems (${n('error') + n('warning')})`],
    ['error', `Errors (${n('error')})`],
    ['warning', `Warnings (${n('warning')})`],
    ['info', `Suggestions (${n('info')})`],
    ['passed', `Passed (${good.length})`]
  ];
  const passed = S.kind === 'passed';
  const shown = passed
    ? good.filter((g) => S.from === 'all' || g.from === S.from)
    : list.filter(
        (p) =>
          (S.kind === 'all' ? p.severity !== 'info' : p.severity === S.kind) &&
          (S.from === 'all' || origin(p) === S.from)
      );
  const now = passed ? null : shown.find((p) => p.key === S.problem) || shown[0];
  if (!list.length && !passed)
    return html`<div class="work">
      ${empty('Nothing is broken', m.constraints.length ? `Studio read the project, ran it, and tested ${plural(m.constraints.length, 'constraint')} against every moment of it.` : 'Studio read the project and ran it. Add a rule and it is tested against every moment of the run.', html`${btn('add-rule', 'New rule', { cls: 'main', icon: 'plus' })}${m.constraints.length ? btn('view-simulate', 'See what was tested', { cls: 'line', arg: 'rules' }) : ''}`)}
    </div>`;
  return html`<div class="probs">
    <div class="plist">
      <div class="filter two">
        ${select('problem-kind', kinds, S.kind, { label: 'Which results' })}${select('problem-from', FROM, S.from, { label: 'Where they come from' })}
      </div>
      ${!shown.length ? html`<p class="soft none">Nothing here with these filters. ${btn('all-problems', 'Show all problems', { cls: 'link' })}</p>` : passed ? shown.map((g) => html`<button type="button" class="pitem" data-act="open-pass" data-arg="${g.id}">${icon('check', 'fine')}<b>${g.note || humanise(g.id)}</b><span></span><small>${g.id}</small></button>`) : folded(shown, now).map((p) => (p.fold ? html`<button type="button" class="pitem fold" data-key="fold-${p.fold}" data-act="unfold" data-arg="${p.fold}">${icon('down')}<b>${p.many} more like this</b></button>` : html`<button type="button" class="pitem" data-key="${p.key}" data-act="problem" data-arg="${p.key}" aria-current="${String(p === now)}">${mark(p)}<b>${p.said}</b><time>${p.time != null ? label(m, p.time) : ''}</time><small>${sentence(WHERE[origin(p)])}${p.times.length > 1 ? `, ${p.times.length} times` : ''}</small></button>`))}
    </div>
    <div class="pdet">${now ? detail(m, now, width) : ''}</div>
  </div>`;
}
/* One cause often stops many tasks. The first few say so, and the rest stay folded away. */
const open_ = new Set();
function folded(list, now) {
  const out = [];
  const same = new Map();
  for (const p of list) {
    const k = p.time == null ? p.metric_id : p.key;
    if (!same.has(k)) same.set(k, []);
    same.get(k).push(p);
  }
  const shown = new Set();
  for (const p of list) {
    const k = p.time == null ? p.metric_id : p.key;
    const all = same.get(k);
    if (all.length < 6 || open_.has(k)) {
      out.push(p);
      continue;
    }
    if (shown.has(k)) continue;
    shown.add(k);
    const first = all.slice(0, 3);
    if (all.includes(now) && !first.includes(now)) first.push(now);
    out.push(...first, { fold: k, many: all.length - first.length });
  }
  return out;
}
const bound = (v) => {
  const k = v && typeof v === 'object' && Object.keys(v);
  return k?.length === 1 && /^(min|max|not)$/.test(k[0]) ? k[0] : '';
};
/* A number named only as a bound or an amount is in the unit of the property. Any other name says its own unit, or has none. */
const OWN = /^(min|max|value|amount|quantity|actual|limit|from|to)$/;
const value = (id, v, unit = '') =>
  bound(v)
    ? html`<strong
        >${{ min: 'At least', max: 'At most', not: 'Anything but' }[bound(v)]}
        ${showAs(id || '', v[bound(v)])}${unit ? ` ${unit}` : ''}</strong
      >`
    : v && typeof v === 'object'
      ? html`<dl class="facts">
          ${Object.entries(v)
            .slice(0, 14)
            .map(
              ([k, x]) =>
                html`<dt>
                    ${{ min: 'At least', max: 'At most' }[k] || (typeof x === 'number' ? prop(k).name : humanise(k))}
                  </dt>
                  <dd>
                    ${typeof x !== 'number' ? show(x) : OWN.test(k) ? `${showAs(id || '', x)}${unit ? ` ${unit}` : ''}` : showAs(k, x)}
                  </dd>`
            )}
        </dl>`
      : html`<strong>${showAs(id || '', v)}${unit && typeof v === 'number' ? ` ${unit}` : ''}</strong>`;
function detail(m, p, width) {
  const v = p.violation;
  const fix = correct(p);
  const objects = (p.objects || []).filter((id) => m.byId.has(id));
  const task = m.taskById.get(p.context?.task_id);
  const at = p.times.length > 1 ? moments(m, p) : [];
  const unit = v?.property === 'quantity' ? m.byId.get(objects[0])?.properties?.unit : '';
  const tidy = (p.suggestions || []).filter((s) => typeof s === 'string');
  const id = v?.property || p.context?.property;
  const tracks = objects
    .map((o) => m.series.get(`${o}${KEY}${id}`))
    .filter(Boolean)
    .slice(0, 6);
  const rule = m.constraints.find((c) => c.id === p.metric_id);
  return html`<h2>${p.said}</h2>
    <p class="by">
      ${rule?.note && same(rule.note) !== same(p.said) ? `${sentence(rule.note).replace(/\.$/, '')}. ` : ''}Found
      ${WHERE[origin(p)]} by
      <b>${p.metric_id}</b
      >${p.time != null ? html`, ${p.times.length > 1 ? 'first ' : ''}at <b>${label(m, p.time)}</b>` : ''}.
    </p>
    <div class="acts">
      ${fix ? btn('apply-fix', `Start it at ${typeof p.context.suggested_start === 'string' ? p.context.suggested_start : p.context.suggested_start.time}`, { cls: 'main', arg: p.key }) : ''}${p.time != null ? btn('go-problem', `Go to ${label(m, moment(m, p))}`, { cls: fix ? 'line' : 'main', icon: 'clock', arg: p.key }) : ''}${btn('open-problem', p.scope === 'custom' ? 'Open the rule' : 'Open the source', { cls: fix || p.time != null ? 'line' : 'main', icon: 'code', arg: p.key })}${task ? btn('open-task', task.name, { cls: 'line', icon: 'task', arg: task.id }) : ''}${objects.slice(0, 3).map((o) => btn('open-object', m.nameOf(o), { cls: 'line', icon: m.byId.get(o)?.type, arg: o }))}
    </div>
    ${
      v && (v.observed !== undefined || v.expected !== undefined)
        ? html`<div class="versus">
            <div class="got">
              <h4>What happened</h4>
              ${value(id, v.observed, unit)}
            </div>
            <div>
              <h4>What the rule expects</h4>
              ${value(id, v.expected, unit)}
            </div>
          </div>`
        : ''
    }
    ${tracks.length ? evidence(m, p, tracks, width) : ''}
    ${
      at.length
        ? html`<h3>Every time it happens</h3>
            <div class="tokens">
              ${at.slice(0, 40).map((t) => btn('go-time', label(m, t), { cls: 'line', arg: t }))}${at.length > 40 ? html`<p class="soft">and ${at.length - 40} more</p>` : ''}
            </div>`
        : ''
    }
    ${
      task && !task.ok && task.all.length + task.any.length
        ? html`<h3>What it waits for</h3>
            <ul class="list">
              ${[...task.all, ...task.any].map((id) => {
                const w = m.taskById.get(id);
                return html`<li>
                  ${w ? html`<button type="button" class="entry" data-act="open-task" data-arg="${id}">${ring(w, S.t)}<span>${w.name}</span><span class="t">${w.ok ? `ends ${label(m, w.end)}` : 'has no time either'}</span></button>` : html`<span class="bad">${id} does not exist</span>`}
                </li>`;
              })}
            </ul>`
        : ''
    }
    ${
      idle(p)
        ? html`<h3>What you can do</h3>
            <p>
              The Generator has no code, only comments, but it still runs for every minute. Empty the file and
              the run can finish.
            </p>
            <div class="acts">${btn('empty-generator', 'Empty the Generator', { cls: 'main' })}</div>`
        : ''
    }
    ${
      tidy.length
        ? html`<h3>What you can do</h3>
            <ul class="advice">
              ${tidy.map((s) => html`<li>${s}</li>`)}
            </ul>`
        : ''
    }`;
}
/* The values the rule read, on the same clock as everything else. */
function evidence(m, p, tracks, width) {
  const [a, b] = domain(m);
  const W = Math.max(240, Math.min(width, 1328) - 368 - 64 - 224 - token('--gutter') - 2);
  const ax = axis(a, b, W);
  return html`<h3>What it read</h3>
    <div class="evidence" data-axis="${a},${b}">
      ${tracks.map(
        (s) =>
          html`<div
            class="tl-row state ${s.points.length > 6 && typeof s.points.at(-1).v === 'number' ? 'num' : ''}"
          >
            <button type="button" class="tl-label" data-act="open-object" data-arg="${s.object}">
              <span class="name"
                ><span class="cut">${m.nameOf(s.object)}</span
                ><small class="cut">${prop(s.property).name}</small></span
              >
            </button>
            <div class="tl-track" data-scrub="view" data-axis="${a},${b}">
              ${track(m, s, ax, S.t, W, s.property === 'location' ? (x) => (x ? m.place(x) : 'nowhere') : show)}
            </div>
          </div>`
      )}
      <div class="ticks" aria-hidden="true">
        ${ticksOf(m, ax).map((t) => html`<span style="left:${ax.x(t)}%">${tickText(m, ax, t)}</span>`)}
      </div>
      <div class="over" aria-hidden="true">
        ${p.times.slice(0, 60).map((t) => html`<i style="left:${ax.x(t)}%"></i>`)}<i class="head-line"></i>
      </div>
    </div>`;
}
const same = (s) => String(s).toLowerCase().replace(/\W+/g, ' ').trim();
/* A Generator can fail before the first task, where the clock does not go. */
const moments = (m, p) => p.times.filter((t) => t >= m.t0 - 1e-6);
const moment = (m, p) => moments(m, p)[0] ?? p.time;
const idle = (p) =>
  p.metric_id === 'runtime.execution.event_limit' &&
  S.project.files.generator.trim() &&
  !S.project.files.generator.replace(/\/\*[^]*?\*\/|\/\/.*/g, '').trim();
const find = (key) => all().find((p) => p.key === key);
/* From anywhere: show the problem and move the clock to the moment it starts. */
export function open(key) {
  const p = find(key);
  if (!p) return;
  S.problem = key;
  S.screen = 'simulate';
  S.view.simulate = 'problems';
  S.sel = null;
  if (S.kind !== 'all' && S.kind !== p.severity) S.kind = p.severity === 'info' ? 'info' : 'all';
  if (S.from !== 'all' && origin(p) !== S.from) S.from = 'all';
  pause();
  if (p.time != null && S.m) return setTime(moment(S.m, p), { force: true });
  return render();
}
export const acts = {
  problem: open,
  'open-problem': (key) => openProblem(find(key)),
  'all-problems': () => {
    S.kind = 'all';
    S.from = 'all';
    render();
  },
  'go-problem': (key) => {
    const p = find(key);
    const o = p.objects?.find((id) => S.m.byId.has(id));
    S.screen = 'simulate';
    S.view.simulate = 'timeline';
    S.sel = o
      ? { kind: 'object', id: o }
      : S.m.taskById.has(p.context?.task_id)
        ? { kind: 'task', id: p.context.task_id }
        : null;
    S.inspect = 'now';
    const k = o && `${o}${KEY}${p.violation?.property}`;
    if (k && S.m.series.has(k) && !S.tracks.includes(k)) S.tracks = [k, ...S.tracks];
    pause();
    setTime(moment(S.m, p), { force: true });
  },
  'apply-fix': (key) => {
    const text = correct(find(key));
    if (text && change({ start: text }, { flash: true })) {
      recompute();
      render();
    }
  },
  'open-task': (id) => {
    S.screen = 'simulate';
    S.view.simulate = 'timeline';
    choose('task', id);
  },
  'open-object': (id) => {
    S.screen = 'simulate';
    S.view.simulate = 'timeline';
    choose('object', id, { inspect: 'now' });
  },
  unfold: (k) => {
    open_.add(k);
    render();
  },
  'empty-generator': () => {
    if (change({ generator: '' }, { flash: true })) {
      recompute();
      render();
    }
  },
  'open-pass': (id) => {
    S.screen = 'simulate';
    S.view.simulate = 'rules';
    render();
  }
};
export const sets = {
  'problem-kind': (v) => {
    S.kind = v;
    S.problem = null;
    render();
  },
  'problem-from': (v) => {
    S.from = v;
    S.problem = null;
    render();
  }
};
