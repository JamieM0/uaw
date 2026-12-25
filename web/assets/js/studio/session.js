/* The open project: its text, its history of edits, its run and its problems. Every change to a
   project's text passes through change(), whether it came from a form, a drag or the code editor. */
import { studio, history, layoutOf, saveLayout } from './state.js';
import { ProjectStore } from './project-store.js';
import { parseTree, valueOf, rewrite } from './source-tools.js';
import { resolve, isValid } from './run.js';
import { nameEdit } from './edit-names.js';
import { readRules, runRules } from './custom-rules.js';
import { clamp } from './format.js';
import { domain, dayRange } from './time-axis.js';
import { confirm, hush, submitting, toast } from './layers.js';
import { reject } from './field-errors.js';

/* Filled in by app.js and source.js, so this module needs neither. */
export const hooks = {
  render() {},
  place() {},
  text() {},
  settle() {},
  clashed() {},
  openFault() {},
  trust: async () => false,
  entered() {}
};
export const render = () => hooks.render();

/* A project's timeline in a few numbers, so the list can draw it without reading the project. */
export function summaryOf(model) {
  if (!model) return null;
  const order = new Map(model.performers.map((performer, index) => [performer.id, index]));
  const step = Math.ceil(model.timed.length / 240);
  return {
    tasks: model.tasks.length,
    performers: model.performers.length,
    start: model.start,
    end: model.end,
    days: model.multi ? Math.ceil(model.end / 1440) - Math.floor(model.start / 1440) : 0,
    problems: toFix().length,
    range: domain(model),
    marks: model.timed
      .filter((_, index) => index % step === 0)
      .map((task) => [
        Math.round(task.start),
        Math.round(task.end),
        order.get(task.performerId) ?? -1,
        task.performer?.slot ?? -1
      ])
  };
}
export const store = new ProjectStore({
  trust: (o) => hooks.trust(o),
  validate: isValid,
  summary: (p) => (p === studio.project ? summaryOf(studio.model) : null),
  changed: () => hooks.render(),
  settle: () => hooks.settle(),
  loaded: reloaded,
  clashed: (project, error) => hooks.clashed(project, error),
  heard: () => (studio.screen === 'projects' ? refreshRows() : refreshAssets())
});
/* A newer version was read from where the project is kept. It becomes one step of undo, like any edit. */
function reloaded(project, files, { tab }) {
  if (project !== studio.project) return;
  change(files, { flash: true, stored: true });
  recompute();
  tidy();
  render();
  toast(tab ? 'Loaded the changes made in another tab.' : 'Loaded the changes made outside Studio.');
}

/* ---------- Problems ---------- */
/* Everything found: by the package, and by rules kept in the project's settings. */
export const problems = () =>
  studio.ownRules.problems.length
    ? [...(studio.model?.problems || []), ...studio.ownRules.problems]
    : studio.model?.problems || [];
export const openProblems = () => problems().filter((problem) => problem.severity !== 'info');
/* What there is to put right: a Problem that only follows from another one goes away with it. */
export const toFix = () => openProblems().filter((problem) => !problem.after);
let ruleTimer;
let ruleRun = 0;
function checkOwnRules() {
  clearTimeout(ruleTimer);
  const mine = ++ruleRun;
  if (!studio.model || !readRules(studio.project.settings).rules.length) {
    studio.ownRules = { problems: [], passed: [] };
    return;
  }
  ruleTimer = setTimeout(async () => {
    const outcome = await runRules(studio.project.settings, studio.model.sim);
    if (mine !== ruleRun) return;
    studio.ownRules = {
      ...outcome,
      problems: outcome.problems.map((problem) => ({
        ...problem,
        message: problem.detail,
        original: problem.detail,
        also: [],
        key: `${problem.metric_id}|${problem.detail}`
      }))
    };
    render();
    store.note().catch(() => {});
  }, 150);
}

/* ---------- Running ---------- */
export function recompute() {
  const project = studio.project;
  if (!project) return;
  const outcome = resolve(project.files, { seed: project.seed });
  studio.needsCheck = false;
  if (outcome.fault) {
    studio.fault = { ...outcome.fault, doc: outcome.doc };
    studio.stale = Boolean(studio.model);
    return;
  }
  studio.model = outcome.model;
  studio.fault = null;
  studio.stale = false;
  studio.time = clamp(studio.time, studio.model.start, studio.model.end);
  studio.tracks = studio.tracks?.filter((key) => studio.model.series.has(key)) ?? null;
  if (studio.model.blocked) studio.playing = false;
  checkOwnRules();
}

/* ---------- Changing text ---------- */
const settle = (files, options) => {
  hooks.text(files, options);
  if (!options.stored) store.touch({ typed: options.typed });
};
/* next: the files that change. key: edits with the same key close together count as one. was: what was
   selected before, for an edit that gives the selected thing another ID. */
export function change(next, options = {}) {
  const files = studio.project.files;
  const entry = {
    files: {},
    selection: options.was || studio.selection,
    then: options.was && studio.selection,
    key: options.key,
    at: Date.now()
  };
  for (const part in next)
    if (next[part] !== files[part]) {
      entry.files[part] = [files[part], next[part]];
      files[part] = next[part];
    }
  const changed = Object.keys(entry.files);
  if (!changed.length) return false;
  const last = history.past.at(-1);
  if (options.key && last?.key === options.key && entry.at - last.at < 900) {
    for (const key of changed) last.files[key] = [last.files[key]?.[0] ?? entry.files[key][0], next[key]];
    last.at = entry.at;
    delete last.name;
  } else {
    history.past.push(entry);
    if (history.past.length > 300) history.past.shift();
  }
  history.next.length = 0;
  settle(changed, options);
  return true;
}
/* The mistake that stops the Starting State from being read, if there is one. */
function mistake() {
  try {
    parseTree(studio.project.files.start);
    return null;
  } catch (error) {
    return error;
  }
}
/* A form that changes the Starting State opens only while that file can be read. What someone typed
   into it would be lost otherwise. */
export function editable() {
  const error = mistake();
  if (!error) return true;
  confirm({
    title: `Fix line ${error.line} first`,
    text: `Studio cannot read the Starting State: ${error.message} Nothing can be added until that line is right.`,
    yes: `Open line ${error.line}`,
    danger: false
  }).then((yes) => yes && hooks.openFault());
  return false;
}
/* A form or canvas edit. mutate gets a copy of the simulation; the smallest text change is worked out from the result. */
export function edit(mutate, options = {}) {
  let doc;
  try {
    doc = valueOf(parseTree(studio.project.files.start));
  } catch (error) {
    const why = `Fix line ${error.line} of the Starting State first.`;
    /* A form stays open with what is in it, and so does a field. Anything else gets a message. */
    if (submitting()) throw new Error(`${why} What you entered stays here.`);
    if (!reject(`${why} Then press Enter here.`))
      toast(why, { text: `Open line ${error.line}`, run: () => hooks.openFault() });
    render();
    return undefined;
  }
  const value = mutate(doc.simulation, doc);
  const sources = options.sources?.() || {};
  if (change({ start: rewrite(studio.project.files.start, doc), ...sources }, options)) recompute();
  render();
  return value;
}
/* What Undo and Redo would do next, such as “move Bake bread”, or nothing. */
const named = (entry) => entry && (entry.name ??= nameEdit(entry.files));
export const undoes = () => named(history.past.at(-1));
export const redoes = () => named(history.next.at(-1));
function travel(from, to, side) {
  const entry = from.pop();
  if (!entry) return;
  /* A message about the edit, and its Undo button, are out of date now. */
  hush();
  to.push(entry);
  for (const key in entry.files) studio.project.files[key] = entry.files[key][side];
  settle(Object.keys(entry.files), { flash: true });
  recompute();
  const chosenThen = side ? entry.then : entry.selection;
  if (chosenThen) studio.selection = chosenThen;
  if (chosenThen?.kind === 'display') studio.displayId = chosenThen.id;
  tidy();
  render();
  toast(`${side ? 'Redone' : 'Undone'}: ${named(entry)}.`);
}
export const undo = () => travel(history.past, history.next, 0);
export const redo = () => travel(history.next, history.past, 1);
/* A change to the seed or settings: saved, but not part of undo. */
export function configure(next) {
  const project = studio.project;
  Object.assign(project, next);
  store.touch();
  recompute();
  render();
}

/* ---------- Finding your place ---------- */
export function exists(sel) {
  const model = studio.model;
  if (!model || !sel) return false;
  const has = (l) => l.some((x) => x.id === sel.id);
  return (
    {
      task: () => model.taskById.has(sel.id),
      object: () => model.byId.has(sel.id),
      location: () => has(model.locations),
      'digital-location': () => has(model.digital.locations),
      'digital-object': () => has(model.digital.objects),
      connection: () => has(model.digital.connections),
      display: () => has(model.displays),
      element: () =>
        model.displays.some((display) => (display.rectangles || []).some((element) => element.id === sel.id))
    }[sel.kind]?.() || false
  );
}
/* The IDs of everything selected, of one kind or of any. Something that has gone since is left out. */
export function chosen(kind) {
  const now = studio.selection;
  if (!now || (kind && now.kind !== kind)) return [];
  return (now.ids || [now.id]).filter((id) => exists({ kind: now.kind, id }));
}
/* After an edit that was undone or made elsewhere, some of what was selected may be gone. */
function tidy() {
  if (!studio.selection) return;
  const ids = chosen();
  const { kind, id } = studio.selection;
  studio.selection = !ids.length
    ? null
    : { kind, id: ids.includes(id) ? id : ids[0], ...(ids.length > 1 ? { ids } : {}) };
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
export function select(kind, id, options = {}) {
  studio.selection = kind ? { kind, id, ...(options.ids ? { ids: options.ids } : {}) } : null;
  if (options.inspect) studio.inspect = options.inspect;
  if (studio.sidePanel === 'agent' && kind) studio.sidePanel = 'inspector';
  if (kind === 'display') {
    studio.displayId = id;
    studio.displayScreen = '';
  }
  if (kind === 'element' && !options.ids)
    studio.displayId =
      studio.model.displays.find(
        (display) =>
          display.id === studio.displayId && (display.rectangles || []).some((element) => element.id === id)
      )?.id ||
      studio.model.displays.find((display) => (display.rectangles || []).some((element) => element.id === id))
        ?.id ||
      studio.displayId;
  const shown =
    studio.screen === 'model'
      ? studio.view.model === HOME[kind] ||
        (kind === 'object' && /process|physical/.test(studio.view.model)) ||
        (kind === 'task' && studio.view.model === 'physical')
      : studio.screen === 'simulate' && studio.view.simulate === 'timeline' && /task|object/.test(kind);
  if (kind && !options.stay && !shown) {
    studio.tool = 'select';
    studio.screen = 'model';
    studio.view.model = HOME[kind];
  }
  render();
}
export function goTo(screen, view) {
  /* Projects has a clock of its own, for the sample it plays. */
  const from = studio.screen;
  if (screen === 'projects' && from !== 'projects') {
    saveLayout();
    studio.keptTime = studio.time;
    studio.time = 516;
  }
  studio.tool = 'select';
  studio.screen = screen;
  if (view && studio.view[screen]) studio.view[screen] = view;
  if (screen === 'projects') {
    studio.playing = false;
    refreshRows();
  }
  if (
    screen === 'model' &&
    studio.selection &&
    HOME[studio.selection.kind] !== studio.view.model &&
    !(studio.selection.kind === 'object' && studio.view.model === 'physical')
  )
    studio.selection = null;
  if (screen === 'simulate' && studio.selection && !/task|object/.test(studio.selection.kind))
    studio.selection = null;
  /* Only the lists and the timeline can show several tasks or objects as selected. */
  const { kind, id, ids } = studio.selection || {};
  if (ids && /task|object/.test(kind) && screen === 'model' && studio.view.model !== HOME[kind])
    studio.selection = { kind, id };
  render();
  saveLayout();
}

/* ---------- Opening ---------- */
export function enter(project, options = {}) {
  history.past.length = history.next.length = 0;
  studio.playing = false;
  clearTimeout(ruleTimer);
  ruleRun++;
  Object.assign(studio, {
    project,
    model: null,
    fault: null,
    stale: false,
    selection: null,
    problemKey: null,
    timeRange: null,
    tracks: null,
    period: 'day',
    time: 0,
    assets: [],
    ownRules: { problems: [], passed: [] },
    displayId: null,
    displayScreen: '',
    editorScope: 'whole',
    layer: '',
    lesson: options.lesson || null,
    keptTime: null,
    tool: 'select',
    view: { model: 'process', simulate: 'timeline' },
    screen: options.screen || 'model'
  });
  recompute();
  const was = options.fresh ? null : layoutOf(project.id);
  if (was) {
    studio.screen = options.screen || was.screen || 'model';
    studio.view = { ...studio.view, ...was.view };
    if (was.panes?.length) studio.panes = was.panes;
    if (was.file) studio.file = was.file;
    if (was.tracks?.length && studio.model)
      studio.tracks = was.tracks.filter((key) => studio.model.series.has(key));
    if (was.period) studio.period = was.period;
  }
  if (studio.screen === 'projects') studio.screen = 'model';
  if (studio.model) {
    studio.time = clamp(
      Number.isFinite(was?.time) ? was.time : studio.model.start,
      studio.model.start,
      studio.model.end
    );
    if (studio.model.multi)
      studio.timeRange = dayRange(studio.model, Math.floor(studio.time / 1440), studio.period);
  }
  hooks.entered(project);
  if (!studio.lesson) store.note().catch(() => {});
  render();
}
export async function refreshRows() {
  const rows = await store.list();
  await store.findOld().catch(() => {});
  studio.projectRows = rows;
  studio.oldProjects = store.old;
  render();
}
export async function refreshAssets() {
  const project = studio.project;
  if (!project || project.place === 'sample' || project.place === 'lesson') {
    studio.assets = [];
    return;
  }
  const list = await store.assets(project).catch(() => []);
  if (studio.project === project) {
    studio.assets = list;
    render();
  }
}
export { studio, history, saveLayout };
