/* Reads a resolved run into what the views draw. No WorkSpec rule is evaluated here. */
import { humanise, hhmm, sentence, symbol, tagFor } from './format.js';
import { baseType, isPerformer } from './edit.js';
import { DAY, frame, dayName, clockAt } from './calendar.js';
import { taskSources, constraints } from './code-scan.js';
import { plainly } from './wording.js';
import { clashKey, eachClash } from './clashes.js';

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
    const sources = taskSources(text.changes, refs, definition.id);
    const [source = null] = sources;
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
      effects: sources.flatMap(({ text }) => text.match(/\b(?:set|change|move|create|remove)\(/g) || [])
        .length,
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
  const tags = new Map();
  const order = [...byId.keys()];
  const rank = (id) => order.indexOf(id) + 1 || 1e9;
  for (const task of tasks)
    if (task.performerId && !performers.some((performer) => performer.id === task.performerId))
      performers.push({
        id: task.performerId,
        name: nameOf(task.performerId),
        type: byId.get(task.performerId)?.type
      });
  /* Everyone who could work gets initials, people first, so a first task changes nobody else's. */
  const could = [...byId.values()].filter((object) => isPerformer(sim, object.type));
  const isActor = (object) => baseType(sim, object.type) === 'actor';
  const tag = (id) => tags.get(id) || tags.set(id, tagFor(nameOf(id), new Set(tags.values()))).get(id);
  for (const object of [...could.filter(isActor), ...could.filter((object) => !isActor(object))])
    tag(object.id);
  /* People without a task are kept apart, so they can be given one. They have their colour already. */
  const idle = objects
    .filter((object) => isActor(object) && !performers.some((performer) => performer.id === object.id))
    .map((object) => ({ id: object.id, name: nameOf(object.id), type: object.type }));
  const everyone = [...performers, ...idle];
  [...everyone]
    .sort((a, b) => rank(a.id) - rank(b.id))
    .forEach((performer, slot) => Object.assign(performer, { slot, tag: tag(performer.id) }));
  const slots = new Map(everyone.map((performer) => [performer.id, performer]));
  for (const performer of everyone) {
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
  const problems = joined(
    grouped(
      (result?.problems || []).flatMap(eachClash).map((found) => ({
        ...found,
        time: minute(found.violation?.time ?? found.context?.time, off),
        objects:
          found.violation?.objects ||
          found.context?.objects ||
          (found.context?.object_id ? [found.context.object_id] : [])
      }))
    )
  );
  const multi = end - start > DAY || start >= DAY;
  const span = (from, to) => between({ multi, frame: timeFrame }, from - off, to - off);
  const valueIn = (id, property, time) => valueAt(series.get(id + SEPARATOR + property) || NONE, time)?.value;
  /* The package names things by ID. People know them by name. */
  for (const problem of problems.flatMap((lead) => [lead, ...lead.also])) {
    problem.tasks = tasksIn(problem).filter((id) => taskById.has(id));
    problem.original =
      (problem.metric_id === 'generator.execution.failed'
        ? `The Generator stopped: ${names(problem.detail)}`
        : names(problem.detail)) || sentence(problem.title);
    problem.message =
      plainly(problem, { taskById, byId, nameOf, span, placeOf: place, valueOf: valueIn, end }) ||
      problem.original;
  }
  followed(problems, taskById);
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
    everyone,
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
    multi,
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

/* The package's name for the one problem that stops playback. */
export const BLOCKING = 'temporal.scheduling.dependency_violation';

/* A task that cannot start only because another one failed. */
const KNOCK_ON = 'timing.resolution.dependency_unresolved';

/* The same fault found at many times is one problem, first seen at one time. */
function grouped(problems) {
  const out = new Map();
  for (const problem of problems) {
    const key = [
      problem.metric_id,
      problem.severity,
      problem.detail,
      clashKey(problem) || (problem.violation || problem.time == null ? problem.instance : '')
    ].join('|');
    const had = out.get(key);
    if (had) {
      had.times.push(problem.time);
      continue;
    }
    out.set(key, { ...problem, times: problem.time == null ? [] : [problem.time] });
  }
  /* A run that stopped early explains the problems that follow from it. Then what
     blocks playback. Tasks that only wait for a broken one come after what broke it. */
  const rank = { error: 0, warning: 1 };
  const weight = ({ metric_id: id }) =>
    id.startsWith('runtime.execution') ? 3 : id === BLOCKING ? 2 : id === KNOCK_ON ? 0 : 1;
  return [...out.values()]
    .sort(
      (a, b) =>
        (rank[a.severity] ?? 2) - (rank[b.severity] ?? 2) ||
        weight(b) - weight(a) ||
        (a.time ?? -1) - (b.time ?? -1)
    )
    .map((problem, index) => ({
      ...problem,
      key: [problem.metric_id, problem.instance, problem.detail, clashKey(problem)].join('|')
    }));
}
/* The files that the package could not load, by the Problem that says so. */
export const UNREAD = {
  'changes.compile.failed': 'changes',
  'generator.compile.failed': 'generator',
  'constraint.compile.failed': 'constraints'
};
/* A task that waits for a broken one cannot start either. `after` is the key of the Problem at the head of
   that chain, found along the tasks each one waits for. And a rule says nothing about a run that left a
   whole file out. */
function followed(problems, taskById) {
  const unread = problems.find((problem) => UNREAD[problem.metric_id]);
  for (const problem of unread ? problems : []) if (problem.violation) problem.after = unread.key;
  const knock = (problem) => problem.metric_id === KNOCK_ON;
  const heads = problems.filter(
    (problem) => problem.severity === 'error' && !problem.violation && !knock(problem)
  );
  for (const problem of problems.filter(knock)) {
    const seen = new Set(problem.tasks);
    for (const id of seen) {
      const head = heads.find((head) => head.tasks.includes(id));
      if (head) {
        problem.after = head.key;
        break;
      }
      const task = taskById.get(id);
      for (const next of [...(task?.all || []), ...(task?.any || [])]) seen.add(next);
    }
  }
}
/* The tasks that a problem is about: the one that has it, those it clashes with, and those behind it. */
const tasksIn = ({ context, violation }) => [
  ...new Set(
    [
      context?.task_id,
      ...(context?.conflicting_tasks || []),
      ...(Array.isArray(violation?.tasks) ? violation.tasks : []),
      ...(context?.causes || []).map((cause) => cause.task_id)
    ].filter((id) => typeof id === 'string')
  )
];
/* WorkSpec can report one missing value in several ways. Problems about the same field of the same task
   are one thing to fix, so the first leads and carries the others in `also`. None is dropped. */
const FIELD = /^\/simulation\/.+\/\d+\/\w+$/;
function joined(problems) {
  const out = [];
  const leads = new Map();
  for (const problem of problems) {
    const same =
      problem.time == null && FIELD.test(problem.instance)
        ? `${problem.severity}|${problem.instance}|${problem.context?.task_id || ''}`
        : clashKey(problem);
    const lead = same && leads.get(same);
    if (lead) {
      lead.also.push(problem);
      continue;
    }
    const entry = { ...problem, also: [] };
    out.push(entry);
    if (same) leads.set(same, entry);
  }
  return out;
}
export const open = (m) => m.problems.filter((problem) => problem.severity !== 'info');

/* The time between someone's first and last task when they have no work. */
export const idleTime = ({ tasks, busy }) =>
  tasks.length ? Math.max(...tasks.map((task) => task.end)) - tasks[0].start - busy : 0;
/* The part of the whole run in which a performer works, in percent. */
export const busyShare = (model, performer) =>
  Math.round((performer.busy / (model.end - model.start || 1)) * 100);

/* ---------- Reading a moment ---------- */
/* A plan is kept in pixels. This many make a metre. */
export const ppu = (model) => model.sim.world?.layout?.meta?.pixels_per_unit || 20;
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
/* Tells which tasks a search means. Every word must be in the task's name, ID, performer, day, time or
   description, and "day 3" is one day and no other. */
export function taskFinder(model, query) {
  const day = model.multi && query.match(/\bday\s*(\d+)\b/i);
  const words = (day ? query.replace(day[0], ' ') : query).toLowerCase().split(/\s+/).filter(Boolean);
  return (task) => {
    if (day && !(task.scheduled && Math.floor(task.start / DAY) === day[1] - 1)) return false;
    const when = task.scheduled
      ? `${label(model, task.start)} ${dayName(model.frame, Math.floor(task.start / DAY), 'long')}`
      : '';
    const text =
      `${task.name} ${task.id} ${task.performerName} ${task.raw.description || ''} ${when}`.toLowerCase();
    return words.every((word) => text.includes(word));
  };
}
/* A stretch of time, with its day only where that is not clear. */
export const between = (model, from, to) =>
  `${label(model, from)} to ${model.multi && Math.floor(to / DAY) !== Math.floor(from / DAY) ? label(model, to) : clockAt(model.frame, to)}`;
export { hhmm, DAY };
