/* Starts Studio, draws the frame around the views and sends every event to the view it belongs to. */
import {
  html,
  icon,
  btn,
  tabs,
  count,
  patch,
  listen,
  layerKeys,
  tabKeys,
  layerOpen,
  tips,
  menu,
  $,
  $$,
  empty,
  raw
} from './ui.js';
import { studio, SCREENS, VIEWS, SPEEDS, restorePrefs, savePrefs } from './state.js';
import {
  hooks,
  store,
  goTo,
  select,
  problems,
  openProblems,
  recompute,
  render,
  refreshRows,
  refreshAssets,
  saveLayout,
  enter
} from './session.js';
import { play, pause, setTime, range, showing, drew, step, pan } from './clock.js';
import { DAY, axis, beatAt, domain, label, progress, status, value, SEPARATOR } from './model.js';
import { clockAt } from './calendar.js';
import { clamp, plural, showAs } from './format.js';
import { clockFace, flags, strip, tickText, ticksOf } from './parts.js';
import * as commands from './commands.js';
import * as projects from './views/projects.js';
import * as process from './views/process.js';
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
import * as version from './views/version.js';
import { panels } from './views/panels.js';

const el = {
  app: $('#app'),
  head: $('#head'),
  main: $('#main'),
  side: $('#side'),
  dock: $('#dock'),
  notice: $('#notice')
};
const root = document.documentElement;
const system = matchMedia('(prefers-color-scheme: dark)');
export const dark = () => (root.dataset.theme ? root.dataset.theme === 'dark' : system.matches);

/* ---------- Header ---------- */
const logo = raw($('#mark').innerHTML);
function head() {
  const end = (inside) =>
    html`<div class="end">
      ${inside}${btn('search', 'Search', { icon: 'search', cls: 'searchbtn', title: 'Search', after: html`<kbd>${commands.keyText('mod+k')}</kbd>` })}${inside ? btn('agent', '', { icon: 'agent', cls: 'icon wide', label: 'Agent', pressed: studio.sidePanel === 'agent' }) : ''}${btn('theme', '', { icon: dark() ? 'sun' : 'moon', cls: 'icon wide', label: dark() ? 'Use the light theme' : 'Use the dark theme' })}${btn('app-menu', '', { icon: 'help', cls: 'icon', label: 'Help and settings', menu: true })}
    </div>`;
  if (studio.screen === 'projects' || !studio.project)
    return html`<div>
        <a class="mark" href="/" title="WorkSpec">${logo}<span>WorkSpec Studio</span></a>
      </div>
      <nav></nav>
      ${end('')}`;
  const count = openProblems().length;
  const known = studio.model && !studio.needsCheck;
  return html`<div>
      <button type="button" class="mark" data-act="screen" data-arg="projects" aria-label="Projects">
        ${logo}</button
      >${btn('screen', 'Projects', { arg: 'projects', cls: 'crumb up' })}<span
        class="slash"
        aria-hidden="true"
        >/</span
      ><button
        type="button"
        class="crumb name"
        data-act="name-menu"
        aria-haspopup="menu"
        ${studio.lesson ? html`disabled` : ''}
      >
        <span class="cut">${studio.project.name}</span>${icon('down')}</button
      >${projects.saved()}
    </div>
    <nav class="tabs" aria-label="Workspaces">
      ${SCREENS.map(([id, t]) => html`<button type="button" class="tab" data-act="screen" data-arg="${id}" ${id === studio.screen ? html`aria-current="page"` : ''}><span class="grow" data-text="${t}">${t}</span></button>`)}
    </nav>
    ${end(btn(studio.needsCheck ? 'check' : 'view-simulate', studio.fault ? 'Cannot run' : studio.needsCheck ? 'Check now' : count ? plural(count, 'problem') : 'No problems', { arg: studio.needsCheck ? null : 'problems', icon: studio.fault || (known && count) ? 'problem' : studio.needsCheck ? 'refresh' : 'check', cls: `health ${studio.fault || (known && count) ? 'broken' : 'ok'}`, title: studio.fault ? studio.fault.message : 'Show problems' }))}`;
}

/* ---------- Dock ---------- */
const doing = (model) => {
  const on = model.timed.filter((task) => status(task, studio.time) === 'active');
  return !model.timed.length
    ? 'Nothing to run yet'
    : studio.time >= model.end
      ? 'Finished'
      : on.length > 1
        ? `${on.length} tasks active`
        : on[0]?.name || (studio.time <= model.start ? 'Ready' : 'Between tasks');
};
function dock() {
  const model = studio.model;
  if (!model)
    return html`<div class="transport">
        <button type="button" class="playbtn" disabled aria-label="Play">${icon('play')}</button>
      </div>
      <div class="blocked">
        <p class="soft">There is nothing to play until the Starting State can be read.</p>
      </div>`;
  if (model.blocked)
    return html`<div class="transport">
        <button type="button" class="playbtn" disabled aria-label="Play">${icon('play')}</button
        ><span class="soft off">Playback is off</span>
      </div>
      <div class="blocked" role="status">
        ${icon('problem')}
        <p class="cut" title="${model.blocked.message}">${model.blocked.message}</p>
        ${btn('problem', 'Show the problem', { cls: 'line', arg: model.blocked.key })}
      </div>`;
  const W = 1000;
  const [runStart, runEnd] = domain(model);
  const timeAxis = axis(runStart, runEnd, el.dock.clientWidth - 300 || W);
  const [viewStart, viewEnd] = range(model);
  const part =
    studio.screen === 'simulate' &&
    studio.view.simulate === 'timeline' &&
    (viewStart > runStart + 1e-6 || viewEnd < runEnd - 1e-6);
  timeAxis.dense = timeAxis.step >= DAY && (DAY / (runEnd - runStart)) * (el.dock.clientWidth - 300) < 56;
  return html`<div class="transport">
      <button
        type="button"
        class="playbtn"
        data-act="play"
        aria-label="${studio.playing ? 'Pause' : 'Play'}"
        ${model.timed.length ? '' : html`disabled`}
      >
        ${icon(studio.playing ? 'pause' : 'play')}
      </button>
      <div class="clock ${model.multi ? 'long' : ''}" data-clock>${face(model)}</div>
      <span class="doing cut">${doing(model)}</span>
      <div class="steps">
        ${btn('step', '', { icon: 'back', cls: 'icon', label: 'Previous change', arg: -1 })}${btn('step', '', { icon: 'fwd', cls: 'icon', label: 'Next change', arg: 1 })}${btn('speed', `${studio.speed}×`, { cls: 'speed', label: `Playback speed, ${studio.speed} times`, title: 'Playback speed', menu: true })}
      </div>
    </div>
    <div class="strip" data-scrub="all" data-axis="${runStart},${runEnd}">
      ${strip(model)}${part ? html`<i class="window" style="left:${timeAxis.percentAt(viewStart).toFixed(3)}%;width:${(timeAxis.percentAt(viewEnd) - timeAxis.percentAt(viewStart)).toFixed(3)}%" data-tip="The part of the run shown above. Drag to move it."></i>` : ''}
      <div class="ticks" aria-hidden="true">
        ${ticksOf(model, timeAxis).map((t) => html`<span style="left:${timeAxis.percentAt(t)}%">${tickText(model, timeAxis, t)}</span>`)}
      </div>
      ${flags(model, timeAxis, openProblems())}<i class="head-line"></i
      ><button
        type="button"
        class="grip"
        role="slider"
        aria-label="Time"
        aria-valuemin="${Math.round(runStart)}"
        aria-valuemax="${Math.round(runEnd)}"
        aria-valuenow="${Math.round(studio.time)}"
        aria-valuetext="${label(model, studio.time)}"
        data-grip
      ></button>
    </div>`;
}
const face = (model) =>
  model.multi ? html`${label(model, studio.time)}` : clockFace(clockAt(model.frame, studio.time));

/* ---------- Main ---------- */
const VIEW = {
  process: [process.process, process.tools],
  objects: [objects.objects, objects.tools],
  timeline: [timeline.timeline, timeline.tools],
  physical: [physical.physical, physical.tools],
  digital: [digital.digital, digital.tools],
  displays: [displays.displays, displays.tools],
  problems: [problemsView.problems],
  rules: [rules.rules, rules.tools]
};
const counts = (model) => ({
  process: model.tasks.length,
  objects: model.objects.length,
  physical: model.locations.length,
  digital: model.digital.locations.length,
  displays: model.displays.length
});
function bar(model) {
  const on = studio.view[studio.screen];
  const tally = studio.screen === 'model' ? counts(model) : {};
  const bad = openProblems().length;
  return html`<div class="bar">
    ${tabs(
      studio.screen === 'model' ? 'Model views' : 'Simulate views',
      VIEWS[studio.screen].map(([id, time]) => [
        id,
        time,
        id === 'problems'
          ? count(bad, bad > 0)
          : id === 'rules'
            ? count(model.constraints.length)
            : count(tally[id])
      ]),
      on,
      `view-${studio.screen}`
    )}
    <div class="tools">
      ${VIEW[on]?.[1]?.(model) || ''}${btn('source', 'Source', { icon: 'code', cls: 'opt', pressed: studio.sidePanel === 'source', title: `Show the source beside this, ${commands.keyText('mod+e')}` })}
    </div>
  </div>`;
}
function fault() {
  const error = studio.fault;
  if (error.kind === 'version')
    return html`<div class="work">
      ${empty('This project needs updating', 'It is written for WorkSpec 1. Studio can convert it to WorkSpec 2.2, and shows you every change before anything is replaced.', html`${btn('update-version', 'Review the update', { cls: 'main' })}${btn('open-fault', 'Open in the editor', { cls: 'line' })}`)}
    </div>`;
  return html`<div class="work">
    ${empty('The Starting State cannot be read', `Line ${error.line}: ${error.message}`, html`${btn('open-fault', `Open line ${error.line}`, { cls: 'main' })}${btn('checkpoints', 'Restore a checkpoint', { cls: 'line' })}`)}
  </div>`;
}
function banners() {
  const model = studio.model;
  const out = projects.banners();
  if (studio.screen === 'projects') return '';
  if (studio.stale)
    out.push(
      html`<div class="banner bad" role="alert">
        ${icon('problem')}
        <p>
          Line ${studio.fault.line} of the Starting State has a mistake: ${studio.fault.message} Everything
          else shows the last version that worked.
        </p>
        ${btn('open-fault', `Open line ${studio.fault.line}`, { cls: 'line' })}
      </div>`
    );
  else if (model && model.version !== '2.2' && !studio.lesson)
    out.push(
      html`<div class="banner">
        ${icon('info')}
        <p>This project uses WorkSpec ${model.version || '2.0'}. Constraints and some checks need 2.2.</p>
        ${btn('update-version', 'Review the update', { cls: 'line' })}
      </div>`
    );
  return out;
}
const wide = () => !['projects', 'editor', 'assets'].includes(studio.screen);
function sideShown() {
  if (studio.screen === 'projects' || !studio.project) return false;
  if (studio.sidePanel === 'agent') return true;
  if (!wide() || (studio.fault && !studio.model)) return false;
  if (studio.sidePanel === 'source') return true;
  return studio.screen === 'simulate' ? studio.view.simulate === 'timeline' : Boolean(studio.selection);
}

/* ---------- Render ---------- */
let queued = false;
function draw() {
  if (studio.screen !== 'projects' && !studio.project) studio.screen = 'projects';
  const model = studio.model;
  const home = studio.screen === 'projects';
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
  root.style.setProperty(
    below ? '--low' : '--side',
    `${Math.min(studio.sideWidth[below ? 'low' : studio.sidePanel] || 320, below ? innerHeight * 0.6 : innerWidth * 0.6)}px`
  );
  patch(el.head, head());
  el.side.className = studio.sidePanel === 'inspector' ? (studio.selection ? '' : 'moment') : 'code-side';
  el.main.classList.toggle('home-ground', home);
  if (dockOn) patch(el.dock, dock());
  const width = el.main.clientWidth;
  const height = el.main.clientHeight - 44;
  const on = studio.view[studio.screen];
  patch(
    el.main,
    home
      ? projects.projects(width)
      : html`${studio.lesson ? panels.lesson() : ''}${banners()}${!model && studio.screen !== 'editor' ? fault() : studio.screen === 'editor' ? panels.editor(width) : studio.screen === 'assets' ? panels.assets(width) : html`${bar(model)}${VIEW[on][0](model, width, height)}`}`
  );
  if (side) patch(el.side, inspector.side(model));
  patch(el.notice, projects.notice());
  $$('.bar').forEach(fitBar);
  drew();
  place();
  panels.after?.();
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
  for (const n of $$('[data-meter], [data-fill]')) {
    const task = model.taskById.get(n.dataset.meter || n.dataset.fill);
    if (task) n.style.setProperty('--done', (progress(task, time) * 100).toFixed(1));
  }
  for (const n of $$('[data-band]')) {
    const [from, until] = n.dataset.band.split(',').map(Number);
    n.style.setProperty('--done', (clamp((time - from) / (until - from), 0, 1) * 100).toFixed(1));
  }
  for (const n of $$('[data-clock]')) {
    const f = face(model).s;
    if (n.innerHTML !== f) n.innerHTML = f;
  }
  for (const n of $$('[data-moment]')) n.textContent = label(model, time);
  for (const node of $$('[data-now]')) {
    node.textContent = clockAt(model.frame, time);
    const at = node.offsetLeft;
    const half = node.offsetWidth / 2 + 6;
    for (const tick of $$('.tick', node.parentElement))
      tick.style.visibility = Math.abs(tick.offsetLeft - at) < half + tick.offsetWidth / 2 ? 'hidden' : '';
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
const failing = () => /failed|locked/.test(store.status.state);
hooks.render = () => {
  if (failing() !== trouble) {
    trouble = !trouble;
    if (trouble) $('#toast').textContent = '';
  }
  if (studio.ready) draw();
};
hooks.place = place;
hooks.trust = projects.trust;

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
    'select-task': (id) => select('task', id),
    'select-object': (id) => select('object', id, { inspect: studio.inspect }),
    'select-location': (id) => select('location', id),
    deselect: () => select(null),
    'go-time': (time) => {
      pause();
      setTime(+time, { force: true });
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
  canvas.acts,
  source.acts,
  physical.acts,
  digital.acts,
  displays.acts,
  displayPanel.acts,
  problemsView.acts,
  rules.acts,
  assets.acts,
  agent.acts,
  tutorial.acts,
  settings.acts,
  version.acts,
  {
    undo: source.undo,
    redo: source.redo,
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
    { label: 'Playback speed' }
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
  source.sets,
  physical.sets,
  digital.sets,
  displayPanel.sets,
  problemsView.sets,
  agent.sets,
  settings.sets
);
export const run = (act, arg) => acts[act](arg, document.activeElement);
Object.assign(panels, {
  source: source.source,
  agent: agent.agent,
  editor: editor.editor,
  assets: assets.assets,
  lesson: tutorial.lesson,
  after: source.mount,
  themed: source.theme,
  reveal: source.reveal,
  editChanges: source.editChanges,
  undo: source.undo,
  location: physical.panel,
  'digital-location': digital.location,
  'digital-object': digital.object,
  connection: digital.connection,
  display: displayPanel.display,
  element: displayPanel.element,
  removeElements: displays.removeElements,
  duplicateElements: displays.duplicateElements,
  extras: (kind) => (kind === 'element' ? displays.elementMenu() : []),
  pointer: canvas.pointer,
  keys: (event) => agent.keys(event) || displays.keys(event) || canvas.keys(event)
});
displays.onUndo(source.undo);
assets.onUndo(source.undo);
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
  if (layerKeys(event) || tabKeys(event) || timeline.keys(event) || panels.keys?.(event)) return;
  if (event.key === 'Escape' && !event.target.closest?.('.monaco-editor')) {
    if (event.target.matches?.('input, textarea')) return event.target.blur();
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
  timeline.pointer(event);
});
document.addEventListener(
  'wheel',
  (event) => {
    if (!layerOpen() && !canvas.wheel(event)) timeline.wheel(event);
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
  const row = event.target.closest?.('#main [data-act^="select-"]');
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

/* ---------- Resizing ---------- */
function resizeBy(split, delta) {
  if (split.dataset.split === 'panes') studio.paneRatio = clamp(studio.paneRatio + (delta / 16) * 2, 20, 80);
  else {
    const low = studio.sidePanel === 'source' && studio.dock === 'bottom';
    const panel = low ? 'low' : studio.sidePanel;
    const sign = studio.sidePanel === 'source' && studio.dock === 'left' ? 1 : -1;
    studio.sideWidth[panel] = clamp(
      (studio.sideWidth[panel] || 320) + sign * delta,
      low ? 160 : studio.sidePanel === 'inspector' ? 280 : 340,
      low ? innerHeight * 0.6 : innerWidth * 0.6
    );
  }
  savePrefs();
  render();
}
function dragSplit(event, split) {
  event.preventDefault();
  split.classList.add('on');
  const low = studio.sidePanel === 'source' && studio.dock === 'bottom' && split.dataset.split === 'side';
  const panes = split.dataset.split === 'panes';
  let at = low ? event.clientY : event.clientX;
  const move = (event) => {
    const now = low ? event.clientY : event.clientX;
    if (panes) {
      studio.paneRatio = clamp(studio.paneRatio + ((now - at) / el.main.clientWidth) * 100, 20, 80);
      render();
    } else resizeBy(split, now - at);
    at = now;
  };
  const up = () => {
    split.classList.remove('on');
    removeEventListener('pointermove', move);
    removeEventListener('pointerup', up);
    savePrefs();
  };
  addEventListener('pointermove', move);
  addEventListener('pointerup', up);
}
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
addEventListener('pagehide', () => {
  source.commitAll();
  saveLayout();
  store.flush().catch(() => {});
});
document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    source.commitAll();
    saveLayout();
    store.flush().catch(() => {});
  }
});
addEventListener('beforeunload', (event) => {
  if (store.atRisk && !studio.lesson) {
    event.preventDefault();
    event.returnValue = '';
  }
});

/* ---------- Start ---------- */
async function start() {
  restorePrefs();
  await Promise.all([
    document.fonts.load('500 13px "Clash Grotesk"').catch(() => {}),
    projects.loadSamples().catch(() => {
      studio.samples = [];
    }),
    refreshRows()
  ]);
  const last = store.last();
  studio.ready = true;
  if (last?.startsWith('sample:') && projects.sample(last.slice(7))) await projects.openSample(last.slice(7));
  else if (
    studio.projectRows.some((row) => row.id === last && !row.gone && !row.locked && store.isTrusted(row.id))
  )
    await projects.openProject(last, { ask: false, quiet: true });
  if (!studio.project) {
    projects.readyDemo();
    studio.screen = 'projects';
  }
  draw();
  document.body.dataset.ready = 'true';
  projects.drawSamples();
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
