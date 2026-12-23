/* The open project: its text, its history of edits, its run and its problems. Every change to a
   project's text passes through change(), whether it came from a form, a drag or the code editor. */
import { S, history, layoutOf, saveLayout } from './state.js';
import { ProjectStore } from './project-store.js';
import { parseTree, valueOf, rewrite } from './source-tools.js';
import { resolve, isValid } from './run.js';
import { defaultTracks, domain, dayRange } from './model.js';
import { readRules, runRules } from './custom-rules.js';
import { clamp } from './format.js';
import { toast } from './ui.js';

/* Filled in by app.js and source.js, so this module needs neither. */
export const hooks = { render() {}, place() {}, text() {}, trust: async () => false, entered() {} };
export const render = () => hooks.render();

/* A project's timeline in a few numbers, so the list can draw it without reading the project. */
export function summaryOf(m) {
  if (!m) return null;
  const order = new Map(m.performers.map((p, i) => [p.id, i]));
  const step = Math.ceil(m.timed.length / 240);
  return {
    tasks: m.tasks.length,
    performers: m.performers.length,
    t0: m.t0,
    t1: m.t1,
    days: m.multi ? Math.ceil(m.t1 / 1440) - Math.floor(m.t0 / 1440) : 0,
    problems: problems().filter((p) => p.severity !== 'info').length,
    range: domain(m),
    marks: m.timed
      .filter((_, i) => i % step === 0)
      .map((t) => [Math.round(t.start), Math.round(t.end), order.get(t.by) ?? -1, t.who?.slot ?? -1])
  };
}
export const store = new ProjectStore({
  trust: (o) => hooks.trust(o),
  validate: isValid,
  summary: (p) => (p === S.project ? summaryOf(S.m) : null),
  changed: () => hooks.render()
});

/* ---------- Problems ---------- */
/* Everything found: by the package, and by rules kept in the project's settings. */
export const problems = () =>
  S.custom.problems.length ? [...(S.m?.problems || []), ...S.custom.problems] : S.m?.problems || [];
export const openProblems = () => problems().filter((p) => p.severity !== 'info');
let ruleTimer;
let ruleRun = 0;
function checkOwnRules() {
  clearTimeout(ruleTimer);
  const mine = ++ruleRun;
  if (!S.m || !readRules(S.project.settings).rules.length) {
    S.custom = { problems: [], passed: [] };
    return;
  }
  ruleTimer = setTimeout(async () => {
    const r = await runRules(S.project.settings, S.m.sim);
    if (mine !== ruleRun) return;
    S.custom = {
      ...r,
      problems: r.problems.map((p) => ({ ...p, said: p.detail, key: `${p.metric_id}|${p.detail}` }))
    };
    render();
    store.note().catch(() => {});
  }, 150);
}

/* ---------- Running ---------- */
export function recompute() {
  const p = S.project;
  if (!p) return;
  const r = resolve(p.files, { seed: p.seed });
  S.behind = false;
  if (r.fault) {
    S.fault = { ...r.fault, doc: r.doc };
    S.stale = Boolean(S.m);
    return;
  }
  S.m = r.m;
  S.fault = null;
  S.stale = false;
  S.t = clamp(S.t, S.m.t0, S.m.t1);
  S.tracks = S.tracks
    ? S.tracks.filter((k) => S.m.series.has(k))
    : defaultTracks(S.m, innerHeight > 1000 ? 9 : 6);
  if (S.m.blocked) S.playing = false;
  checkOwnRules();
}

/* ---------- Changing text ---------- */
const settle = (files, o) => {
  hooks.text(files, o);
  store.touch();
};
/* next: the files that change. key: edits with the same key close together count as one. */
export function change(next, o = {}) {
  const files = S.project.files;
  const entry = { files: {}, sel: S.sel, key: o.key, at: Date.now() };
  for (const k in next)
    if (next[k] !== files[k]) {
      entry.files[k] = [files[k], next[k]];
      files[k] = next[k];
    }
  const changed = Object.keys(entry.files);
  if (!changed.length) return false;
  const last = history.past.at(-1);
  if (o.key && last?.key === o.key && entry.at - last.at < 900) {
    for (const k of changed) last.files[k] = [last.files[k]?.[0] ?? entry.files[k][0], next[k]];
    last.at = entry.at;
  } else {
    history.past.push(entry);
    if (history.past.length > 300) history.past.shift();
  }
  history.next.length = 0;
  settle(changed, o);
  return true;
}
/* A form or canvas edit. mutate gets a copy of the simulation; the smallest text change is worked out from the result. */
export function edit(mutate, o = {}) {
  let doc;
  try {
    doc = valueOf(parseTree(S.project.files.start));
  } catch (e) {
    toast(`Fix line ${e.line} of the Starting State first.`, { text: 'Open it', run: () => go('editor') });
    render();
    return undefined;
  }
  const value = mutate(doc.simulation, doc);
  const sources = o.sources?.() || {};
  if (change({ start: rewrite(S.project.files.start, doc), ...sources }, o)) recompute();
  render();
  return value;
}
function travel(from, to, n) {
  const e = from.pop();
  if (!e) return;
  to.push(e);
  for (const k in e.files) S.project.files[k] = e.files[k][n];
  settle(Object.keys(e.files), { flash: true });
  recompute();
  if (e.sel && !exists(e.sel)) S.sel = null;
  else if (e.sel && n === 0) S.sel = e.sel;
  if (S.sel && !exists(S.sel)) S.sel = null;
  render();
}
export const undo = () => travel(history.past, history.next, 0);
export const redo = () => travel(history.next, history.past, 1);
/* A change to the seed or settings: saved, but not part of undo. */
export function configure(next) {
  const p = S.project;
  Object.assign(p, next);
  store.touch();
  recompute();
  render();
}

/* ---------- Finding your place ---------- */
export function exists(sel) {
  const m = S.m;
  if (!m || !sel) return false;
  const has = (l) => l.some((x) => x.id === sel.id);
  return (
    {
      task: () => m.taskById.has(sel.id),
      object: () => m.byId.has(sel.id),
      location: () => has(m.locations),
      'digital-location': () => has(m.digital.locations),
      'digital-object': () => has(m.digital.objects),
      connection: () => has(m.digital.connections),
      display: () => has(m.displays),
      element: () => m.displays.some((d) => (d.rectangles || []).some((e) => e.id === sel.id))
    }[sel.kind]?.() || false
  );
}
const HOME = {
  task: 'process',
  object: 'objects',
  location: 'physical',
  'digital-location': 'digital',
  'digital-object': 'digital',
  connection: 'digital',
  display: 'displays',
  element: 'displays'
};
export function select(kind, id, o = {}) {
  S.sel = kind ? { kind, id, ...(o.ids ? { ids: o.ids } : {}) } : null;
  if (o.inspect) S.inspect = o.inspect;
  if (S.side === 'agent' && kind) S.side = 'inspector';
  if (kind === 'display') {
    S.display = id;
    S.displayScreen = '';
  }
  if (kind === 'element' && !o.ids)
    S.display =
      S.m.displays.find((d) => d.id === S.display && (d.rectangles || []).some((e) => e.id === id))?.id ||
      S.m.displays.find((d) => (d.rectangles || []).some((e) => e.id === id))?.id ||
      S.display;
  const shown =
    S.screen === 'model'
      ? S.view.model === HOME[kind] ||
        (kind === 'object' && /process|physical/.test(S.view.model)) ||
        (kind === 'task' && S.view.model === 'physical')
      : S.screen === 'simulate' && S.view.simulate === 'timeline' && /task|object/.test(kind);
  if (kind && !o.stay && !shown) {
    S.tool = 'select';
    S.screen = 'model';
    S.view.model = HOME[kind];
  }
  render();
}
export function go(screen, view) {
  /* Projects has a clock of its own, for the sample it plays. */
  const from = S.screen;
  if (screen === 'projects' && from !== 'projects') {
    saveLayout();
    S.kept = S.t;
    S.t = 516;
  } else if (screen !== 'projects' && from === 'projects' && S.kept != null) {
    S.t = S.kept;
    S.kept = null;
  }
  S.tool = 'select';
  S.screen = screen;
  if (view && S.view[screen]) S.view[screen] = view;
  if (screen === 'projects') {
    S.playing = false;
    refreshRows();
  }
  if (
    screen === 'model' &&
    S.sel &&
    HOME[S.sel.kind] !== S.view.model &&
    !(S.sel.kind === 'object' && S.view.model === 'physical')
  )
    S.sel = null;
  if (screen === 'simulate' && S.sel && !/task|object/.test(S.sel.kind)) S.sel = null;
  render();
  saveLayout();
}

/* ---------- Opening ---------- */
export function enter(p, o = {}) {
  history.past.length = history.next.length = 0;
  S.playing = false;
  clearTimeout(ruleTimer);
  ruleRun++;
  Object.assign(S, {
    project: p,
    m: null,
    fault: null,
    stale: false,
    sel: null,
    problem: null,
    range: null,
    tracks: null,
    period: 'day',
    t: 0,
    assets: [],
    custom: { problems: [], passed: [] },
    display: null,
    displayScreen: '',
    scope: 'whole',
    layer: '',
    lesson: o.lesson || null,
    notice: null,
    kept: null,
    tool: 'select',
    view: { model: 'process', simulate: 'timeline' },
    screen: o.screen || 'model'
  });
  recompute();
  const was = o.fresh ? null : layoutOf(p.id);
  if (was) {
    S.screen = o.screen || was.screen || 'model';
    S.view = { ...S.view, ...was.view };
    if (was.panes?.length) S.panes = was.panes;
    if (was.file) S.file = was.file;
    if (was.tracks?.length && S.m) S.tracks = was.tracks.filter((k) => S.m.series.has(k));
    if (was.period) S.period = was.period;
  }
  if (S.screen === 'projects') S.screen = 'model';
  if (S.m) {
    S.t = clamp(Number.isFinite(was?.t) ? was.t : S.m.t0, S.m.t0, S.m.t1);
    if (S.m.multi) S.range = dayRange(S.m, Math.floor(S.t / 1440), S.period);
  }
  hooks.entered(p);
  if (!S.lesson) store.note().catch(() => {});
  render();
}
export async function refreshRows() {
  const rows = await store.list();
  await store.findOld().catch(() => {});
  S.rows = rows;
  S.old = store.old;
  render();
}
export async function refreshAssets() {
  const p = S.project;
  if (!p || p.place === 'sample' || p.place === 'lesson') {
    S.assets = [];
    return;
  }
  const list = await store.assets(p).catch(() => []);
  if (S.project === p) {
    S.assets = list;
    render();
  }
}
export { S, history, saveLayout };
