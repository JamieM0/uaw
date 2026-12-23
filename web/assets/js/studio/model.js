/* Reads a resolved run into what the views draw. No WorkSpec rule is evaluated here. */
import { humanise, hhmm, initials, sentence, symbol } from './format.js';
import { DAY, frame, dayName, clockAt } from './calendar.js';

export const SEPARATOR = '\u0000';
const NONE = { points: [] };
const STATUS = { pending: 'upcoming', active: 'active', completed: 'done' };
export const STATUS_WORDS = {
  upcoming: 'Upcoming',
  active: 'Active',
  done: 'Completed',
  skipped: 'Skipped',
  blocked: 'Blocked',
  failed: 'Failed',
  interrupted: 'Interrupted',
  cancelled: 'Cancelled',
  unscheduled: 'Not scheduled'
};

export function read({ doc, run, result, text, limit = null }) {
  const sim = doc.simulation || {};
  const timeFrame = frame(sim);
  const off = timeFrame.offset;
  const list = (value) => (Array.isArray(value) ? value.filter((x) => x && typeof x === 'object') : []);
  const objects = list(sim.world?.objects);
  const locations = list(sim.world?.layout?.locations || sim.world?.locations);
  const authored = list(sim.process?.tasks);
  const refs = result?.changesAnalysis?.taskReferences || run?.changesAnalysis?.taskReferences || [];
  const byId = new Map(objects.map((object) => [object.id, object]));

  /* What happened: one series for each property of each object, and when each object existed. */
  const series = new Map();
  const life = new Map();
  const statuses = new Map();
  const last = new Map();
  const seen = new Map();
  const history = run?.history || [];
  history.forEach((entry, index) => {
    if (index + 1 < history.length && history[index + 1].time === entry.time) return;
    const at = entry.time == null ? -Infinity : entry.time - off;
    for (const [id, object] of entry.state.objects) {
      if (seen.get(id) === object) continue;
      if (!seen.has(id) || seen.get(id) === null) {
        if (!life.has(id)) life.set(id, []);
        life.get(id).push([at, true]);
      }
      seen.set(id, object);
      if (!byId.has(id)) byId.set(id, { ...object, id, made: index > 0 });
      const values = { ...(object.properties || {}), location: object.location };
      for (const property in values) {
        const key = id + SEPARATOR + property;
        const value = values[property];
        const s = typeof value === 'object' ? JSON.stringify(value) : value;
        if (last.has(key) ? last.get(key) === s : value === undefined) continue;
        last.set(key, s);
        if (!series.has(key)) series.set(key, { key, object: id, property, points: [] });
        series.get(key).points.push({ time: at, value });
      }
    }
    for (const [id, object] of seen)
      if (object && !entry.state.objects.has(id)) {
        seen.set(id, null);
        life.get(id).push([at, false]);
      }
    for (const [id, s] of entry.state.statuses || []) {
      const line = statuses.get(id) || statuses.set(id, []).get(id);
      if (line.at(-1)?.[1] !== s) line.push([at, s]);
    }
  });
  const place = (id) => locations.find((location) => location.id === id)?.name || humanise(id);
  const nameOf = (id) => byId.get(id)?.name || humanise(id);

  const definition = (definition, timing) => {
    const scheduled = Number.isFinite(timing?.start);
    const start = scheduled ? timing.start - off : null;
    const end = scheduled ? (timing.completion ?? timing.end) - off : null;
    const source = taskSource(text.changes, refs, definition.id);
    const by = typeof definition.actor_id === 'string' ? definition.actor_id : '';
    return {
      id: definition.id,
      raw: definition,
      name: definition.name || taskName(definition.id, start ?? 0),
      emoji: symbol(definition.emoji),
      start,
      end,
      duration: timing?.duration ?? 0,
      scheduled,
      performerId: by,
      chosen: definition.actor_id && !by,
      performerName: by ? nameOf(by) : definition.actor_id ? 'Chosen at run time' : 'No performer',
      location: definition.location,
      all: Array.isArray(definition.depends_on)
        ? definition.depends_on
        : typeof definition.depends_on === 'string'
          ? [definition.depends_on]
          : list0(definition.depends_on?.all),
      any: list0(definition.depends_on?.any),
      fixed: definition.start != null,
      reservations: list(definition.reservations),
      source,
      effects: (source?.text.match(/\b(?:set|change|move|create|remove)\(/g) || []).length,
      statuses: statuses.get(definition.id),
      error: timing?.error
    };
  };
  const tasks = authored.map((item) => definition(item, run?.timings?.get(item.id)));
  /* Work created during the run exists only there. */
  const known = new Set(authored.map((task) => task.id));
  for (const [id, timing] of run?.timings || [])
    if (!known.has(id) && timing.resolved)
      tasks.push({ ...definition(run.index?.tasks?.get?.(id) || { id }, timing), made: true });
  tasks.forEach((task, index) => {
    task.index = index;
  });
  tasks.sort((a, b) => (a.start ?? 1e15) - (b.start ?? 1e15) || a.end - b.end || a.index - b.index);
  const timed = tasks.filter((task) => task.scheduled);
  const taskById = new Map(tasks.map((task) => [task.id, task]));

  /* Lanes follow the order people first work. Colours and initials follow the order of the Starting
     State, so moving a task never gives someone a new colour. */
  const performers = [];
  const tags = new Set();
  const order = [...byId.keys()];
  const rank = (id) => order.indexOf(id) + 1 || 1e9;
  for (const task of tasks)
    if (task.performerId && !performers.some((performer) => performer.id === task.performerId))
      performers.push({
        id: task.performerId,
        name: nameOf(task.performerId),
        type: byId.get(task.performerId)?.type
      });
  [...performers]
    .sort((a, b) => rank(a.id) - rank(b.id))
    .forEach((performer, slot) => {
      let tag = initials(performer.name);
      let n = 1;
      while (tags.has(tag)) tag = [...tag][0] + ++n;
      tags.add(tag);
      Object.assign(performer, { slot, tag });
    });
  const slots = new Map(performers.map((performer) => [performer.id, performer]));
  for (const performer of performers) {
    performer.tasks = timed.filter((task) => task.performerId === performer.id);
    performer.busy = union(performer.tasks);
  }
  for (const task of tasks) task.performer = slots.get(task.performerId);

  const start = timed.length ? Math.min(...timed.map((task) => task.start)) : 480;
  const end = Math.max(
    start,
    limit ?? 0,
    Number.isFinite(run?.resolvedThrough) ? run.resolvedThrough - off : 0,
    ...timed.map((task) => task.end)
  );
  const hours = timed.length
    ? [
        Math.floor(Math.min(...timed.map((task) => mod(task.start))) / 30) * 30,
        Math.min(
          DAY,
          Math.ceil(Math.max(...timed.map((task) => mod(task.start) + task.end - task.start)) / 30) * 30 + 30
        )
      ]
    : [0, DAY];
  const events = [];
  for (const track of series.values())
    track.points.forEach((point, index) => {
      if (index && point.time >= start)
        events.push({
          time: point.time,
          object: track.object,
          property: track.property,
          from: track.points[index - 1].value,
          to: point.value
        });
    });
  events.sort((a, b) => a.time - b.time);
  const names = (text) =>
    String(text || '').replace(/'([a-z][a-z0-9_]*)'/g, (all, id) => {
      const task =
        taskById.get(id)?.name ||
        byId.get(id)?.name ||
        locations.find((location) => location.id === id)?.name;
      return task ? `“${task}”` : all;
    });
  const edges = timed.flatMap((task) => [task.start, task.end]);
  const problems = grouped(
    (result?.problems || []).map((found) => ({
      ...found,
      time: minute(found.violation?.time ?? found.context?.time, off),
      objects:
        found.violation?.objects ||
        found.context?.objects ||
        (found.context?.object_id ? [found.context.object_id] : [])
    }))
  );
  /* The package names things by ID. People know them by name. */
  for (const problem of problems)
    problem.message =
      (problem.metric_id === 'generator.execution.failed'
        ? `The Generator stopped: ${names(problem.detail)}`
        : names(problem.detail)) || sentence(problem.title);
  return {
    doc,
    sim,
    run,
    frame: timeFrame,
    objects,
    made: [...byId.values()].filter((o) => o.made),
    byId,
    locations,
    tasks,
    timed,
    taskById,
    performers,
    series,
    life,
    events,
    start,
    end,
    hours,
    /* Playback redraws only when it crosses one of these. */
    beats: Float64Array.from(
      [...new Set([...edges, ...events.map((event) => event.time)])].sort((a, b) => a - b)
    ),
    moments: [
      ...new Set([
        ...edges,
        ...events.filter((event) => typeof event.to !== 'number').map((event) => event.time)
      ])
    ].sort((a, b) => a - b),
    multi: end - start > DAY || start >= DAY,
    problems,
    nameOf,
    place,
    version: String(sim.schema_version || ''),
    digital: {
      locations: list(sim.digital_space?.digital_locations),
      objects: list(sim.digital_space?.digital_objects),
      connections: list(sim.digital_space?.connections)
    },
    displays: list(sim.displays || sim.world?.displays),
    constraints: constraints(text.constraints, problems),
    refs
  };
}
const list0 = (value) => (Array.isArray(value) ? value.filter((x) => typeof x === 'string') : []);
const mod = (t) => ((t % DAY) + DAY) % DAY;
const minute = (t, off) => (Number.isFinite(t) ? t - off : null);
const union = (tasks) => {
  let total = 0;
  let end = -Infinity;
  for (const task of [...tasks].sort((a, b) => a.start - b.start)) {
    total += Math.max(0, task.end - Math.max(task.start, end));
    end = Math.max(end, task.end);
  }
  return total;
};
/* day_3_bob_arrives, on day 3, is just "Bob arrives". */
function taskName(id, start) {
  const match = String(id).match(/^day_?(\d+)_(.+)$/i);
  return match && +match[1] === Math.floor(start / DAY) + 1 ? humanise(match[2]) : humanise(id);
}

/* The same fault found at many times is one problem, first seen at one time. */
function grouped(problems) {
  const out = new Map();
  for (const problem of problems) {
    const key = [
      problem.metric_id,
      problem.severity,
      problem.detail,
      problem.violation ? problem.instance : problem.time == null ? problem.instance : ''
    ].join('|');
    const had = out.get(key);
    if (had) {
      had.times.push(problem.time);
      continue;
    }
    out.set(key, { ...problem, times: problem.time == null ? [] : [problem.time] });
  }
  /* A run that stopped early explains the problems that follow from it. */
  const rank = { error: 0, warning: 1 };
  const limits = (problem) => +problem.metric_id.startsWith('runtime.execution');
  return [...out.values()]
    .sort(
      (a, b) =>
        (rank[a.severity] ?? 2) - (rank[b.severity] ?? 2) ||
        limits(b) - limits(a) ||
        (a.time ?? -1) - (b.time ?? -1)
    )
    .map((problem, index) => ({
      ...problem,
      key: `${problem.metric_id}|${problem.instance}|${problem.detail}`
    }));
}
export const open = (m) => m.problems.filter((problem) => problem.severity !== 'info');

/* The constraint functions as written: id, the comment above, and where to find it. */
export function constraints(source, problems = []) {
  const out = [];
  const re =
    /^[ \t]*(?:WorkSpec\.constraint\(\s*)?(['"])([\w.:-]+)\1\s*[:,]\s*(?:async\s*)?(?:\(|function\b|[A-Za-z_$][\w$]*\s*=>)/gm;
  for (const match of String(source || '').matchAll(re)) {
    const before = source.slice(0, match.index).split('\n').slice(0, -1);
    const notes = [];
    while (before.length && /^\s*\/\//.test(before.at(-1)))
      notes.unshift(before.pop().replace(/^\s*\/\/\s?/, ''));
    out.push({
      id: match[2],
      note: notes
        .join(' ')
        .replace(/^Intent:\s*/, '')
        .trim(),
      at: match.index + match[0].indexOf(match[1]),
      problem: problems.find((problem) => problem.metric_id === match[2])
    });
  }
  return out;
}
/* The handler for one task, as text and a line number. */
export function taskSource(changes, refs, id) {
  const r = refs.find((x) => x.taskId === id);
  if (!r || !changes) return null;
  const start = Math.max(0, changes.lastIndexOf('WorkSpec.', r.offset));
  const open = changes.indexOf('(', start);
  let i = open;
  let depth = 0;
  let quote = '';
  for (; i < changes.length && open >= 0; i++) {
    const char = changes[i];
    if (quote) {
      if (char === '\\') i++;
      else if (char === quote) quote = '';
      continue;
    }
    if (char === '/' && changes[i + 1] === '/') {
      i = changes.indexOf('\n', i);
      if (i < 0) i = changes.length;
      continue;
    }
    if (char === '/' && changes[i + 1] === '*') {
      i = changes.indexOf('*/', i) + 1;
      if (!i) i = changes.length;
      continue;
    }
    if (char === "'" || char === '"' || char === '`') quote = char;
    else if (char === '(') depth++;
    else if (char === ')' && !--depth) {
      if (/^\s*\.\s*on(?:Start|Complete)\s*\(/.test(changes.slice(i + 1))) continue;
      i++;
      break;
    }
  }
  if (changes[i] === ';') i++;
  return {
    text: changes.slice(start, i).trim(),
    at: start,
    end: i,
    line: changes.slice(0, start).split('\n').length
  };
}

/* ---------- Reading a moment ---------- */
export const valueAt = (series, time) => {
  const points = series.points;
  let low = 0;
  let high = points.length - 1;
  let at = -1;
  while (low <= high) {
    const mid = (low + high) >> 1;
    if (points[mid].time <= time) {
      at = mid;
      low = mid + 1;
    } else high = mid - 1;
  }
  return points[at];
};
export const value = (model, id, property, time) =>
  valueAt(model.series.get(id + SEPARATOR + property) || NONE, time)?.value;
export const whereIs = (model, id, time) => {
  const s = model.series.get(id + SEPARATOR + 'location');
  const p = s && valueAt(s, time);
  return p ? p.value : model.byId.get(id)?.location;
};
export const exists = (model, id, time) => {
  const line = model.life.get(id);
  if (!line) return !model.run;
  let on = false;
  for (const [at, value] of line) {
    if (at > time) break;
    on = value;
  }
  return on;
};
export const objectAt = (model, id, time) =>
  [...model.series.values()]
    .filter((series) => series.object === id)
    .map((series) => ({ ...series, now: valueAt(series, time) }))
    .filter((s) => s.now);
export function status(task, time) {
  if (task.statuses) {
    let current = 'pending';
    for (const [at, value] of task.statuses) {
      if (at > time) break;
      current = value;
    }
    if (current === 'pending' && !task.scheduled) return 'unscheduled';
    return STATUS[current] || current;
  }
  return !task.scheduled
    ? 'unscheduled'
    : time < task.start
      ? 'upcoming'
      : time >= task.end
        ? 'done'
        : 'active';
}
export const progress = (task, time) =>
  !task.scheduled || /blocked|skipped|cancelled/.test(status(task, Infinity))
    ? 0
    : Math.min(1, Math.max(0, (time - task.start) / (task.end - task.start || 1e-6)));
export const beatAt = (model, time) => {
  const beats = model.beats;
  let low = 0;
  let high = beats.length;
  while (low < high) {
    const mid = (low + high) >> 1;
    if (beats[mid] <= time) low = mid + 1;
    else high = mid;
  }
  return low;
};
export const label = (model, time) =>
  model.multi
    ? `${dayName(model.frame, Math.floor((time + 1e-6) / DAY))}, ${clockAt(model.frame, time)}`
    : clockAt(model.frame, time);

/* ---------- Axes ----------
   One axis serves the dock, the timeline and every track, so one playhead can cross them all. */
export function axis(from, to, width) {
  const span = to - from || 1;
  const step =
    [1, 2, 5, 10, 15, 30, 60, 120, 180, 360, 720, 1440, 2880, 10080].find(
      (s) => (s / span) * width >= (s >= DAY ? 44 : 60)
    ) || 10080;
  const ticks = [];
  for (let t = Math.ceil(from / step - 1e-9) * step; t <= to; t += step) ticks.push(t);
  return { from, to, step, ticks, percentAt: (t) => ((t - from) / span) * 100 };
}
export function domain(model) {
  if (model.multi)
    return [
      Math.floor(model.start / DAY) * DAY,
      Math.max(Math.ceil(model.end / DAY), Math.floor(model.start / DAY) + 1) * DAY
    ];
  const span = model.end - model.start || 60;
  const pad = Math.min(span * 0.012, 12);
  const roundTo = span > 480 ? 10 : 5;
  return [
    Math.floor((model.start - pad) / roundTo) * roundTo,
    Math.ceil((model.start + span + pad) / roundTo) * roundTo
  ];
}
/* One day or one week. Every day shows the same hours, so days can be compared. */
export function dayRange(model, day, period = 'day') {
  const first = Math.floor(model.start / DAY);
  if (period === 'week') {
    const width = first + Math.floor((day - first) / 7) * 7;
    return [width * DAY, (width + 7) * DAY];
  }
  if (period !== 'day') return domain(model);
  const [low, high] = model.hours;
  return [day * DAY + low, day * DAY + high];
}
/* Overlapping tasks go to the first row with room. */
export function pack(tasks) {
  const ends = [];
  const rows = tasks.map((task) => {
    let row = ends.findIndex((end) => end <= task.start + 1e-9);
    if (row < 0) row = ends.length;
    ends[row] = task.end;
    return row;
  });
  return { rows, count: ends.length || 1 };
}
/* The most telling values to show first: the ones that change, names before numbers. */
export function defaultTracks(model, max = 6) {
  const who = new Set(model.performers.map((performer) => performer.id));
  const number = (series) => typeof series.points.at(-1).value === 'number';
  const live = [...model.series.values()].filter(
    (series) =>
      series.points.length > 1 &&
      series.points.some((point) => point.time >= model.start) &&
      !(who.has(series.object) && series.property === 'state')
  );
  const score = (series) =>
    (number(series) ? (series.points.length > 8 ? 60 : 4) : 10) +
    Math.min(series.points.length, 12) +
    (series.property === 'state' ? 14 : 0) -
    (/pressure/.test(series.property) ? 50 : 0);
  const top = live.sort((a, b) => score(b) - score(a)).slice(0, max);
  const order = [...new Set(top.map((s) => s.object))];
  return top
    .sort((a, b) => order.indexOf(a.object) - order.indexOf(b.object) || number(a) - number(b))
    .map((event) => event.key);
}
export const isNumber = (series) =>
  series.points.some((point) => typeof point.value === 'number') &&
  series.points.every((point) => typeof point.value === 'number' || point.value == null);
export { hhmm, DAY };
