/* Starts Studio, draws the frame around the views and sends every event to the view it belongs to. */
import { studio, SPEEDS, momentOpen, restorePrefs, roomy, savePrefs } from './state.js';
import {
  hooks,
  store,
  goTo,
  select,
  problems,
  recompute,
  render,
  refreshRows,
  refreshAssets,
  saveLayout,
  enter
} from './session.js';
import { play, pause, setTime, showing, drew, step, pan } from './clock.js';
import { DAY, beatAt, label, progress, value, SEPARATOR } from './model.js';
import { clockAt } from './calendar.js';
import { clamp, showAs } from './format.js';
import * as commands from './commands.js';
import * as projects from './views/projects.js';
import * as objects from './views/objects.js';
import * as timeline from './views/timeline.js';
import * as inspector from './views/inspector.js';
import * as canvas from './canvas.js';
import * as source from './source.js';
import * as pictures from './pictures.js';
import * as physical from './views/physical.js';
import * as digital from './views/digital.js';
import * as displays from './views/displays.js';
import * as displayPanel from './views/display-panel.js';
import * as problemsView from './views/problems.js';
import * as rules from './views/rules.js';
import * as editor from './views/editor.js';
import * as assets from './views/assets.js';
import * as agent from './views/agent.js';
import * as tutorial from './views/tutorial.js';
import * as settings from './views/settings.js';
import * as look from './views/look.js';
import * as version from './views/version.js';
import * as twoVersions from './views/two-versions.js';
import { panels } from './views/panels.js';
import { html, patch, $, $$ } from './html.js';
import { token } from './parts.js';
import { clickLike, listen, rowKeys, tabKeys, tips } from './events.js';
import { layerKeys, layerOpen, menu } from './layers.js';
import { wide, widthOf, resizeBy, dragSplit } from './split.js';
import { putBack, tryAgain } from './field-errors.js';
import * as panelParts from './views/panel-parts.js';
import { el, root, head, dock, banners, fault, bar, VIEW, dark, system } from './shell.js';
import * as sourcePane from './views/source-pane.js';
import * as monaco from './monaco.js';
import * as physicalPanel from './views/physical-panel.js';
import * as digitalPanel from './views/digital-panel.js';
import * as displayArrange from './views/display-arrange.js';
import * as timelineGestures from './views/timeline-gestures.js';
import * as samples from './views/samples.js';
import * as libraries from './views/libraries.js';
import * as taskPanel from './views/task-panel.js';
import * as several from './views/several.js';
import * as lengths from './views/length-field.js';
import * as taskChanges from './views/task-changes.js';
import * as objectPanel from './views/object-panel.js';
import * as causes from './views/causes.js';
import * as momentPanel from './views/moment.js';
import * as performers from './views/performers.js';
import * as startingPoints from './views/starting-points.js';
import * as projectDialogs from './views/project-dialogs.js';
import * as emojiPicker from './views/emoji-picker.js';

function sideShown() {
  if (studio.screen === 'projects' || !studio.project) return false;
  if (studio.sidePanel === 'agent') return true;
  if (!wide() || (studio.fault && !studio.model)) return false;
  if (studio.sidePanel === 'source') return true;
  if (studio.selection) return true;
  return momentOpen() && (roomy() || (studio.screen === 'simulate' && studio.view.simulate === 'timeline'));
}

/* ---------- Render ---------- */
let queued = false;
function draw() {
  if (studio.screen !== 'projects' && !studio.project) studio.screen = 'projects';
  const model = studio.model;
  const home = studio.screen === 'projects';
  /* Projects plays a sample on this clock. Back in the project, the clock returns to where it was. */
  if (!home) {
    if (studio.keptTime != null) studio.time = studio.keptTime;
    studio.keptTime = null;
    if (model) studio.time = clamp(studio.time, model.start, model.end);
  }
  const side = sideShown();
  const dockOn = !home && studio.screen !== 'assets';
  const below = side && studio.sidePanel === 'source' && studio.dock === 'bottom';
  const before = side && studio.sidePanel === 'source' && studio.dock === 'left';
  el.app.className = [
    home && 'at-home',
    !dockOn && 'no-dock',
    !side && 'no-side',
    below && 'below',
    before && 'before'
  ]
    .filter(Boolean)
    .join(' ');
  const both =
    side && roomy() && momentOpen() && studio.sidePanel === 'inspector' && Boolean(studio.selection && model);
  const wanted = widthOf(below ? 'low' : studio.sidePanel);
  root.style.setProperty(
    below ? '--low' : '--side',
    `${Math.min(both ? wanted * 2 : wanted, (below ? innerHeight : innerWidth) * 0.6)}px`
  );
  patch(el.head, head());
  el.side.className =
    studio.sidePanel !== 'inspector' ? 'code-side' : both ? 'both' : studio.selection ? '' : 'moment';
  el.main.classList.toggle('home-ground', home);
  if (dockOn) patch(el.dock, dock());
  const width = el.main.clientWidth;
  const height = el.main.clientHeight - above;
  const on = studio.view[studio.screen];
  patch(
    el.main,
    home
      ? projects.projects(width)
      : html`${studio.lesson ? panels.lesson() : ''}${banners()}${
          !model && studio.screen !== 'editor'
            ? fault()
            : studio.screen === 'editor'
              ? panels.editor(width)
              : studio.screen === 'assets'
                ? panels.assets(width)
                : html`${bar(model)}${VIEW[on][0](model, width, height)}`
        }`
  );
  if (side) patch(el.side, inspector.side(model, both));
  followSelection();
  $$('.bar').forEach(fitBar);
  if (measured()) return draw();
  drew();
  place();
  panels.after?.();
}
/* What was just selected, perhaps from elsewhere, is brought into sight in the list or table beside it. */
let followed;
function followSelection() {
  const now = `${studio.screen} ${studio.selection?.kind} ${studio.selection?.id}`;
  if (now === followed) return;
  followed = now;
  if (studio.selection && !studio.selection.ids)
    $('.outline [aria-current="true"], .table tr[aria-selected="true"]', el.main)?.scrollIntoView({
      block: 'nearest'
    });
}
/* The last edit undone leaves its button with nothing to do, so the focus goes to the other one. */
function travel(go) {
  const held = document.activeElement?.closest('.travel');
  go();
  if (held && !$('.travel button:enabled:focus')) $('.travel button:enabled')?.focus();
}
/* What stands above a view: its toolbar, and at times a banner or a lesson. A view that fills its room is
   drawn for the height that was left last time, and once more when that turns out to have changed. */
let above = 44;
let again = false;
function measured() {
  const view = $('.canvas, .tl', el.main);
  const now = view ? el.main.clientHeight - view.clientHeight : above;
  const changed = !again && Math.abs(now - above) > 1;
  if (changed) above = now;
  again = changed;
  return changed;
}
/* A bar gives up its least important parts, one at a time, until none of its tabs is covered. */
const fits = new Map();
function fitBar(bar) {
  const row = $('.tabs', bar);
  const key = `${bar.clientWidth} ${bar.textContent} ${$$('.btn', bar).length}`;
  if (!row) return;
  if (!fits.has(key)) {
    let level = 0;
    bar.dataset.tight = '';
    while (level < 7 && (row.scrollWidth > row.clientWidth + 1 || bar.scrollWidth > bar.clientWidth + 1))
      bar.dataset.tight += ` ${++level}`;
    /* On a row of their own the tools may have room for their words again. */
    if (level === 7)
      for (const roomy of [' 1 4 5 6 7', ' 1 2 4 5 6 7']) {
        const tight = bar.dataset.tight;
        bar.dataset.tight = roomy;
        if (bar.scrollWidth <= bar.clientWidth + 1) break;
        bar.dataset.tight = tight;
      }
    fits.set(key, bar.dataset.tight);
  }
  bar.dataset.tight = fits.get(key);
}
document.fonts?.ready.then(() => {
  fits.clear();
  render();
});
/* Moves the playhead and fills the bars. Runs on every frame of playback and rebuilds nothing. */
function place() {
  const model = showing();
  if (!model) return;
  const time = studio.time;
  for (const n of $$('[data-axis]')) {
    const [a, b] = n.dataset.axis.split(',').map(Number);
    n.style.setProperty('--now', (((time - a) / (b - a)) * 100).toFixed(4));
  }
  const tl = $('.tl-in');
  if (tl) tl.style.setProperty('--now', tl.parentNode.style.getPropertyValue('--now'));
  for (const node of $$('[data-bar]')) {
    const task = model.taskById.get(node.dataset.bar);
    if (!task) continue;
    const done = (progress(task, time) * 100).toFixed(2);
    if (node.dataset.done !== done) {
      node.dataset.done = done;
      node.style.setProperty('--done', done);
    }
  }
  for (const n of $$('[data-cross]')) {
    const [from, rate, start, room] = n.dataset.cross.split(',').map(Number);
    const at = (time - from) * rate + start;
    const crossed = at > -10 && at < room + 10;
    if (crossed) n.style.setProperty('--cut', `${at.toFixed(1)}px`);
    if (crossed !== n.hasAttribute('data-crossed')) n.toggleAttribute('data-crossed', crossed);
  }
  for (const n of $$('[data-meter], [data-fill]')) {
    const task = model.taskById.get(n.dataset.meter || n.dataset.fill);
    if (task) n.style.setProperty('--done', (progress(task, time) * 100).toFixed(1));
  }
  for (const n of $$('[data-band]')) {
    const [from, until, width, words] = n.dataset.band.split(',').map(Number);
    const done = clamp((time - from) / (until - from), 0, 1);
    n.style.setProperty('--done', (done * 100).toFixed(1));
    /* The name of what holds now ends at the line, in the part that has happened. While that part is too
       short, it follows the line. Where neither has room, the start of the row says it instead. */
    const line = done * width;
    const before = line >= words;
    n.style.setProperty('--step', `${(before ? line - words + 2 : line).toFixed(1)}px`);
    const told = before || width - line >= words;
    n.style.setProperty('--word', told ? 1 : 0);
    n.toggleAttribute('data-told', told);
  }
  for (const n of $$('[data-clock], [data-moment]')) n.textContent = label(model, time);
  for (const node of $$('[data-now]')) {
    node.textContent = clockAt(model.frame, time);
    /* The time stays over its own column: at either end it stops there and the line runs on under it. */
    const line = node.offsetLeft;
    const half = node.offsetWidth / 2 + 6;
    const end = half - 4;
    const at = clamp(line, end, node.parentElement.clientWidth + token('--gutter') - end);
    const marks = $$('.flag:not(.here)', node.parentElement).map((flag) => [flag.offsetLeft, 10]);
    for (const tick of $$('.tick', node.parentElement))
      tick.style.visibility = [...marks, [at, half]].some(
        ([x, room]) => Math.abs(tick.offsetLeft - x) < room + tick.offsetWidth / 2
      )
        ? 'hidden'
        : '';
    node.style.setProperty('--aside', `${(at - line).toFixed(1)}px`);
  }
  for (const node of $$('.strip .ticks span')) {
    const row = node.parentElement;
    const now = +row.parentElement.style.getPropertyValue('--now');
    const at = (parseFloat(node.style.left) / 100) * row.clientWidth;
    const half = node.offsetWidth / 2;
    node.style.visibility =
      at < half + 4 || Math.abs(at - (now / 100) * row.clientWidth) < half + 3 ? 'hidden' : '';
  }
  for (const n of $$('.flag')) n.classList.toggle('here', Math.abs(+n.dataset.t - time) < 0.5);
  const heat = $('[data-value]');
  if (heat) {
    const [object, property] = heat.dataset.value.split(' ');
    const now = value(model, object, property, time);
    if (now != null) heat.textContent = showAs(property, now);
  }
  const line = $('[data-dayline]');
  if (line) line.style.left = 'calc(var(--now) * 1%)';
  const grip = $('[data-grip]');
  if (grip) {
    grip.setAttribute('aria-valuenow', Math.round(time));
    grip.setAttribute('aria-valuetext', label(model, time));
  }
}
/* A message about an earlier save must not outlast a save that failed. */
let trouble = false;
const failing = () => /failed|locked|newer/.test(store.status.state);
hooks.render = () => {
  if (failing() !== trouble) {
    trouble = !trouble;
    if (trouble) $('#toast').textContent = '';
  }
  if (!studio.ready) return;
  const focused = document.activeElement;
  draw();
  /* When the control in use is gone, as after a fix, the next Tab starts from the work and not from the top. */
  if (!focused?.isConnected && document.activeElement === document.body)
    el.main.focus({ preventScroll: true });
};
hooks.place = place;
hooks.trust = projects.trust;
hooks.settle = source.commitAll;
hooks.openFault = source.openFault;
hooks.clashed = () => twoVersions.chooseVersion();

/* ---------- Actions ---------- */
export const setTheme = (name) => {
  if (name === 'system') delete root.dataset.theme;
  else root.dataset.theme = name;
  try {
    if (name === 'system') localStorage.removeItem('workspec-docs-theme');
    else localStorage.setItem('workspec-docs-theme', name);
  } catch {
    /* Not remembered. */
  }
  panels.themed?.();
  render();
};
const acts = Object.assign(
  {
    screen: (id) => goTo(id),
    'view-model': (id) => goTo('model', id),
    'view-simulate': (id) => {
      if (studio.selection?.kind !== 'task' && studio.selection?.kind !== 'object') studio.selection = null;
      goTo('simulate', id);
    },
    'select-task': (id, el, event) => several.pickMore('task', id, el, event) || select('task', id),
    'select-object': (id, el, event) =>
      several.pickMore('object', id, el, event) || select('object', id, { inspect: studio.inspect }),
    'select-location': (id) => select('location', id),
    deselect: () => select(null),
    'go-time': (time) => {
      pause();
      setTime(+time, { force: true });
    },
    /* Below the least width: Studio opens at that width, and the page scrolls sideways. */
    narrow: () => {
      document.documentElement.dataset.narrow = 'ok';
      try {
        sessionStorage.setItem('uaw:narrow', 'ok');
      } catch {
        /* Asked again after a reload. */
      }
      render();
      $('#main').focus();
    },
    theme: () => setTheme(dark() ? 'light' : 'dark'),
    'clear-find': (value) => {
      studio.search[value] = '';
      studio.typeFilter[value] = '';
      render();
    },
    docs: () => window.open('/docs/studio/overview/', '_blank', 'noopener'),
    'app-menu': (_, event) =>
      menu(
        event,
        [
          { text: 'Start the tutorial', icon: 'play', run: () => run('tutorial') },
          { text: 'Documentation', icon: 'open', run: () => run('docs') },
          { text: 'Keyboard shortcuts', icon: 'help', key: '?', run: () => run('shortcuts') },
          { text: 'Send feedback', icon: 'agent', run: () => run('feedback') },
          '-',
          {
            text: dark() ? 'Use the light theme' : 'Use the dark theme',
            icon: dark() ? 'sun' : 'moon',
            run: () => run('theme')
          },
          { text: 'Settings', icon: 'gear', key: commands.keyText('mod+comma'), run: () => run('settings') }
        ],
        { label: 'Help and settings' }
      )
  },
  projects.acts,
  commands.acts,
  objects.acts,
  timeline.acts,
  inspector.acts,
  panelParts.acts,
  emojiPicker.acts,
  taskPanel.acts,
  several.acts,
  taskChanges.acts,
  performers.acts,
  causes.acts,
  momentPanel.acts,
  startingPoints.acts,
  objectPanel.acts,
  canvas.acts,
  source.acts,
  physical.acts,
  physicalPanel.acts,
  digital.acts,
  displays.acts,
  displayPanel.acts,
  problemsView.acts,
  rules.acts,
  assets.acts,
  libraries.acts,
  agent.acts,
  tutorial.acts,
  settings.acts,
  look.acts,
  twoVersions.acts,
  version.acts,
  {
    undo: () => travel(source.undo),
    redo: () => travel(source.redo),
    ...Object.fromEntries(
      [
        ['zoom-in', () => canvas.zoomBy(1.25)],
        ['zoom-out', () => canvas.zoomBy(0.8)],
        ['zoom-fit', canvas.fitAll]
      ].map(([id, f]) => [id, () => (canvas.here() ? f() : commands.acts[id]())])
    )
  }
);
acts.speed = (_, event) =>
  menu(
    event,
    SPEEDS.map((speed) => ({
      text: `${speed}×`,
      checked: speed === studio.speed,
      run: () => {
        studio.speed = speed;
        savePrefs();
        render();
      }
    })),
    { label: 'Playback speed', narrow: true }
  );
const sets = Object.assign(
  {
    find: (value, el) => {
      studio.search[el.dataset.arg] = value;
      render();
    },
    filter: (value, el) => {
      studio.typeFilter[el.dataset.arg] = value;
      render();
    }
  },
  inspector.sets,
  taskPanel.sets,
  several.sets,
  lengths.sets,
  performers.sets,
  objectPanel.sets,
  source.sets,
  physical.sets,
  physicalPanel.sets,
  digital.sets,
  displayPanel.sets,
  problemsView.sets,
  agent.sets,
  settings.sets
);
export const run = (act, arg) => acts[act](arg, document.activeElement);
Object.assign(panels, {
  source: sourcePane.source,
  agent: agent.agent,
  editor: editor.editor,
  assets: assets.assets,
  lesson: tutorial.lesson,
  after: source.mount,
  themed: monaco.theme,
  reveal: source.reveal,
  editChanges: source.editChanges,
  undo: source.undo,
  location: physicalPanel.panel,
  'digital-location': digitalPanel.location,
  'digital-object': digitalPanel.object,
  connection: digitalPanel.connection,
  display: displayPanel.display,
  element: displayPanel.element,
  removeElements: displayArrange.removeElements,
  duplicateElements: displayArrange.duplicateElements,
  extras: (kind) => (kind === 'element' ? displays.elementMenu() : []),
  pointer: canvas.pointer,
  keys: (event) => agent.keys(event) || displays.keys(event) || canvas.keys(event)
});
source.onRun(run);
settings.onTheme(setTheme);
hooks.entered = () => {
  source.opened();
  canvas.forget();
  pictures.clear();
  agent.forget();
  assets.reset();
  refreshAssets();
};
panels.settings = settings.acts.settings;
panels.goto = (time) => {
  studio.screen = 'simulate';
  studio.view.simulate = 'timeline';
  setTime(time, { force: true });
};
commands.onRun((c) => run(c.act, c.arg));

listen(acts, sets);
tips();
/* F6 moves between the parts of the window, and out of the code editor, where Tab types. */
const PARTS = [
  ['#head', '[aria-current]'],
  ['#main', '[aria-pressed=true], [aria-current=true], .inputarea'],
  ['#side', 'input, select, textarea'],
  ['#dock', '.playbtn']
];
const CAN =
  'button:not([disabled], [tabindex="-1"]), a[href], input:not([disabled]), select, textarea, [tabindex="0"]';
function nextPart(back) {
  const now = PARTS.findIndex(([selector]) => $(selector)?.contains(document.activeElement));
  const n = PARTS.length;
  for (let i = 1; i <= n; i++) {
    const [selector, best] = PARTS[((now < 0 && back ? 0 : now) + (back ? -i : i) + 2 * n) % n];
    const part = $(selector);
    const shown = (x) => x.checkVisibility();
    if (!part || !shown(part)) continue;
    const to = [
      ...$$(best, part).filter((x) => x.matches(CAN)),
      ...$$(CAN, part).filter((x) => !x.closest('.bar')),
      ...$$(CAN, part)
    ].find(shown);
    if (to) return to.focus();
  }
  return undefined;
}
document.addEventListener('keydown', (event) => {
  if (event.key === 'F6' && !layerOpen()) {
    event.preventDefault();
    return nextPart(event.shiftKey);
  }
  if (
    commands.dialogShortcut(event, (c) => run(c.act, c.arg)) ||
    layerKeys(event) ||
    tabKeys(event) ||
    rowKeys(event) ||
    timelineGestures.keys(event) ||
    panels.keys?.(event)
  )
    return;
  if (event.key === 'Enter' && tryAgain(event.target)) return;
  /* Shift and Enter on a row or a bar that has the focus does what Shift and a click does. */
  if (event.key === 'Enter' && event.shiftKey && event.target.matches?.('.rowlink, [data-drag]')) {
    event.preventDefault();
    return clickLike(event.target, event);
  }
  if (event.key === 'Escape' && !event.target.closest?.('.monaco-editor')) {
    if (event.target.matches?.('input, textarea')) {
      if (event.target.matches('#side [data-set]')) putBack(event.target, render);
      return event.target.blur();
    }
    if (studio.selection && studio.screen !== 'projects') return select(null);
    return undefined;
  }
  const split = event.target.closest?.('[data-split]');
  if (split && /^Arrow/.test(event.key)) {
    event.preventDefault();
    return resizeBy(split, /Left|Up/.test(event.key) ? -16 : 16);
  }
  commands.shortcut(event, (c) => run(c.act, c.arg));
});
document.addEventListener('pointerdown', (event) => {
  if (layerOpen()) return;
  const split = event.target.closest?.('[data-split]');
  if (split && !event.button) return dragSplit(event, split);
  if (panels.pointer?.(event)) return;
  timelineGestures.pointer(event);
});
document.addEventListener(
  'wheel',
  (event) => {
    if (!layerOpen() && !canvas.wheel(event)) timelineGestures.wheel(event);
  },
  { passive: false }
);
for (const type of ['dragover', 'dragleave', 'drop'])
  document.addEventListener(type, (event) => {
    if (!assets.files(event) && type !== 'dragleave' && event.dataTransfer?.types?.includes('Files')) {
      event.preventDefault();
      if (type === 'drop') projects.dropped?.([...event.dataTransfer.files]);
    }
  });
/* The same menu as the one in the side panel, where the pointer is. */
document.addEventListener('contextmenu', (event) => {
  const row =
    event.target.closest?.('#main [data-act^="select-"]') ||
    event.target.closest?.('#main .table tr')?.querySelector('.rowlink[data-act^="select-"]');
  if (!row || layerOpen() || studio.screen === 'projects') return;
  event.preventDefault();
  const kind = row.dataset.act.slice(7);
  if (!(
    studio.selection?.kind === kind &&
    (studio.selection.ids || [studio.selection.id]).includes(row.dataset.arg)
  )) {
    select(kind, row.dataset.arg);
  }
  const box = row.getBoundingClientRect();
  if (studio.selection)
    inspector.itemMenu(
      null,
      event.clientX || event.clientY
        ? { x: event.clientX, y: event.clientY - 6 }
        : { x: box.left, y: box.bottom }
    );
});
let sizing;
addEventListener('resize', () => {
  cancelAnimationFrame(sizing);
  sizing = requestAnimationFrame(render);
});
system.addEventListener('change', () => {
  panels.themed?.();
  render();
});

/* ---------- Leaving ---------- */
/* A field takes its value when it loses the focus, which closing the page does not do. */
const settle = () => {
  const el = document.activeElement;
  if (el?.matches?.('#side :is(input, textarea)[data-set]') && el.value !== el.defaultValue) el.blur();
  source.commitAll();
  saveLayout();
};
addEventListener('pagehide', () => {
  settle();
  store.journal();
});
document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    source.commitAll();
    saveLayout();
    store.journal();
    store.flush().catch(() => {});
  } else store.check();
});
/* Someone who comes back from another program may have changed the files there. */
addEventListener('focus', () => store.check());
addEventListener('beforeunload', (event) => {
  settle();
  if (!store.journal() || (store.atRisk && !studio.lesson)) {
    event.preventDefault();
    event.returnValue = '';
  }
});

/* ---------- Start ---------- */
async function start() {
  restorePrefs();
  await Promise.all([
    document.fonts.load('500 13px "Clash Grotesk"', 'Aa 09:00').catch(() => {}),
    samples.loadSamples().catch(() => {
      studio.samples = [];
    }),
    /* Work that never became a project joins the list before it is read. */
    store
      .recoverNew()
      .catch(() => {})
      .then(refreshRows)
  ]);
  const last = store.last();
  studio.ready = true;
  if (last?.startsWith('sample:') && samples.sample(last.slice(7))) await projects.openSample(last.slice(7));
  else if (
    studio.projectRows.some((row) => row.id === last && !row.gone && !row.locked && store.isTrusted(row.id))
  )
    await projectDialogs.openProject(last, { ask: false, quiet: true });
  if (!studio.project) {
    samples.readyDemo();
    studio.screen = 'projects';
  }
  draw();
  look.askOnce();
  document.body.dataset.ready = 'true';
  samples.drawSamples();
}
window.WorkSpecStudio = {
  studio,
  store,
  run,
  render,
  enter,
  problems,
  beat: beatAt,
  DAY,
  KEY: SEPARATOR,
  pan,
  step,
  play,
  recompute
};
start();
