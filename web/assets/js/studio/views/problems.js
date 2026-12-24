/* Problems: what is wrong, when it starts, the values that show it, and the way to its source. */
import { btn, icon, select, empty } from '../ui.js';
import {
  studio,
  change,
  edit,
  problems as all,
  recompute,
  render,
  select as choose,
  undo
} from '../session.js';
import { dependencies, item, setDependencies } from '../edit.js';
import { toast } from '../layers.js';
import { pause, setTime } from '../clock.js';
import { BLOCKING, SEPARATOR, label } from '../model.js';
import { plot, remPixels, ring, textWidth, ticksOf, tickText, track, token } from '../parts.js';
import { openProblem } from '../source.js';
import { readRules } from '../custom-rules.js';
import { humanise, plural, prop, sentence, show, showAs } from '../format.js';
import { html } from '../html.js';
import { axis, domain, isNumber } from '../time-axis.js';
import { plotted, tracksOf } from '../tracks.js';
import { correct, suggestedStart } from '../corrections.js';
import { clashIds, waysOut } from '../clashes.js';
import { giveMenu, performersOf, performerOptions } from './performers.js';
import { ruleStarts, workStarts } from './starting-points.js';
import { causeLinks, namedCauses } from './causes.js';

const LAYER = {
  document: 'start',
  source: 'changes',
  changes: 'changes',
  generator: 'generator',
  runtime: 'run',
  constraint: 'constraints',
  custom: 'custom'
};
export const origin = (problem) =>
  /^changes\.|^\/changes/.test(problem.metric_id + problem.instance)
    ? 'changes'
    : /^generator\./.test(problem.metric_id)
      ? 'generator'
      : problem.scope === 'custom'
        ? 'custom'
        : /constraint/.test(problem.scope + problem.metric_id)
          ? 'constraints'
          : LAYER[problem.provenance?.layer] || 'start';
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
const mark = (problem) =>
  icon(
    problem.severity === 'info' ? 'info' : 'problem',
    problem.severity === 'warning' ? 'warn' : problem.severity === 'info' ? 'fine' : ''
  );
const passes = (model) => [
  ...model.constraints
    .filter((constraint) => !constraint.problem && !model.unread.length)
    .map((constraint) => ({ id: constraint.id, note: constraint.note, from: 'constraints' })),
  ...readRules(studio.project.settings)
    .rules.filter((rule) => studio.ownRules.passed.includes(rule.id))
    .map((rule) => ({ id: rule.id, note: rule.description || rule.name, from: 'custom' }))
];

export function problems(model, width) {
  const list = all();
  const countOf = (s) => list.filter((problem) => problem.severity === s && !problem.after).length;
  const good = passes(model);
  const kinds = [
    ['all', `All problems (${countOf('error') + countOf('warning')})`],
    ['error', `Errors (${countOf('error')})`],
    ['warning', `Warnings (${countOf('warning')})`],
    ['info', `Suggestions (${countOf('info')})`],
    ['passed', `Passed (${good.length})`]
  ];
  const passed = studio.problemKind === 'passed';
  const shown = passed
    ? good.filter((g) => studio.problemSource === 'all' || g.from === studio.problemSource)
    : list.filter(
        (problem) =>
          (studio.problemKind === 'all'
            ? problem.severity !== 'info'
            : problem.severity === studio.problemKind) &&
          (studio.problemSource === 'all' || origin(problem) === studio.problemSource)
      );
  const now = passed ? null : shown.find((event) => event.key === studio.problemKey) || shown[0];
  if (!list.length && !passed) return allGood(model, good);
  return html`<div class="probs">
    <div class="plist">
      <div class="filter two">
        ${select('problem-kind', kinds, studio.problemKind, { label: 'Which results' })}${select(
          'problem-from',
          FROM,
          studio.problemSource,
          { label: 'Where they come from' }
        )}
      </div>
      ${
        !shown.length
          ? html`<p class="soft none">
              Nothing here with these filters. ${btn('all-problems', 'Show all problems', { cls: 'link' })}
            </p>`
          : passed
            ? shown.map(
                (g) =>
                  html`<button type="button" class="pitem" data-act="open-pass" data-arg="${g.id}">
                    ${icon('check', 'fine')}<b>${g.note || humanise(g.id)}</b><span></span
                    ><small>${g.id}</small>
                  </button>`
              )
            : folded(shown, now).map((problem) =>
                problem.fold
                  ? html`<button
                      type="button"
                      class="pitem fold ${problem.follow ? 'under' : ''}"
                      data-key="fold-${problem.fold}"
                      data-act="unfold"
                      data-arg="${problem.fold}"
                    >
                      ${icon('down')}<b
                        >${problem.follow ? follows(problem.results) : `${problem.many} more like this`}</b
                      >
                    </button>`
                  : html`<button
                      type="button"
                      class="pitem ${problem.after && shown.includes(headOf(problem)) ? 'after' : ''}"
                      data-key="${problem.key}"
                      data-act="problem"
                      data-arg="${problem.key}"
                      aria-current="${String(problem === now)}"
                    >
                      ${mark(problem)}<b>${problem.message}</b
                      ><time>${problem.time != null ? label(model, problem.time) : ''}</time
                      ><small
                        >${
                          problem.violation && reworded(problem)
                            ? `Rule: ${problem.original.replace(/\.$/, '')}`
                            : `${problem.violation ? 'Broken rule ' : ''}${problem.violation ? WHERE[origin(problem)] : sentence(WHERE[origin(problem)])}`
                        }${untested(problem)}${
                          problem.times.length > 1 ? `, ${problem.times.length} times` : ''
                        }</small
                      >
                    </button>`
              )
      }
    </div>
    <div class="pdet">${now ? detail(model, now, width) : ''}</div>
  </div>`;
}
/* Nothing is wrong: what was tested, or a first rule when there is nothing to test yet. */
const SHOWN = 6;
function allGood(model, good) {
  if (!model.tasks.length)
    return html`<div class="work">
      ${empty(
        'Nothing to check yet',
        'Studio checks the project each time you change it. If something is wrong, it shows here with the moment it starts and the way to its source. Add some work, and there is something to check.',
        btn('add-task', 'Add your first task', { icon: 'plus', cls: 'line' }),
        workStarts()
      )}
    </div>`;
  if (!good.length)
    return html`<div class="work">
      ${empty(
        'Nothing is broken',
        'Studio read the project and ran it. Say what must always be true, and that is tested against every moment of the run too.',
        '',
        ruleStarts()
      )}
    </div>`;
  const tested = html`<ul class="tested">
    ${good.slice(0, SHOWN).map(
      (rule) =>
        html`<li>
          <button type="button" data-act="open-pass" data-arg="${rule.id}">
            ${icon('check')}<b>${sentence(rule.note) || humanise(rule.id)}</b><small>Holds</small>
          </button>
        </li>`
    )}
  </ul>`;
  return html`<div class="work">
    ${empty(
      'Nothing is broken',
      `Studio read the project, ran it from ${label(model, model.start)} to ${label(model, model.end)}, and tested ${good.length === 1 ? 'its rule' : `all ${good.length} rules`} against every moment.`,
      html`${btn('add-rule', 'New rule', { cls: 'line', icon: 'plus' })}${
        good.length > SHOWN ? btn('view-simulate', `See all ${good.length} rules`, { arg: 'rules' }) : ''
      }`,
      null,
      tested
    )}
  </div>`;
}
/* The Problem that this one follows from. */
const headOf = (problem) => all().find((head) => head.key === problem.after);
const resultsOf = (head) => all().filter((problem) => problem.after === head.key);
/* A rule is tested against the run as far as it got. */
const stopped = () => all().filter((problem) => problem.after && !problem.violation).length;
const untested = (problem) =>
  problem.violation && !problem.after && problem.time != null && stopped()
    ? `, tested without ${plural(stopped(), 'task')}`
    : '';
const follows = (results) => {
  const rules = results.filter((problem) => problem.violation).length;
  const tasks = results.length - rules;
  return rules
    ? `${plural(rules, 'rule')} cannot be tested because of this`
    : `${plural(tasks, 'task')} cannot start because of this`;
};
/* What follows from a Problem is folded away under it. */
const open_ = new Set();
function folded(shown, now) {
  const heads = shown.filter((problem) => !shown.includes(headOf(problem)));
  return alike(heads, now).flatMap((head) => {
    const results = head.fold ? [] : shown.filter((problem) => problem.after === head.key);
    if (!results.length) return [head];
    return open_.has(head.key) || results.includes(now)
      ? [head, ...results]
      : [head, { fold: head.key, results, follow: true }];
  });
}
/* The same thing often happens to many tasks. The first few say so, and the rest stay folded away. */
function alike(list, now) {
  const out = [];
  const same = new Map();
  for (const problem of list) {
    const key = problem.time == null ? problem.metric_id : problem.key;
    if (!same.has(key)) same.set(key, []);
    same.get(key).push(problem);
  }
  const shown = new Set();
  for (const problem of list) {
    const key = problem.time == null ? problem.metric_id : problem.key;
    const all = same.get(key);
    if (all.length < 6 || open_.has(key)) {
      out.push(problem);
      continue;
    }
    if (shown.has(key)) continue;
    shown.add(key);
    const first = all.slice(0, 3);
    if (all.includes(now) && !first.includes(now)) first.push(now);
    out.push(...first, { fold: key, many: all.length - first.length });
  }
  return out;
}
const bound = (value) => {
  const key = value && typeof value === 'object' && Object.keys(value);
  return key?.length === 1 && /^(min|max|not)$/.test(key[0]) ? key[0] : '';
};
/* A number named only as a bound or an amount is in the unit of the property. Any other name says its own unit, or has none. */
const OWN = /^(min|max|value|amount|quantity|actual|limit|from|to)$/;
const value = (id, value, unit = '') =>
  bound(value)
    ? html`<strong
        >${{ min: 'At least', max: 'At most', not: 'Anything but' }[bound(value)]}
        ${showAs(id || '', value[bound(value)])}${unit ? ` ${unit}` : ''}</strong
      >`
    : value && typeof value === 'object'
      ? html`<dl class="facts">
          ${Object.entries(value)
            .slice(0, 14)
            .map(
              ([key, shownValue]) =>
                html`<dt>
                    ${
                      { min: 'At least', max: 'At most' }[key] ||
                      (typeof shownValue === 'number' ? prop(key).name : humanise(key))
                    }
                  </dt>
                  <dd>
                    ${
                      typeof shownValue !== 'number'
                        ? show(shownValue)
                        : OWN.test(key)
                          ? `${showAs(id || '', shownValue)}${unit ? ` ${unit}` : ''}`
                          : showAs(key, shownValue)
                    }
                  </dd>`
            )}
        </dl>`
      : html`<strong
          >${showAs(id || '', value)}${unit && typeof value === 'number' ? ` ${unit}` : ''}</strong
        >`;
/* A task that nobody can do is put right here, by choosing someone or naming someone new. */
const PERFORMER = /^task\.(reference\.invalid_actor|actor\.type)$/;
function whoDoesIt(model, task) {
  const people = performersOf(model);
  if (!people.length)
    return html`<div class="fix">
      <h3>Who or what does it?</h3>
      <p>This project has no performers yet. Name the first one and “${task.name}” is given to them.</p>
      ${btn('new-performer', 'Add a performer', { cls: 'main', icon: 'plus', arg: task.id })}
    </div>`;
  return html`<div class="fix">
    <h3>Who or what does it?</h3>
    <div class="choose">
      ${select('give-performer', [['', 'Choose a performer'], ...performerOptions(people)], '', {
        label: `Performer for ${task.name}`,
        arg: task.id
      })}${btn('new-performer', 'New performer', { cls: 'line', icon: 'plus', arg: task.id })}
    </div>
  </div>`;
}
/* Every report behind this entry, as WorkSpec worded it. */
const advice = (problem) => (problem.suggestions || []).filter((text) => typeof text === 'string').join(' ');
const reworded = (problem) => problem.also.length > 0 || problem.message !== problem.original;
/* It is for whoever reads the files, so it stays folded away until someone asks for it. */
const TECHNICAL = 'technical-open';
function reports(problem) {
  const open = studio.folded.includes(TECHNICAL);
  return html`<h3 class="technical">
      <button
        type="button"
        class="folder"
        data-act="fold"
        data-arg="${TECHNICAL}"
        aria-expanded="${String(open)}"
      >
        ${icon(open ? 'down' : 'right')}Technical details
      </button>
    </h3>
    ${
      open
        ? html`<ul class="reports">
            ${[problem, ...problem.also].map(
              (report) =>
                html`<li>${report.original} ${advice(report)}<small>${report.metric_id}</small></li>`
            )}
          </ul>`
        : ''
    }`;
}
/* A task with a start of its own that is too early can start when what it waits for has finished instead. */
function freed(model, problem) {
  const task = problem.metric_id === BLOCKING && model.taskById.get(problem.context?.task_id);
  const waits = task && !task.made && task.fixed ? [...task.all, ...task.any] : [];
  return waits.length === 1
    ? `Start it when ${model.taskById.get(waits[0])?.name || 'the other task'} finishes`
    : waits.length
      ? 'Start it when the others finish'
      : '';
}
function detail(model, problem, width) {
  const violation = problem.violation;
  const fix = correct(problem);
  const objects = (problem.objects || []).filter((id) => model.byId.has(id));
  const task = model.taskById.get(problem.context?.task_id);
  const clashing = clashIds(problem).length;
  const at = problem.times.length > 1 ? moments(model, problem) : [];
  const unit = violation?.property === 'quantity' ? model.byId.get(objects[0])?.properties?.unit : '';
  /* Its advice is repeated beside its own wording when Studio leads with something plainer. */
  const tidy = reworded(problem) ? [] : (problem.suggestions || []).filter((s) => typeof s === 'string');
  const id = violation?.property || problem.context?.property;
  const tracks = objects
    .map((objectId) => model.series.get(`${objectId}${SEPARATOR}${id}`))
    .filter(Boolean)
    .slice(0, 6);
  const rule = model.constraints.find((constraint) => constraint.id === problem.metric_id);
  const nobody = task && !task.made && PERFORMER.test(problem.metric_id);
  const ways = waysOut(model, problem);
  const free = freed(model, problem);
  const hasFix = fix || nobody || ways || free;
  const read = tracks.length ? evidence(model, problem, tracks, width) : '';
  const beside = read && width >= BESIDE * remPixels();
  /* When a value broke a rule, the title says when. */
  const dated = problem.violation && reworded(problem) && problem.time != null;
  const told = rule?.note || (dated ? problem.original : '');
  const facts = html`<h2>${problem.message}${dated ? ` at ${label(model, problem.time)}` : ''}</h2>
    <p class="by">
      ${told && same(told) !== same(problem.message) ? `${dated ? 'The rule: ' : ''}${sentence(told).replace(/\.$/, '')}. ` : ''}Found
      ${WHERE[origin(problem)]}${problem.violation && !reworded(problem) ? html` by <b>${problem.metric_id}</b>` : ''}${
        problem.time != null && !dated
          ? html`, ${problem.times.length > 1 ? 'first ' : ''}at <b>${label(model, problem.time)}</b>`
          : ''
      }.
    </p>
    ${causes(model, problem, objects, id)}${chain(problem)}${nobody ? whoDoesIt(model, task) : ''}
    <div class="acts">
      ${
        fix
          ? btn('apply-fix', `Start it at ${suggestedStart(problem)}`, { cls: 'main', arg: problem.key })
          : ''
      }${
        free
          ? btn('drop-start', free, {
              cls: fix ? 'line' : 'main',
              arg: task.id,
              title: 'Takes away its fixed start, so it moves with what it waits for'
            })
          : ''
      }${
        ways
          ? html`${btn('start-after', `Start ${ways.later.name} after ${ways.first.name}`, {
              cls: 'main',
              arg: problem.key
            })}${
              ways.shared
                ? btn('give-other', 'Give it to someone else', {
                    cls: 'line',
                    icon: 'actor',
                    menu: true,
                    arg: ways.later.id,
                    title: `Choose who does ${ways.later.name}`
                  })
                : ''
            }`
          : ''
      }${
        problem.time != null
          ? btn('go-problem', `Go to ${label(model, moment(model, problem))}`, {
              cls: hasFix ? 'line' : 'main',
              icon: 'clock',
              arg: problem.key
            })
          : ''
      }${btn('open-problem', problem.scope === 'custom' ? 'Open the rule' : 'Open the source', {
        cls: hasFix || problem.time != null ? 'line' : 'main',
        icon: 'code',
        arg: problem.key
      })}${(clashing ? problem.tasks : task ? [task.id] : [])
        .slice(0, 4)
        .map((id) =>
          btn('open-task', model.taskById.get(id).name, { cls: 'line', icon: 'task', arg: id })
        )}${objects.slice(0, 3).map((object) =>
        btn('open-object', model.nameOf(object), {
          cls: 'line',
          icon: model.byId.get(object)?.type,
          arg: object
        })
      )}
    </div>
    ${
      violation && (violation.observed !== undefined || violation.expected !== undefined)
        ? html`<div class="versus">
            <div class="got">
              <h4>What happened</h4>
              ${value(id, violation.observed, unit)}
            </div>
            <div>
              <h4>What the rule expects</h4>
              ${value(id, violation.expected, unit)}
            </div>
          </div>`
        : ''
    }
    ${beside ? '' : read}
    ${
      at.length
        ? html`<h3>Every time it happens</h3>
            <div class="tokens">
              ${at
                .slice(0, 40)
                .map((time) => btn('go-time', label(model, time), { cls: 'line', arg: time }))}${
                at.length > 40 ? html`<p class="soft">and ${at.length - 40} more</p>` : ''
              }
            </div>`
        : ''
    }
    ${
      task && !task.scheduled && task.all.length + task.any.length
        ? html`<h3>What it waits for</h3>
            <ul class="list">
              ${[...task.all, ...task.any].map((id) => {
                const task = model.taskById.get(id);
                return html`<li>
                  ${
                    task
                      ? html`<button type="button" class="entry" data-act="open-task" data-arg="${id}">
                          ${ring(task, studio.time)}<span>${task.name}</span
                          ><span class="t"
                            >${task.scheduled ? `ends ${label(model, task.end)}` : 'has no time either'}</span
                          >
                        </button>`
                      : html`<span class="bad">${id} does not exist</span>`
                  }
                </li>`;
              })}
            </ul>`
        : ''
    }
    ${
      idle(problem)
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
    }
    ${reports(problem)}`;
  return beside
    ? html`<div class="told">
        <div>${facts}</div>
        <div>${read}</div>
      </div>`
    : facts;
}
/* What a Problem follows from, and what follows from it. */
function chain(problem) {
  const to = (other) => btn('problem', other.message, { cls: 'link cause', arg: other.key });
  const head = problem.after && headOf(problem);
  if (head)
    return html`<p class="by">
      ${problem.violation ? 'This was found in a run that left a whole file out.' : 'This follows from another problem.'}
      Put that right first: ${to(head)}
    </p>`;
  const results = resultsOf(problem);
  if (results.length)
    return html`<p class="by">
      Because of this, ${follows(results).replace(' because of this', '')}:
      ${results.map((result) =>
        btn(
          'problem',
          result.violation
            ? result.message.replace(/\.$/, '')
            : studio.model.taskById.get(result.context.task_id)?.name || result.context.task_id,
          { cls: 'link cause', arg: result.key }
        )
      )}
    </p>`;
  const first = untested(problem) && all().find((other) => resultsOf(other).length);
  return first
    ? html`<p class="by">
        The run stopped early, so this was tested without the work of ${plural(stopped(), 'task')}. Put that
        right first: ${to(first)}
      </p>`
    : '';
}
/* The task or the Generator behind the value that broke a rule, from the package's own report. */
function causes(model, problem, objects, property) {
  if (!problem.violation) return '';
  const found = namedCauses(model, problem.context?.causes || []);
  if (found.length)
    return html`<p class="by">
      Caused by ${causeLinks(model, found, { open: 'open-task', at: problem.time })}
    </p>`;
  return objects.length && model.series.has(`${objects[0]}${SEPARATOR}${property}`)
    ? html`<p class="by">The value comes from the Starting State. Nothing had changed it.</p>`
    : '';
}
/* The limits that the rule itself reports for this value: { min, max }, one number, or a name such as
   minimum_temperature_c, which belongs to chamber_temperature_c. */
function limitsOf(expected, property, unit) {
  const said = (value) => `${showAs(property, value)}${unit ? ` ${unit}` : ''}`;
  const named = String(property).split('_');
  const least = (value) => ({ value, text: `${said(value)} needed` });
  if (typeof expected === 'number') return [least(expected)];
  if (!expected || typeof expected !== 'object') return [];
  return Object.entries(expected).flatMap(([key, value]) => {
    const [, kind, about] = key.match(/^(min|max)(?:imum)?(?:_(.+))?$/) || [];
    if (!kind || typeof value !== 'number') return [];
    if (about && !about.split('_').every((word) => named.includes(word))) return [];
    return kind === 'min' ? least(value) : { value, text: `${said(value)} at most` };
  });
}
/* The values the rule read, on the same clock as everything else. In rem: the list beside them, the air
   on both sides, the widest they get under the facts, and the names in front of them. In a wide window
   they stand beside the facts. */
const LIST = 22;
const PAD = 1;
const WIDEST = 72;
const NAMES = 20;
const BESIDE = 97;
const FACTS = 34;
const BETWEEN = 1.5;
function evidence(model, problem, tracks, width) {
  const [from, to] = domain(model);
  const px = remPixels();
  const pane = width - (LIST + 2 * PAD) * px;
  const across = width >= BESIDE * px ? pane - (FACTS + BETWEEN) * px : Math.min(pane, WIDEST * px);
  const trackWidth = Math.max(240, across - NAMES * px - token('--gutter') - 2);
  const timeAxis = axis(from, to, trackWidth);
  const unitOf = (series) =>
    series.property === 'quantity' && model.byId.get(series.object)?.properties?.unit;
  const drawn = (series) => {
    const limits =
      series.property === problem.violation?.property && isNumber(series)
        ? limitsOf(problem.violation.expected, series.property, unitOf(series))
        : [];
    return limits.length
      ? plot(series, timeAxis, studio.time, limits)
      : track(
          model,
          series,
          timeAxis,
          studio.time,
          trackWidth,
          series.property === 'location' ? (x) => (x ? model.place(x) : 'nowhere') : show
        );
  };
  const tall = (series) =>
    plotted(series) || (isNumber(series) && series.property === problem.violation?.property);
  const found = problem.times.filter((time) => time >= from && time <= to)[0];
  const words = found === undefined ? '' : `Found ${label(model, found)}`;
  const half = (textWidth(words, 0.75 * px) / 2 / trackWidth) * 100;
  const mark = found === undefined ? null : Math.min(timeAxis.percentAt(found), 100 - half);
  const apart = half + (22 / trackWidth) * 100;
  return html`<h3>What it read</h3>
    <div class="evidence ${mark < 50 ? 'early' : ''}" data-axis="${from},${to}">
      ${tracks.map(
        (series) =>
          html`<div class="tl-row state ${tall(series) ? 'num' : ''}">
            <button type="button" class="tl-label" data-act="open-object" data-arg="${series.object}">
              <span class="name cut"
                >${model.nameOf(series.object)} <small>${prop(series.property).name}</small></span
              >
            </button>
            <div class="tl-track" data-scrub="view" data-axis="${from},${to}">${drawn(series)}</div>
          </div>`
      )}
      <div class="ticks" aria-hidden="true">
        ${ticksOf(model, timeAxis)
          .filter((t) => mark === null || Math.abs(timeAxis.percentAt(t) - mark) > apart)
          .map(
            (t) => html`<span style="left:${timeAxis.percentAt(t)}%">${tickText(model, timeAxis, t)}</span>`
          )}${mark === null ? '' : html`<b style="left:${mark}%">${words}</b>`}
      </div>
      <div class="over" aria-hidden="true">
        ${problem.times.slice(0, 60).map((t) => html`<i style="left:${timeAxis.percentAt(t)}%"></i>`)}<i
          class="head-line"
        ></i>
      </div>
    </div>`;
}
const same = (s) => String(s).toLowerCase().replace(/\W+/g, ' ').trim();
/* A Generator can fail before the first task, where the clock does not go. */
const moments = (model, problem) => problem.times.filter((t) => t >= model.start - 1e-6);
const moment = (m, p) => moments(m, p)[0] ?? p.time;
const idle = (problem) =>
  problem.metric_id === 'runtime.execution.event_limit' &&
  studio.project.files.generator.trim() &&
  !studio.project.files.generator.replace(/\/\*[^]*?\*\/|\/\/.*/g, '').trim();
const find = (key) => all().find((event) => event.key === key);
/* From anywhere: show the problem and move the clock to the moment it starts. */
export function open(key) {
  const problem = find(key);
  if (!problem) return;
  studio.problemKey = key;
  studio.screen = 'simulate';
  studio.view.simulate = 'problems';
  studio.selection = null;
  if (studio.problemKind !== 'all' && studio.problemKind !== problem.severity)
    studio.problemKind = problem.severity === 'info' ? 'info' : 'all';
  if (studio.problemSource !== 'all' && origin(problem) !== studio.problemSource)
    studio.problemSource = 'all';
  pause();
  if (problem.time != null && studio.model) return setTime(moment(studio.model, problem), { force: true });
  return render();
}
export const acts = {
  problem: open,
  'open-problem': (key) => openProblem(find(key)),
  'all-problems': () => {
    studio.problemKind = 'all';
    studio.problemSource = 'all';
    render();
  },
  'go-problem': (key) => {
    const problem = find(key);
    const objectId = problem.objects?.find((id) => studio.model.byId.has(id));
    studio.screen = 'simulate';
    studio.view.simulate = 'timeline';
    studio.selection = objectId
      ? { kind: 'object', id: objectId }
      : studio.model.taskById.has(problem.context?.task_id)
        ? { kind: 'task', id: problem.context.task_id }
        : null;
    studio.inspect = 'now';
    const track = objectId && `${objectId}${SEPARATOR}${problem.violation?.property}`;
    if (track && studio.model.series.has(track) && !tracksOf(studio.model).includes(track))
      studio.tracks = [track, ...tracksOf(studio.model)];
    pause();
    setTime(moment(studio.model, problem), { force: true });
  },
  'start-after': (key) => {
    const { model } = studio;
    const ways = waysOut(model, find(key));
    if (!ways) return;
    const { first, later } = ways;
    edit(
      (sim) => {
        const raw = item(sim, 'task', later.id);
        const waits = dependencies(raw);
        setDependencies(raw, { ...waits, all: [...waits.all, first.id] });
        delete raw.start;
      },
      { flash: true }
    );
    const moved = studio.model.taskById.get(later.id);
    toast(
      moved?.scheduled
        ? `“${later.name}” now waits for “${first.name}” and starts at ${label(studio.model, moved.start)}.`
        : `“${later.name}” now waits for “${first.name}”.`,
      { text: 'Undo', run: undo }
    );
  },
  'give-other': (id, el) => giveMenu(el, id),
  'apply-fix': (key) => {
    const text = correct(find(key));
    if (text && change({ start: text }, { flash: true })) {
      recompute();
      render();
    }
  },
  'drop-start': (id) => {
    edit((sim) => delete item(sim, 'task', id).start, { flash: true });
  },
  'open-task': (id) => {
    studio.screen = 'simulate';
    studio.view.simulate = 'timeline';
    choose('task', id);
  },
  'open-object': (id) => {
    studio.screen = 'simulate';
    studio.view.simulate = 'timeline';
    choose('object', id, { inspect: 'now' });
  },
  unfold: (key) => {
    open_.add(key);
    render();
  },
  'empty-generator': () => {
    if (change({ generator: '' }, { flash: true })) {
      recompute();
      render();
    }
  },
  'open-pass': (id) => {
    studio.screen = 'simulate';
    studio.view.simulate = 'rules';
    render();
  }
};
export const sets = {
  'problem-kind': (value) => {
    studio.problemKind = value;
    studio.problemKey = null;
    render();
  },
  'problem-from': (value) => {
    studio.problemSource = value;
    studio.problemKey = null;
    render();
  }
};
