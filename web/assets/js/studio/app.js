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
import { S, SCREENS, VIEWS, SPEEDS, restorePrefs, savePrefs } from './state.js';
import {
  hooks,
  store,
  go,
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
import { DAY, axis, beat, domain, label, progress, status, value, KEY } from './model.js';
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
      ${inside}${btn('search', 'Search', { icon: 'search', cls: 'searchbtn', title: 'Search', after: html`<kbd>${commands.keyText('mod+k')}</kbd>` })}${inside ? btn('agent', '', { icon: 'agent', cls: 'icon wide', label: 'Agent', pressed: S.side === 'agent' }) : ''}${btn('theme', '', { icon: dark() ? 'sun' : 'moon', cls: 'icon wide', label: dark() ? 'Use the light theme' : 'Use the dark theme' })}${btn('app-menu', '', { icon: 'help', cls: 'icon', label: 'Help and settings', menu: true })}
    </div>`;
  if (S.screen === 'projects' || !S.project)
    return html`<div>
        <a class="mark" href="/" title="WorkSpec">${logo}<span>WorkSpec Studio</span></a>
      </div>
      <nav></nav>
      ${end('')}`;
  const n = openProblems().length;
  const known = S.m && !S.behind;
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
        ${S.lesson ? html`disabled` : ''}
      >
        <span class="cut">${S.project.name}</span>${icon('down')}</button
      >${projects.saved()}
    </div>
    <nav class="tabs" aria-label="Workspaces">
      ${SCREENS.map(([id, t]) => html`<button type="button" class="tab" data-act="screen" data-arg="${id}" ${id === S.screen ? html`aria-current="page"` : ''}><span class="grow" data-text="${t}">${t}</span></button>`)}
    </nav>
    ${end(btn(S.behind ? 'check' : 'view-simulate', S.fault ? 'Cannot run' : S.behind ? 'Check now' : n ? plural(n, 'problem') : 'No problems', { arg: S.behind ? null : 'problems', icon: S.fault || (known && n) ? 'problem' : S.behind ? 'refresh' : 'check', cls: `health ${S.fault || (known && n) ? 'broken' : 'ok'}`, title: S.fault ? S.fault.message : 'Show problems' }))}`;
}

/* ---------- Dock ---------- */
const doing = (m) => {
  const on = m.timed.filter((t) => status(t, S.t) === 'active');
  return !m.timed.length
    ? 'Nothing to run yet'
    : S.t >= m.t1
      ? 'Finished'
      : on.length > 1
        ? `${on.length} tasks active`
        : on[0]?.name || (S.t <= m.t0 ? 'Ready' : 'Between tasks');
};
function dock() {
  const m = S.m;
  if (!m)
    return html`<div class="transport">
        <button type="button" class="playbtn" disabled aria-label="Play">${icon('play')}</button>
      </div>
      <div class="blocked">
        <p class="soft">There is nothing to play until the Starting State can be read.</p>
      </div>`;
  if (m.blocked)
    return html`<div class="transport">
        <button type="button" class="playbtn" disabled aria-label="Play">${icon('play')}</button
        ><span class="soft off">Playback is off</span>
      </div>
      <div class="blocked" role="status">
        ${icon('problem')}
        <p class="cut" title="${m.blocked.said}">${m.blocked.said}</p>
        ${btn('problem', 'Show the problem', { cls: 'line', arg: m.blocked.key })}
      </div>`;
  const W = 1000;
  const [a, b] = domain(m);
  const ax = axis(a, b, el.dock.clientWidth - 300 || W);
  const [r0, r1] = range(m);
  const part = S.screen === 'simulate' && S.view.simulate === 'timeline' && (r0 > a + 1e-6 || r1 < b - 1e-6);
  ax.dense = ax.step >= DAY && (DAY / (b - a)) * (el.dock.clientWidth - 300) < 56;
  return html`<div class="transport">
      <button
        type="button"
        class="playbtn"
        data-act="play"
        aria-label="${S.playing ? 'Pause' : 'Play'}"
        ${m.timed.length ? '' : html`disabled`}
      >
        ${icon(S.playing ? 'pause' : 'play')}
      </button>
      <div class="clock ${m.multi ? 'long' : ''}" data-clock>${face(m)}</div>
      <span class="doing cut">${doing(m)}</span>
      <div class="steps">
        ${btn('step', '', { icon: 'back', cls: 'icon', label: 'Previous change', arg: -1 })}${btn('step', '', { icon: 'fwd', cls: 'icon', label: 'Next change', arg: 1 })}${btn('speed', `${S.speed}×`, { cls: 'speed', label: `Playback speed, ${S.speed} times`, title: 'Playback speed', menu: true })}
      </div>
    </div>
    <div class="strip" data-scrub="all" data-axis="${a},${b}">
      ${strip(m)}${part ? html`<i class="window" style="left:${ax.x(r0).toFixed(3)}%;width:${(ax.x(r1) - ax.x(r0)).toFixed(3)}%" data-tip="The part of the run shown above. Drag to move it."></i>` : ''}
      <div class="ticks" aria-hidden="true">
        ${ticksOf(m, ax).map((t) => html`<span style="left:${ax.x(t)}%">${tickText(m, ax, t)}</span>`)}
      </div>
      ${flags(m, ax, openProblems())}<i class="head-line"></i
      ><button
        type="button"
        class="grip"
        role="slider"
        aria-label="Time"
        aria-valuemin="${Math.round(a)}"
        aria-valuemax="${Math.round(b)}"
        aria-valuenow="${Math.round(S.t)}"
        aria-valuetext="${label(m, S.t)}"
        data-grip
      ></button>
    </div>`;
}
const face = (m) => (m.multi ? html`${label(m, S.t)}` : clockFace(clockAt(m.frame, S.t)));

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
const counts = (m) => ({
  process: m.tasks.length,
  objects: m.objects.length,
  physical: m.locations.length,
  digital: m.digital.locations.length,
  displays: m.displays.length
});
function bar(m) {
  const on = S.view[S.screen];
  const n = S.screen === 'model' ? counts(m) : {};
  const bad = openProblems().length;
  return html`<div class="bar">
    ${tabs(
      S.screen === 'model' ? 'Model views' : 'Simulate views',
      VIEWS[S.screen].map(([id, t]) => [
        id,
        t,
        id === 'problems' ? count(bad, bad > 0) : id === 'rules' ? count(m.constraints.length) : count(n[id])
      ]),
      on,
      `view-${S.screen}`
    )}
    <div class="tools">
      ${VIEW[on]?.[1]?.(m) || ''}${btn('source', 'Source', { icon: 'code', cls: 'opt', pressed: S.side === 'source', title: `Show the source beside this, ${commands.keyText('mod+e')}` })}
    </div>
  </div>`;
}
function fault() {
  const f = S.fault;
  if (f.kind === 'version')
    return html`<div class="work">
      ${empty('This project needs updating', 'It is written for WorkSpec 1. Studio can convert it to WorkSpec 2.2, and shows you every change before anything is replaced.', html`${btn('update-version', 'Review the update', { cls: 'main' })}${btn('open-fault', 'Open in the editor', { cls: 'line' })}`)}
    </div>`;
  return html`<div class="work">
    ${empty('The Starting State cannot be read', `Line ${f.line}: ${f.message}`, html`${btn('open-fault', `Open line ${f.line}`, { cls: 'main' })}${btn('checkpoints', 'Restore a checkpoint', { cls: 'line' })}`)}
  </div>`;
}
function banners() {
  const m = S.m;
  const out = projects.banners();
  if (S.screen === 'projects') return '';
  if (S.stale)
    out.push(
      html`<div class="banner bad" role="alert">
        ${icon('problem')}
        <p>
          Line ${S.fault.line} of the Starting State has a mistake: ${S.fault.message} Everything else shows
          the last version that worked.
        </p>
        ${btn('open-fault', `Open line ${S.fault.line}`, { cls: 'line' })}
      </div>`
    );
  else if (m && m.version !== '2.2' && !S.lesson)
    out.push(
      html`<div class="banner">
        ${icon('info')}
        <p>This project uses WorkSpec ${m.version || '2.0'}. Constraints and some checks need 2.2.</p>
        ${btn('update-version', 'Review the update', { cls: 'line' })}
      </div>`
    );
  return out;
}
const wide = () => !['projects', 'editor', 'assets'].includes(S.screen);
function sideShown() {
  if (S.screen === 'projects' || !S.project) return false;
  if (S.side === 'agent') return true;
  if (!wide() || (S.fault && !S.m)) return false;
  if (S.side === 'source') return true;
  return S.screen === 'simulate' ? S.view.simulate === 'timeline' : Boolean(S.sel);
}

/* ---------- Render ---------- */
let queued = false;
function draw() {
  if (S.screen !== 'projects' && !S.project) S.screen = 'projects';
  const m = S.m;
  const home = S.screen === 'projects';
  const side = sideShown();
  const dockOn = !home && S.screen !== 'assets';
  const below = side && S.side === 'source' && S.dock === 'bottom';
  const before = side && S.side === 'source' && S.dock === 'left';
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
    `${Math.min(S.sideWidth[below ? 'low' : S.side] || 320, below ? innerHeight * 0.6 : innerWidth * 0.6)}px`
  );
  patch(el.head, head());
  el.side.className = S.side === 'inspector' ? (S.sel ? '' : 'moment') : 'code-side';
  el.main.classList.toggle('home-ground', home);
  if (dockOn) patch(el.dock, dock());
  const w = el.main.clientWidth;
  const h = el.main.clientHeight - 44;
  const on = S.view[S.screen];
  patch(
    el.main,
    home
      ? projects.projects(w)
      : html`${S.lesson ? panels.lesson() : ''}${banners()}${!m && S.screen !== 'editor' ? fault() : S.screen === 'editor' ? panels.editor(w) : S.screen === 'assets' ? panels.assets(w) : html`${bar(m)}${VIEW[on][0](m, w, h)}`}`
  );
  if (side) patch(el.side, inspector.side(m));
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
  const m = showing();
  if (!m) return;
  const t = S.t;
  for (const n of $$('[data-axis]')) {
    const [a, b] = n.dataset.axis.split(',').map(Number);
    n.style.setProperty('--now', (((t - a) / (b - a)) * 100).toFixed(4));
  }
  const tl = $('.tl-in');
  if (tl) tl.style.setProperty('--now', tl.parentNode.style.getPropertyValue('--now'));
  for (const n of $$('[data-bar]')) {
    const k = m.taskById.get(n.dataset.bar);
    if (!k) continue;
    const d = (progress(k, t) * 100).toFixed(2);
    if (n.dataset.done !== d) {
      n.dataset.done = d;
      n.style.setProperty('--done', d);
    }
  }
  for (const n of $$('[data-meter], [data-fill]')) {
    const k = m.taskById.get(n.dataset.meter || n.dataset.fill);
    if (k) n.style.setProperty('--done', (progress(k, t) * 100).toFixed(1));
  }
  for (const n of $$('[data-band]')) {
    const [a, e] = n.dataset.band.split(',').map(Number);
    n.style.setProperty('--done', (clamp((t - a) / (e - a), 0, 1) * 100).toFixed(1));
  }
  for (const n of $$('[data-clock]')) {
    const f = face(m).s;
    if (n.innerHTML !== f) n.innerHTML = f;
  }
  for (const n of $$('[data-moment]')) n.textContent = label(m, t);
  for (const n of $$('[data-now]')) {
    n.textContent = clockAt(m.frame, t);
    const at = n.offsetLeft;
    const half = n.offsetWidth / 2 + 6;
    for (const k of $$('.tick', n.parentElement))
      k.style.visibility = Math.abs(k.offsetLeft - at) < half + k.offsetWidth / 2 ? 'hidden' : '';
  }
  for (const n of $$('.strip .ticks span')) {
    const row = n.parentElement;
    const now = +row.parentElement.style.getPropertyValue('--now');
    const at = (parseFloat(n.style.left) / 100) * row.clientWidth;
    const half = n.offsetWidth / 2;
    n.style.visibility =
      at < half + 4 || Math.abs(at - (now / 100) * row.clientWidth) < half + 3 ? 'hidden' : '';
  }
  for (const n of $$('.flag')) n.classList.toggle('here', Math.abs(+n.dataset.t - t) < 0.5);
  const heat = $('[data-value]');
  if (heat) {
    const [object, property] = heat.dataset.value.split(' ');
    const v = value(m, object, property, t);
    if (v != null) heat.textContent = showAs(property, v);
  }
  const line = $('[data-dayline]');
  if (line) line.style.left = 'calc(var(--now) * 1%)';
  const g = $('[data-grip]');
  if (g) {
    g.setAttribute('aria-valuenow', Math.round(t));
    g.setAttribute('aria-valuetext', label(m, t));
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
  if (S.ready) draw();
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
    screen: (id) => go(id),
    'view-model': (id) => go('model', id),
    'view-simulate': (id) => {
      if (S.sel?.kind !== 'task' && S.sel?.kind !== 'object') S.sel = null;
      go('simulate', id);
    },
    'select-task': (id) => select('task', id),
    'select-object': (id) => select('object', id, { inspect: S.inspect }),
    'select-location': (id) => select('location', id),
    deselect: () => select(null),
    'go-time': (t) => {
      pause();
      setTime(+t, { force: true });
    },
    theme: () => setTheme(dark() ? 'light' : 'dark'),
    'clear-find': (v) => {
      S.find[v] = '';
      S.types[v] = '';
      render();
    },
    docs: () => window.open('/docs/studio/overview/', '_blank', 'noopener'),
    'app-menu': (_, e) =>
      menu(
        e,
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
acts.speed = (_, e) =>
  menu(
    e,
    SPEEDS.map((n) => ({
      text: `${n}×`,
      checked: n === S.speed,
      run: () => {
        S.speed = n;
        savePrefs();
        render();
      }
    })),
    { label: 'Playback speed' }
  );
const sets = Object.assign(
  {
    find: (v, e) => {
      S.find[e.dataset.arg] = v;
      render();
    },
    filter: (v, e) => {
      S.types[e.dataset.arg] = v;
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
  keys: (e) => agent.keys(e) || displays.keys(e) || canvas.keys(e)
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
panels.goto = (t) => {
  S.screen = 'simulate';
  S.view.simulate = 'timeline';
  setTime(t, { force: true });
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
  const now = PARTS.findIndex(([q]) => $(q)?.contains(document.activeElement));
  const n = PARTS.length;
  for (let i = 1; i <= n; i++) {
    const [q, best] = PARTS[((now < 0 && back ? 0 : now) + (back ? -i : i) + 2 * n) % n];
    const part = $(q);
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
document.addEventListener('keydown', (e) => {
  if (e.key === 'F6' && !layerOpen()) {
    e.preventDefault();
    return nextPart(e.shiftKey);
  }
  if (layerKeys(e) || tabKeys(e) || timeline.keys(e) || panels.keys?.(e)) return;
  if (e.key === 'Escape' && !e.target.closest?.('.monaco-editor')) {
    if (e.target.matches?.('input, textarea')) return e.target.blur();
    if (S.sel && S.screen !== 'projects') return select(null);
    return undefined;
  }
  const split = e.target.closest?.('[data-split]');
  if (split && /^Arrow/.test(e.key)) {
    e.preventDefault();
    return resizeBy(split, /Left|Up/.test(e.key) ? -16 : 16);
  }
  commands.shortcut(e, (c) => run(c.act, c.arg));
});
document.addEventListener('pointerdown', (e) => {
  if (layerOpen()) return;
  const split = e.target.closest?.('[data-split]');
  if (split && !e.button) return dragSplit(e, split);
  if (panels.pointer?.(e)) return;
  timeline.pointer(e);
});
document.addEventListener(
  'wheel',
  (e) => {
    if (!layerOpen() && !canvas.wheel(e)) timeline.wheel(e);
  },
  { passive: false }
);
for (const k of ['dragover', 'dragleave', 'drop'])
  document.addEventListener(k, (e) => {
    if (!assets.files(e) && k !== 'dragleave' && e.dataTransfer?.types?.includes('Files')) {
      e.preventDefault();
      if (k === 'drop') projects.dropped?.([...e.dataTransfer.files]);
    }
  });
/* The same menu as the one in the side panel, where the pointer is. */
document.addEventListener('contextmenu', (e) => {
  const x = e.target.closest?.('#main [data-act^="select-"]');
  if (!x || layerOpen() || S.screen === 'projects') return;
  e.preventDefault();
  const kind = x.dataset.act.slice(7);
  if (!(S.sel?.kind === kind && (S.sel.ids || [S.sel.id]).includes(x.dataset.arg))) {
    select(kind, x.dataset.arg);
  }
  const r = x.getBoundingClientRect();
  if (S.sel)
    inspector.itemMenu(
      null,
      e.clientX || e.clientY ? { x: e.clientX, y: e.clientY - 6 } : { x: r.left, y: r.bottom }
    );
});

/* ---------- Resizing ---------- */
function resizeBy(split, d) {
  if (split.dataset.split === 'panes') S.ratio = clamp(S.ratio + (d / 16) * 2, 20, 80);
  else {
    const low = S.side === 'source' && S.dock === 'bottom';
    const k = low ? 'low' : S.side;
    const sign = S.side === 'source' && S.dock === 'left' ? 1 : -1;
    S.sideWidth[k] = clamp(
      (S.sideWidth[k] || 320) + sign * d,
      low ? 160 : S.side === 'inspector' ? 280 : 340,
      low ? innerHeight * 0.6 : innerWidth * 0.6
    );
  }
  savePrefs();
  render();
}
function dragSplit(e, split) {
  e.preventDefault();
  split.classList.add('on');
  const low = S.side === 'source' && S.dock === 'bottom' && split.dataset.split === 'side';
  const panes = split.dataset.split === 'panes';
  let at = low ? e.clientY : e.clientX;
  const move = (v) => {
    const now = low ? v.clientY : v.clientX;
    if (panes) {
      S.ratio = clamp(S.ratio + ((now - at) / el.main.clientWidth) * 100, 20, 80);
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
addEventListener('beforeunload', (e) => {
  if (store.atRisk && !S.lesson) {
    e.preventDefault();
    e.returnValue = '';
  }
});

/* ---------- Start ---------- */
async function start() {
  restorePrefs();
  await Promise.all([
    document.fonts.load('500 13px "Clash Grotesk"').catch(() => {}),
    projects.loadSamples().catch(() => {
      S.samples = [];
    }),
    refreshRows()
  ]);
  const last = store.last();
  S.ready = true;
  if (last?.startsWith('sample:') && projects.sample(last.slice(7))) await projects.openSample(last.slice(7));
  else if (S.rows.some((r) => r.id === last && !r.gone && !r.locked && store.isTrusted(r.id)))
    await projects.openProject(last, { ask: false, quiet: true });
  if (!S.project) {
    projects.readyDemo();
    S.screen = 'projects';
  }
  draw();
  document.body.dataset.ready = 'true';
  projects.drawSamples();
}
window.WorkSpecStudio = {
  S,
  store,
  run,
  render,
  enter,
  problems,
  beat,
  DAY,
  KEY,
  pan,
  step,
  play,
  recompute
};
start();
