/* Reads a resolved run into what the views draw. No WorkSpec rule is evaluated here. */
import { humanise, hhmm, initials, sentence, symbol } from './format.js';
import { DAY, frame, dayName, clockAt } from './calendar.js';

export const KEY = '\u0000';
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
  const f = frame(sim);
  const off = f.offset;
  const list = (v) => (Array.isArray(v) ? v.filter((x) => x && typeof x === 'object') : []);
  const objects = list(sim.world?.objects);
  const locations = list(sim.world?.layout?.locations || sim.world?.locations);
  const authored = list(sim.process?.tasks);
  const refs = result?.changesAnalysis?.taskReferences || run?.changesAnalysis?.taskReferences || [];
  const byId = new Map(objects.map((o) => [o.id, o]));

  /* What happened: one series for each property of each object, and when each object existed. */
  const series = new Map();
  const life = new Map();
  const statuses = new Map();
  const last = new Map();
  const seen = new Map();
  const history = run?.history || [];
  history.forEach((h, i) => {
    if (i + 1 < history.length && history[i + 1].time === h.time) return;
    const at = h.time == null ? -Infinity : h.time - off;
    for (const [id, o] of h.state.objects) {
      if (seen.get(id) === o) continue;
      if (!seen.has(id) || seen.get(id) === null) {
        if (!life.has(id)) life.set(id, []);
        life.get(id).push([at, true]);
      }
      seen.set(id, o);
      if (!byId.has(id)) byId.set(id, { ...o, id, made: i > 0 });
      const values = { ...(o.properties || {}), location: o.location };
      for (const k in values) {
        const key = id + KEY + k;
        const v = values[k];
        const s = typeof v === 'object' ? JSON.stringify(v) : v;
        if (last.has(key) ? last.get(key) === s : v === undefined) continue;
        last.set(key, s);
        if (!series.has(key)) series.set(key, { key, object: id, property: k, points: [] });
        series.get(key).points.push({ t: at, v });
      }
    }
    for (const [id, o] of seen)
      if (o && !h.state.objects.has(id)) {
        seen.set(id, null);
        life.get(id).push([at, false]);
      }
    for (const [id, s] of h.state.statuses || []) {
      const line = statuses.get(id) || statuses.set(id, []).get(id);
      if (line.at(-1)?.[1] !== s) line.push([at, s]);
    }
  });
  const place = (id) => locations.find((l) => l.id === id)?.name || humanise(id);
  const nameOf = (id) => byId.get(id)?.name || humanise(id);

  const task = (d, timing) => {
    const ok = Number.isFinite(timing?.start);
    const start = ok ? timing.start - off : null;
    const end = ok ? (timing.completion ?? timing.end) - off : null;
    const source = taskSource(text.changes, refs, d.id);
    const by = typeof d.actor_id === 'string' ? d.actor_id : '';
    return {
      id: d.id,
      raw: d,
      name: d.name || taskName(d.id, start ?? 0),
      emoji: symbol(d.emoji),
      start,
      end,
      duration: timing?.duration ?? 0,
      ok,
      by,
      chosen: d.actor_id && !by,
      performer: by ? nameOf(by) : d.actor_id ? 'Chosen at run time' : 'No performer',
      location: d.location,
      all: Array.isArray(d.depends_on)
        ? d.depends_on
        : typeof d.depends_on === 'string'
          ? [d.depends_on]
          : list0(d.depends_on?.all),
      any: list0(d.depends_on?.any),
      fixed: d.start != null,
      reservations: list(d.reservations),
      source,
      effects: (source?.text.match(/\b(?:set|change|move|create|remove)\(/g) || []).length,
      line: statuses.get(d.id),
      error: timing?.error
    };
  };
  const tasks = authored.map((d) => task(d, run?.timings?.get(d.id)));
  /* Work created during the run exists only there. */
  const known = new Set(authored.map((t) => t.id));
  for (const [id, timing] of run?.timings || [])
    if (!known.has(id) && timing.resolved)
      tasks.push({ ...task(run.index?.tasks?.get?.(id) || { id }, timing), made: true });
  tasks.forEach((t, i) => {
    t.i = i;
  });
  tasks.sort((a, b) => (a.start ?? 1e15) - (b.start ?? 1e15) || a.end - b.end || a.i - b.i);
  const timed = tasks.filter((t) => t.ok);
  const taskById = new Map(tasks.map((t) => [t.id, t]));

  /* Lanes follow the order people first work. Colours and initials follow the order of the Starting
     State, so moving a task never gives someone a new colour. */
  const performers = [];
  const tags = new Set();
  const order = [...byId.keys()];
  const rank = (id) => order.indexOf(id) + 1 || 1e9;
  for (const t of tasks)
    if (t.by && !performers.some((p) => p.id === t.by))
      performers.push({ id: t.by, name: nameOf(t.by), type: byId.get(t.by)?.type });
  [...performers]
    .sort((a, b) => rank(a.id) - rank(b.id))
    .forEach((p, slot) => {
      let tag = initials(p.name);
      let n = 1;
      while (tags.has(tag)) tag = [...tag][0] + ++n;
      tags.add(tag);
      Object.assign(p, { slot, tag });
    });
  const slots = new Map(performers.map((p) => [p.id, p]));
  for (const p of performers) {
    p.tasks = timed.filter((t) => t.by === p.id);
    p.busy = union(p.tasks);
  }
  for (const t of tasks) t.who = slots.get(t.by);

  const t0 = timed.length ? Math.min(...timed.map((t) => t.start)) : 480;
  const t1 = Math.max(
    t0,
    limit ?? 0,
    Number.isFinite(run?.resolvedThrough) ? run.resolvedThrough - off : 0,
    ...timed.map((t) => t.end)
  );
  const hours = timed.length
    ? [
        Math.floor(Math.min(...timed.map((t) => mod(t.start))) / 30) * 30,
        Math.min(DAY, Math.ceil(Math.max(...timed.map((t) => mod(t.start) + t.end - t.start)) / 30) * 30 + 30)
      ]
    : [0, DAY];
  const events = [];
  for (const s of series.values())
    s.points.forEach((p, i) => {
      if (i && p.t >= t0)
        events.push({ t: p.t, object: s.object, property: s.property, from: s.points[i - 1].v, to: p.v });
    });
  events.sort((a, b) => a.t - b.t);
  const names = (text) =>
    String(text || '').replace(/'([a-z][a-z0-9_]*)'/g, (all, id) => {
      const n = taskById.get(id)?.name || byId.get(id)?.name || locations.find((l) => l.id === id)?.name;
      return n ? `“${n}”` : all;
    });
  const edges = timed.flatMap((t) => [t.start, t.end]);
  const problems = grouped(
    (result?.problems || []).map((p) => ({
      ...p,
      time: minute(p.violation?.time ?? p.context?.time, off),
      objects:
        p.violation?.objects || p.context?.objects || (p.context?.object_id ? [p.context.object_id] : [])
    }))
  );
  /* The package names things by ID. People know them by name. */
  for (const p of problems)
    p.said =
      (p.metric_id === 'generator.execution.failed'
        ? `The Generator stopped: ${names(p.detail)}`
        : names(p.detail)) || sentence(p.title);
  return {
    doc,
    sim,
    run,
    frame: f,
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
    t0,
    t1,
    hours,
    /* Playback redraws only when it crosses one of these. */
    beats: Float64Array.from([...new Set([...edges, ...events.map((e) => e.t)])].sort((a, b) => a - b)),
    moments: [...new Set([...edges, ...events.filter((e) => typeof e.to !== 'number').map((e) => e.t)])].sort(
      (a, b) => a - b
    ),
    multi: t1 - t0 > DAY || t0 >= DAY,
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
const list0 = (v) => (Array.isArray(v) ? v.filter((x) => typeof x === 'string') : []);
const mod = (t) => ((t % DAY) + DAY) % DAY;
const minute = (t, off) => (Number.isFinite(t) ? t - off : null);
const union = (tasks) => {
  let total = 0;
  let end = -Infinity;
  for (const t of [...tasks].sort((a, b) => a.start - b.start)) {
    total += Math.max(0, t.end - Math.max(t.start, end));
    end = Math.max(end, t.end);
  }
  return total;
};
/* day_3_bob_arrives, on day 3, is just "Bob arrives". */
function taskName(id, start) {
  const m = String(id).match(/^day_?(\d+)_(.+)$/i);
  return m && +m[1] === Math.floor(start / DAY) + 1 ? humanise(m[2]) : humanise(id);
}

/* The same fault found at many times is one problem, first seen at one time. */
function grouped(problems) {
  const out = new Map();
  for (const p of problems) {
    const k = [
      p.metric_id,
      p.severity,
      p.detail,
      p.violation ? p.instance : p.time == null ? p.instance : ''
    ].join('|');
    const had = out.get(k);
    if (had) {
      had.times.push(p.time);
      continue;
    }
    out.set(k, { ...p, times: p.time == null ? [] : [p.time] });
  }
  /* A run that stopped early explains the problems that follow from it. */
  const rank = { error: 0, warning: 1 };
  const limits = (p) => +p.metric_id.startsWith('runtime.execution');
  return [...out.values()]
    .sort(
      (a, b) =>
        (rank[a.severity] ?? 2) - (rank[b.severity] ?? 2) ||
        limits(b) - limits(a) ||
        (a.time ?? -1) - (b.time ?? -1)
    )
    .map((p, n) => ({ ...p, n, key: `${p.metric_id}|${p.instance}|${p.detail}` }));
}
export const open = (m) => m.problems.filter((p) => p.severity !== 'info');

/* The constraint functions as written: id, the comment above, and where to find it. */
export function constraints(source, problems = []) {
  const out = [];
  const re =
    /^[ \t]*(?:WorkSpec\.constraint\(\s*)?(['"])([\w.:-]+)\1\s*[:,]\s*(?:async\s*)?(?:\(|function\b|[A-Za-z_$][\w$]*\s*=>)/gm;
  for (const m of String(source || '').matchAll(re)) {
    const before = source.slice(0, m.index).split('\n').slice(0, -1);
    const notes = [];
    while (before.length && /^\s*\/\//.test(before.at(-1)))
      notes.unshift(before.pop().replace(/^\s*\/\/\s?/, ''));
    out.push({
      id: m[2],
      note: notes
        .join(' ')
        .replace(/^Intent:\s*/, '')
        .trim(),
      at: m.index + m[0].indexOf(m[1]),
      problem: problems.find((p) => p.metric_id === m[2])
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
    const c = changes[i];
    if (quote) {
      if (c === '\\') i++;
      else if (c === quote) quote = '';
      continue;
    }
    if (c === '/' && changes[i + 1] === '/') {
      i = changes.indexOf('\n', i);
      if (i < 0) i = changes.length;
      continue;
    }
    if (c === '/' && changes[i + 1] === '*') {
      i = changes.indexOf('*/', i) + 1;
      if (!i) i = changes.length;
      continue;
    }
    if (c === "'" || c === '"' || c === '`') quote = c;
    else if (c === '(') depth++;
    else if (c === ')' && !--depth) {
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
export const valueAt = (s, t) => {
  const p = s.points;
  let lo = 0;
  let hi = p.length - 1;
  let at = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (p[mid].t <= t) {
      at = mid;
      lo = mid + 1;
    } else hi = mid - 1;
  }
  return p[at];
};
export const value = (m, id, property, t) => valueAt(m.series.get(id + KEY + property) || NONE, t)?.v;
export const whereIs = (m, id, t) => {
  const s = m.series.get(id + KEY + 'location');
  const p = s && valueAt(s, t);
  return p ? p.v : m.byId.get(id)?.location;
};
export const exists = (m, id, t) => {
  const line = m.life.get(id);
  if (!line) return !m.run;
  let on = false;
  for (const [at, v] of line) {
    if (at > t) break;
    on = v;
  }
  return on;
};
export const objectAt = (m, id, t) =>
  [...m.series.values()]
    .filter((s) => s.object === id)
    .map((s) => ({ ...s, now: valueAt(s, t) }))
    .filter((s) => s.now);
export function status(task, t) {
  if (task.line) {
    let s = 'pending';
    for (const [at, v] of task.line) {
      if (at > t) break;
      s = v;
    }
    if (s === 'pending' && !task.ok) return 'unscheduled';
    return STATUS[s] || s;
  }
  return !task.ok ? 'unscheduled' : t < task.start ? 'upcoming' : t >= task.end ? 'done' : 'active';
}
export const progress = (task, t) =>
  !task.ok || /blocked|skipped|cancelled/.test(status(task, Infinity))
    ? 0
    : Math.min(1, Math.max(0, (t - task.start) / (task.end - task.start || 1e-6)));
export const beat = (m, t) => {
  const b = m.beats;
  let lo = 0;
  let hi = b.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (b[mid] <= t) lo = mid + 1;
    else hi = mid;
  }
  return lo;
};
export const label = (m, t) =>
  m.multi ? `${dayName(m.frame, Math.floor((t + 1e-6) / DAY))}, ${clockAt(m.frame, t)}` : clockAt(m.frame, t);

/* ---------- Axes ----------
   One axis serves the dock, the timeline and every track, so one playhead can cross them all. */
export function axis(a, b, width) {
  const span = b - a || 1;
  const step =
    [1, 2, 5, 10, 15, 30, 60, 120, 180, 360, 720, 1440, 2880, 10080].find(
      (s) => (s / span) * width >= (s >= DAY ? 44 : 60)
    ) || 10080;
  const ticks = [];
  for (let t = Math.ceil(a / step - 1e-9) * step; t <= b; t += step) ticks.push(t);
  return { a, b, step, ticks, x: (t) => ((t - a) / span) * 100 };
}
export function domain(m) {
  if (m.multi)
    return [Math.floor(m.t0 / DAY) * DAY, Math.max(Math.ceil(m.t1 / DAY), Math.floor(m.t0 / DAY) + 1) * DAY];
  const span = m.t1 - m.t0 || 60;
  const pad = Math.min(span * 0.012, 12);
  const q = span > 480 ? 10 : 5;
  return [Math.floor((m.t0 - pad) / q) * q, Math.ceil((m.t0 + span + pad) / q) * q];
}
/* One day or one week. Every day shows the same hours, so days can be compared. */
export function dayRange(m, day, period = 'day') {
  const first = Math.floor(m.t0 / DAY);
  if (period === 'week') {
    const w = first + Math.floor((day - first) / 7) * 7;
    return [w * DAY, (w + 7) * DAY];
  }
  if (period !== 'day') return domain(m);
  const [lo, hi] = m.hours;
  return [day * DAY + lo, day * DAY + hi];
}
/* Overlapping tasks go to the first row with room. */
export function pack(tasks) {
  const ends = [];
  const rows = tasks.map((t) => {
    let r = ends.findIndex((e) => e <= t.start + 1e-9);
    if (r < 0) r = ends.length;
    ends[r] = t.end;
    return r;
  });
  return { rows, count: ends.length || 1 };
}
/* The most telling values to show first: the ones that change, names before numbers. */
export function defaultTracks(m, max = 6) {
  const who = new Set(m.performers.map((p) => p.id));
  const number = (s) => typeof s.points.at(-1).v === 'number';
  const live = [...m.series.values()].filter(
    (s) =>
      s.points.length > 1 &&
      s.points.some((p) => p.t >= m.t0) &&
      !(who.has(s.object) && s.property === 'state')
  );
  const score = (s) =>
    (number(s) ? (s.points.length > 8 ? 60 : 4) : 10) +
    Math.min(s.points.length, 12) +
    (s.property === 'state' ? 14 : 0) -
    (/pressure/.test(s.property) ? 50 : 0);
  const top = live.sort((a, b) => score(b) - score(a)).slice(0, max);
  const order = [...new Set(top.map((s) => s.object))];
  return top
    .sort((a, b) => order.indexOf(a.object) - order.indexOf(b.object) || number(a) - number(b))
    .map((s) => s.key);
}
export const isNumber = (s) =>
  s.points.some((p) => typeof p.v === 'number') &&
  s.points.every((p) => typeof p.v === 'number' || p.v == null);
export { hhmm, DAY };
