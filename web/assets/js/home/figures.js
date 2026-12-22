// Every function here reads snapshots of one resolved run and draws them.
// Nothing here executes WorkSpec or decides whether a rule holds.
export const LAST = 24;
const START = 540;

const $ = selector => document.querySelector(selector);
const all = selector => document.querySelectorAll(selector);
export const write = (selector, value) => all(selector).forEach(node => { node.textContent = value; });
export const clock = minute => '09:' + String(minute).padStart(2, '0');
export const label = word => String(word).charAt(0).toUpperCase() + String(word).slice(1).replaceAll('_', ' ');
export const minuteOf = violation => Math.min(LAST, Math.max(0, violation.time - START));
const percent = minute => minute / LAST * 100 + '%';

export function element(tag, className, ...children) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  node.append(...children);
  return node;
}

/* Reading a run */

const unitOf = frame => frame.objects.unit.properties;
const taskIds = run => Object.keys(run.frames[0].task_statuses);
const placeName = (frame, id) => frame.locations[id]?.name || label(id || 'nowhere');
const performer = (frame, task) => frame.objects[frame.task_runtime[task]?.selected_actor_id]?.name;

export function peak(run) {
  const readings = run.frames.map(frame => unitOf(frame).temp);
  const temp = Math.max(...readings);
  return { temp, minute: readings.indexOf(temp) };
}

export function completed(run) {
  const statuses = Object.values(run.frames[LAST].task_statuses);
  return { done: statuses.filter(status => status === 'completed').length, total: statuses.length };
}

// Consecutive snapshots with an equal value become one span on the time axis.
function spans(run, read) {
  const list = [];
  run.frames.forEach((frame, minute) => {
    const value = read(frame);
    const open = list.at(-1);
    if (open && open.value === value) open.to = minute;
    else {
      if (open) open.to = minute;
      list.push({ value, from: minute, to: minute });
    }
  });
  return list.filter(span => span.to > span.from);
}

// Observable fields only. The page never guesses which source wrote them.
function fields(snapshot) {
  const values = new Map();
  for (const [id, status] of Object.entries(snapshot.task_statuses)) values.set(id + ' task', status);
  for (const [id, object] of Object.entries(snapshot.objects)) {
    values.set(id + '.location', object.location);
    for (const [key, value] of Object.entries(object.properties)) {
      values.set(id + '.' + key, typeof value === 'object' ? JSON.stringify(value) : value);
    }
  }
  const holder = snapshot.reservations?.find(item => item.resource === 'unit' && item.mode === 'exclusive');
  values.set('unit reserved for', holder?.task);
  return values;
}

/* The temperature trace */

const CEILING = 150;
const height = temp => 100 - Math.max(0, Math.min(CEILING, temp)) / CEILING * 100;
const line = run => 'M' + run.frames.map((frame, minute) => `${minute * 10} ${height(unitOf(frame).temp).toFixed(1)}`).join('L');

function trace(run, original) {
  const path = line(run);
  const ghost = original && line(original) !== path ? `<path class="ghost" d="${line(original)}"/>` : '';
  const target = height(unitOf(run.frames[0]).target).toFixed(1);
  return `<path class="area" d="${path}V100H0Z"/>${ghost}<path class="target" d="M0 ${target}H240"/><path class="curve" d="${path}"/>`;
}

/* The score: every track on the shared time axis */

function band(span, className, text) {
  const node = element('i', className, element('span', '', text));
  node.style.left = percent(span.from);
  node.style.width = percent(span.to - span.from);
  return node;
}

function track(name, path, field, key) {
  const node = element('div', 'track axis');
  const title = element('div', 'name', name);
  if (path) title.append(element('small', '', path));
  const value = element('output', 'value');
  value.dataset.key = key;
  field.classList.add('field');
  field.dataset.field = '';
  field.append(element('i', 'cursor'));
  node.append(title, field, value);
  return node;
}

const worldTracks = [
  ['Instrument tray', 'tray.location', frame => placeName(frame, frame.objects.tray.location)],
  ['Tray state', 'tray.state', frame => label(frame.objects.tray.properties.state)],
  ['Steriliser', 'unit.state', frame => label(unitOf(frame).state)]
];

export function score(run, original) {
  const tracks = taskIds(run).map((id, index) => {
    const field = element('div', 'lane');
    for (const span of spans(run, frame => frame.task_statuses[id])) {
      if (span.value === 'active') field.append(band(span, 'bar t' + index % 4, label(id)));
      else if (span.value === 'completed') field.append(band(span, 'after', ''));
    }
    return track(label(id), performer(run.frames[LAST], id), field, 'task:' + id);
  });
  for (const [name, path, read] of worldTracks) {
    const field = element('div', 'lane');
    const seen = [];
    for (const span of spans(run, read)) {
      if (!seen.includes(span.value)) seen.push(span.value);
      field.append(band(span, 'band s' + seen.indexOf(span.value) % 4, span.value));
    }
    tracks.push(track(name, path, field, path));
  }

  const graph = element('div', 'graph');
  graph.innerHTML = `<svg viewBox="0 0 240 100" preserveAspectRatio="none" aria-hidden="true">${trace(run, original)}</svg>`;
  const target = unitOf(run.frames[0]).target;
  const goal = element('span', 'goal', `Target ${target} °C`);
  goal.style.top = height(target) + '%';
  graph.append(goal, element('i', 'dot'));
  tracks.push(track('Chamber temperature', 'unit.temp', graph, 'unit.temp'));

  const steps = element('div', 'steps');
  run.frames.slice(0, LAST).forEach(frame => {
    const { exposure, required } = unitOf(frame);
    const column = element('i', exposure >= required ? 'met' : '');
    column.style.height = Math.min(100, exposure / Math.max(required, 1) * 62) + '%';
    steps.append(column);
  });
  const mark = element('span', 'goal', `${unitOf(run.frames[0]).required} required`);
  mark.style.top = '38%';
  steps.append(mark);
  tracks.push(track('Minutes at temperature', 'unit.exposure', steps, 'unit.exposure'));

  const rule = element('div', 'lane rule');
  if (!run.violations.length) rule.append(band({ from: 0, to: LAST }, 'clear', 'No violation'));
  for (const violation of run.violations) {
    const flag = element('b', 'flag', clock(minuteOf(violation)));
    flag.style.left = percent(minuteOf(violation));
    rule.append(flag);
  }
  const rules = [...new Set(run.violations.map(violation => violation.constraint_id))].join(', ') || 'cycle.exposure';
  tracks.push(track('Constraint', rules, rule, 'constraint'));

  const ticks = element('div', 'track axis scale');
  const scale = element('div', 'field ticks');
  scale.append(...tickMarks());
  ticks.append(scale);
  $('#score').replaceChildren(ticks, ...tracks);
}

export function tickMarks() {
  return [0, 5, 10, 15, 20].map(minute => {
    const mark = element('span', '', clock(minute));
    mark.style.left = percent(minute);
    return mark;
  });
}

export function rail(run, original) {
  all('[data-trace]').forEach(svg => { svg.innerHTML = trace(run, original); });
  const bars = taskIds(run).flatMap((id, index) =>
    spans(run, frame => frame.task_statuses[id])
      .filter(span => span.value === 'active')
      .map(span => ({ ...span, node: band(span, 'bar t' + index % 4, label(id)) })));
  const end = Math.max(0, ...bars.map(bar => bar.to));
  const tail = end < LAST ? [band({ from: end, to: LAST }, 'tail', run.violations.length ? 'Failed' : 'Passed')] : [];
  $('#ribbon').replaceChildren(...bars.map(bar => bar.node), ...tail);
}

/* Facts about the whole run */

export function verdict(run) {
  const [violation] = run.violations;
  const { done, total } = completed(run);
  const { exposure } = unitOf(run.frames[LAST]);
  const high = peak(run);
  document.documentElement.classList.toggle('failed', !!violation);
  write('[data-verdict]', violation ? 'Constraint failed' : 'Constraint passed');
  write('[data-verdict-note]', violation ? `See ${clock(minuteOf(violation))}` : 'No violation');
  write('[data-answer]', violation ? 'It did not work.' : 'The rule held.');
  write('[data-document]', run.documentProblems);
  write('[data-tasks]', `${done} of ${total}`);
  const counted = violation && Number.isFinite(violation.observed) && Number.isFinite(violation.expected?.min);
  write('[data-minutes]', counted ? `${violation.observed} of ${violation.expected.min}` : exposure);
  const message = $('[data-message]');
  message.replaceChildren(violation ? violation.message : 'The Constraint found no violation in this run.');
  if (violation) message.append(element('small', '', `${violation.constraint_id}, at ${clock(minuteOf(violation))}`));
  write('[data-peak]', high.temp + ' °C');
  write('[data-peak-time]', clock(high.minute));
  write('[data-entries]', run.entries);
  write('[data-seed]', run.seed);

  // Mark exactly the objects that the violation names.
  const named = new Set(run.violations.flatMap(item => item.objects || []));
  all('[data-halo]').forEach(node => node.classList.toggle('on', named.has(node.dataset.halo)));
}

// The same report that `workspec validate` prints for this run.
export function report(run) {
  const lines = [`Validation mode: project | seed: ${run.seed} | horizon: requested through ${START + LAST} minutes; resolved through ${run.resolvedThrough}`];
  const counts = { error: 0, warning: 0, info: 0 };
  for (const problem of run.problems) {
    counts[problem.severity]++;
    lines.push(`start.workspec.json:${problem.instance} - ${problem.severity}: ${problem.detail} (${problem.metric_id}) [${problem.scope}:${problem.provenance.source}]`);
    for (const suggestion of problem.suggestions || []) lines.push(`  - ${suggestion}`);
  }
  lines.push(run.problems.length
    ? `\n✖ ${run.problems.length} problems (${counts.error} errors, ${counts.warning} warnings, ${counts.info} info)`
    : '✓ No problems found');
  return lines.join('\n');
}

/* One instant */

const traySpots = { bench: 'translate(138px,201px) scale(.95)', chamber: 'translate(345px,210px) scale(.62)', rack: 'translate(729px,268px) scale(.95)' };
const jonSpots = { chamber: 'translate(567px,397px)', rack: 'translate(672px,419px)' };

function drawWorld(frame) {
  const { unit, tray, jon } = frame.objects;
  const { temp, target, exposure, required, state } = unit.properties;
  $('#tray').style.transform = traySpots[tray.location] || traySpots.bench;
  $('#tray').classList.toggle('open', tray.properties.state === 'clean');
  $('#jon').style.transform = jonSpots[jon?.location] || jonSpots.chamber;
  $('#needle').style.transform = `rotate(${Math.max(-60, Math.min(110, temp - target + 60))}deg)`;
  $('#heat').style.opacity = Math.max(0, Math.min(.9, (temp - 22) / 130));
  $('#steam').classList.toggle('on', state === 'running');

  write('[data-temp]', temp + ' °C');
  write('[data-goal]', target + ' °C');
  write('[data-target]', target);
  write('[data-held]', exposure);
  write('[data-unit-state]', state);
  write('[data-tray]', `${label(tray.properties.state)}, ${placeName(frame, tray.location).toLowerCase()}`);
  write('[data-tray-short]', label(tray.properties.state));
  write('[data-tray-place]', placeName(frame, tray.location).toLowerCase());
  $('.closeup').dataset.at = tray.location;
  $('#tray-call').dataset.at = tray.location;
  $('[data-cells]').replaceChildren(...Array.from({ length: Math.min(12, Math.max(required, exposure)) }, (_, i) =>
    element('i', (i < exposure ? 'on' : '') + (i >= required ? ' extra' : ''))));

  const task = Object.keys(frame.active_tasks)[0];
  const actor = frame.objects[frame.task_runtime[task]?.selected_actor_id];
  const doing = task ? `${actor?.name || 'Nobody'}: ${label(task)}` : 'No active task';
  write('[data-doing]', doing);
  const who = $('#who');
  who.textContent = doing;
  who.hidden = !actor;
  who.dataset.at = actor?.id === 'maya' ? 'bench' : actor?.location;
  return doing;
}

// The complete snapshot. Values that differ from the previous snapshot are marked.
export function changes(run, minute, startingState) {
  const now = fields(run.frames[minute]);
  const then = fields(minute ? run.frames[minute - 1] : startingState);
  const keys = [...new Set([...now.keys(), ...then.keys()])];
  let count = 0;
  $('#delta').replaceChildren(...keys.map(key => {
    const [before, after] = [then, now].map(values => String(values.get(key) ?? 'none').replaceAll('_', ' '));
    const cell = element('div', '', element('dt', '', key));
    if (before === after) cell.append(element('dd', '', after));
    else {
      count++;
      cell.className = 'changed';
      const old = element('del', '', before);
      cell.append(element('dd', '', old, ' ', element('ins', '', after)));
    }
    return cell;
  }));
  write('#change-count', `${count} of ${keys.length} values changed`);
  write('#before', minute ? 'since ' + clock(minute - 1) : 'from the Starting State');
}

// Moves every reader on the page to one snapshot. Returns a spoken summary.
export function show(run, minute, startingState) {
  const frame = run.frames[minute];
  const { temp, exposure } = unitOf(frame);
  const time = clock(minute);
  const root = document.documentElement;
  root.style.setProperty('--now', percent(minute));
  root.style.setProperty('--temp', height(temp) + '%');
  write('[data-time]', time);
  all('[data-clock]').forEach(node => node.replaceChildren(...[...time].map(digit => element('i', '', digit))));

  const doing = drawWorld(frame);
  const values = {
    'unit.temp': temp + ' °C',
    'unit.exposure': exposure + ' min',
    constraint: run.violations.length ? 'Failed' : 'Passed'
  };
  for (const [, path, read] of worldTracks) values[path] = read(frame);
  for (const [id, status] of Object.entries(frame.task_statuses)) values['task:' + id] = label(status);
  all('#score .value').forEach(node => { node.textContent = values[node.dataset.key]; });
  all('#score .track').forEach(node => node.classList.toggle('active', node.querySelector('.value')?.textContent === 'Active'));

  changes(run, minute, startingState);
  write('#json', JSON.stringify(frame.objects.unit, null, 2));
  // An image cannot run script, whatever an edited project puts in it.
  $('#render').src = 'data:image/svg+xml,' + encodeURIComponent(run.drawings[minute]);
  return `${time}. ${doing}. Chamber ${temp} °C. ${exposure} minutes held at temperature.`;
}
