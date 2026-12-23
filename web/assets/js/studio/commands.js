/* Every command once. The search box, the shortcuts, the menus and the list of shortcuts all read this. */
import { html, icon, btn, dialog, sheet, $, closeAll } from './ui.js';
import { S, history, undo, redo, openProblems } from './session.js';
import { VIEWS, SCREENS } from './state.js';
import { play, step, setTime, zoom, fit, pause, showing } from './clock.js';
import { label, DAY } from './model.js';
import { humanise, parseClock } from './format.js';

const mac = /Mac|iP/.test(globalThis.navigator?.platform || ''),
  KEYS = {
    mod: mac ? '⌘' : 'Ctrl+',
    shift: mac ? '⇧' : 'Shift+',
    alt: mac ? '⌥' : 'Alt+',
    right: '→',
    left: '←',
    space: 'Space',
    enter: '↵',
    backspace: mac ? '⌫' : 'Del',
    home: 'Home',
    end: 'End',
    comma: ','
  };
export const keyText = (combo) =>
  (combo || '')
    .split('+')
    .map((k) => KEYS[k] || k.toUpperCase())
    .join('');
export const here = () => Boolean(S.project) && S.screen !== 'projects';
const model = () => here() && Boolean(S.m),
  timed = () => model() && S.m.timed.length > 0,
  sel = () => model() && Boolean(S.sel);
/* [id, group, text, icon, shortcut, when it applies]. The id is also the name of the action that runs. */
const LIST = [
  ['new', 'Project', 'New project', 'plus'],
  ['open-folder', 'Project', 'Open folder', 'folder'],
  ['import', 'Project', 'Import a file', 'import'],
  ['checkpoint', 'Project', 'Save a checkpoint', 'disk', 'mod+s', here],
  ['checkpoints', 'Project', 'Restore a checkpoint', 'undo', '', here],
  ['save-folder', 'Project', 'Save to a folder', 'folder', '', () => here() && S.project.place !== 'folder'],
  ['export', 'Project', 'Export', 'export', '', here],
  ['rename', 'Project', 'Rename project', 'text', '', here],
  ['duplicate', 'Project', 'Duplicate project', 'copy', '', here],
  [
    'update-version',
    'Project',
    'Update to WorkSpec 2.2',
    'refresh',
    '',
    () => here() && (S.fault?.kind === 'version' || (Boolean(S.m) && S.m.version !== '2.2'))
  ],
  ['screen:projects', 'Go to', 'Projects', 'folder', 'alt+1'],
  ...SCREENS.map(([id, t], i) => [
    `screen:${id}`,
    'Go to',
    t,
    { model: 'location', editor: 'code', simulate: 'tracks', assets: 'image' }[id],
    `alt+${i + 2}`,
    here
  ]),
  ...VIEWS.model.map(([id, t]) => [
    `view-model:${id}`,
    'Go to',
    t,
    { process: 'task', objects: 'resource', physical: 'location', digital: 'database', displays: 'display' }[
      id
    ],
    '',
    here
  ]),
  ['view-simulate:problems', 'Go to', 'Problems', 'problem', '', here],
  ['view-simulate:rules', 'Go to', 'Rules', 'check', '', here],
  ['play', 'Time', 'Play or pause', 'play', 'space', () => Boolean(showing()?.timed.length)],
  ['step:1', 'Time', 'Next change', 'fwd', 'shift+right', timed],
  ['step:-1', 'Time', 'Previous change', 'back', 'shift+left', timed],
  ['minute:1', 'Time', 'Forward one minute', 'right', 'right', timed],
  ['minute:-1', 'Time', 'Back one minute', 'blank', 'left', timed],
  ['edge:0', 'Time', 'Start of the run', 'back', 'home', timed],
  ['edge:1', 'Time', 'End of the run', 'fwd', 'end', timed],
  ['zoom-in', 'Time', 'Zoom in', 'plus', '=', model],
  ['zoom-out', 'Time', 'Zoom out', 'minus', '-', model],
  ['zoom-fit', 'Time', 'Fit everything', 'fit', '0', model],
  ['add-task', 'Add', 'Add task', 'task', '', model],
  ['add-object', 'Add', 'Add object', 'resource', '', model],
  ['add-location', 'Add', 'Add location', 'location', '', model],
  ['add-digital', 'Add', 'Add digital location', 'database', '', model],
  ['add-display', 'Add', 'Add display', 'display', '', model],
  ['add-rule', 'Add', 'New rule', 'check', '', model],
  ['add-library', 'Add', 'New State Library', 'states', '', model],
  ['upload', 'Add', 'Upload images', 'image', '', here],
  ['undo', 'Edit', 'Undo', 'undo', 'mod+z', () => here() && history.past.length > 0],
  ['redo', 'Edit', 'Redo', 'redo', 'mod+shift+z', () => here() && history.next.length > 0],
  ['duplicate-item', 'Edit', 'Duplicate what is selected', 'copy', 'mod+d', sel],
  ['delete', 'Edit', 'Delete what is selected', 'trash', 'backspace', sel],
  ['reveal', 'Edit', 'Show what is selected in the source', 'code', 'mod+j', sel],
  ['check', 'Edit', 'Check the project', 'check', 'mod+enter', here],
  [
    'format',
    'Edit',
    'Format the file',
    'text',
    '',
    () => here() && (S.screen === 'editor' || S.side === 'source')
  ],
  ['search', 'Studio', 'Search', 'search', 'mod+k'],
  [
    'source',
    'Studio',
    'Show the source beside this',
    'code',
    'mod+e',
    () => model() && S.screen !== 'editor'
  ],
  ['agent', 'Studio', 'Agent', 'agent', '', here],
  ['settings', 'Studio', 'Settings', 'gear', 'mod+comma'],
  ['theme', 'Studio', 'Change theme', 'moon'],
  ['tutorial', 'Studio', 'Start the tutorial', 'help'],
  ['shortcuts', 'Studio', 'Keyboard shortcuts', 'help', '?'],
  ['docs', 'Studio', 'Documentation', 'open'],
  ['feedback', 'Studio', 'Send feedback', 'open']
].map(([id, group, text, ic, combo, when]) => {
  const [act, arg] = id.split(':');
  return { id, act, arg, group, text, icon: ic, combo, when: when || (() => true) };
});

export const acts = {
  undo,
  redo,
  play: () => play(),
  step: (d) => step(+d),
  minute: (d) => {
    pause();
    setTime(Math.round(S.t) + +d);
  },
  edge: (e) => {
    pause();
    setTime(+e ? S.m.t1 : S.m.t0, { force: true });
  },
  'zoom-in': () => zoom(1.6),
  'zoom-out': () => zoom(1 / 1.6),
  'zoom-fit': fit,
  search: () => search(),
  shortcuts
};

/* ---------- Shortcuts ---------- */
const pressed = (e) => {
  const k =
    {
      ' ': 'space',
      ArrowRight: 'right',
      ArrowLeft: 'left',
      Enter: 'enter',
      Backspace: 'backspace',
      Delete: 'backspace',
      Home: 'home',
      End: 'end',
      ',': 'comma',
      '+': '='
    }[e.key] ||
    (/^Digit\d$/.test(e.code) && e.altKey ? e.code.slice(5) : e.key.length === 1 ? e.key.toLowerCase() : '');
  return [
    (mac ? e.metaKey : e.ctrlKey) && 'mod',
    e.altKey && 'alt',
    e.shiftKey && !/^[?=]$/.test(k) && 'shift',
    k
  ]
    .filter(Boolean)
    .join('+');
};
/* Returns true when the event ran a command. Plain keys are left alone while someone is typing. */
export function shortcut(e, run) {
  let combo = pressed(e);
  if (combo === 'mod+p') combo = 'mod+k';
  if (combo === 'mod+y') combo = 'mod+shift+z';
  const typing =
      e.target.matches?.('input:not([type=checkbox], [type=radio]), textarea, select, [contenteditable]') ||
      e.target.closest?.('.monaco-editor'),
    c = LIST.find((x) => x.combo && x.combo === combo && x.when());
  if (!c) return false;
  if (typing && !/^(mod|alt)\+/.test(combo)) return false;
  if (typing && /^(undo|redo|duplicate-item|delete)$/.test(c.id)) return false;
  if (
    combo === 'space' &&
    e.target.matches?.('button, a, [role=option]') &&
    !e.target.matches('.playbtn, .grip')
  )
    return false;
  if (
    /^(left|right|home|end)$/.test(combo) &&
    e.target.closest?.('[role=tablist], .floor, [role=separator], [role=menu]')
  )
    return false;
  if (combo === 'backspace' && e.target.closest?.('.floor') === null && e.target.matches?.('input'))
    return false;
  e.preventDefault();
  run(c);
  return true;
}
function shortcuts() {
  const extra = [
      ['Edit', 'Move a task on the timeline', 'alt+left', 'alt+right'],
      ['Edit', 'Change how long it takes', 'shift+alt+left', 'shift+alt+right'],
      ['Edit', 'Give it to another performer', 'alt+↑', 'alt+↓'],
      ['Go to', 'Next part of the window', 'F6'],
      ['Studio', 'Close or clear', 'Esc']
    ],
    groups = ['Time', 'Edit', 'Go to', 'Project', 'Studio'];
  dialog({
    title: 'Keyboard shortcuts',
    cls: 'wide',
    body: html`<div class="keys">
      ${groups.map(
        (g) =>
          html`<section>
            <h3>${g}</h3>
            ${LIST.filter((c) => c.group === g && c.combo).map((c) => html`<div><span>${c.text}</span><kbd>${keyText(c.combo)}</kbd></div>`)}${extra.filter((x) => x[0] === g).map(([, t, ...k]) => html`<div><span>${t}</span><kbd>${k.map(keyText).join(' ')}</kbd></div>`)}
          </section>`
      )}
    </div>`,
    foot: btn('dismiss', 'Close', { cls: 'main', focus: true })
  });
}

/* ---------- Search ---------- */
export function search(q = '') {
  let shown = [],
    at = 0;
  closeAll();
  const m = here() ? S.m : null,
    runner = (c) => ({
      group: c.group,
      text: c.text,
      icon: c.icon,
      end: keyText(c.combo),
      act: c.act,
      arg: c.arg
    }),
    go2 = (kind) => ({ act: `select-${kind}` });
  const things = m
    ? [
        ...m.tasks.map((t) => ({
          group: 'Tasks',
          text: t.name,
          icon: 'task',
          end: t.ok ? label(m, t.start) : '',
          ...go2('task'),
          arg: t.id
        })),
        ...m.objects.map((o) => ({
          group: 'Objects',
          text: o.name || humanise(o.id),
          icon: o.type,
          end: humanise(o.type),
          ...go2('object'),
          arg: o.id
        })),
        ...m.locations.map((l) => ({
          group: 'Locations',
          text: l.name || humanise(l.id),
          icon: 'location',
          ...go2('location'),
          arg: l.id
        })),
        ...m.displays.map((x) => ({
          group: 'Displays',
          text: x.name || humanise(x.id),
          icon: 'display',
          ...go2('display'),
          arg: x.id
        })),
        ...m.digital.locations.map((x) => ({
          group: 'Digital',
          text: x.name || humanise(x.id),
          icon: 'database',
          ...go2('digital-location'),
          arg: x.id
        })),
        ...openProblems().map((p) => ({
          group: 'Problems',
          text: p.title,
          icon: 'problem',
          end: p.time != null ? label(m, p.time) : '',
          act: 'problem',
          arg: p.key
        }))
      ]
    : [];
  const mark = (t) => {
    const i = q ? t.toLowerCase().indexOf(q.toLowerCase()) : -1;
    return i < 0 ? t : html`${t.slice(0, i)}<mark>${t.slice(i, i + q.length)}</mark>${t.slice(i + q.length)}`;
  };
  const find = () => {
    const c = LIST.filter((x) => x.when() && x.id !== 'search').map(runner),
      b = q.toLowerCase(),
      rank = (x) => {
        const a = x.text.toLowerCase(),
          i = a.indexOf(b);
        return i < 0 ? 0 : i === 0 ? 3 : a[i - 1] === ' ' ? 2 : 1;
      };
    shown = q
      ? [...things, ...c]
          .map((x) => [rank(x), x])
          .filter((x) => x[0])
          .sort((x, y) => y[0] - x[0])
          .slice(0, 40)
          .map((x) => x[1])
      : c.filter((x) => /Project|Go to|Add|Studio/.test(x.group));
    const clock = parseClock(q),
      time = m && q.match(/^day\s*(\d+)(?:[ ,]+(\S+))?$/i);
    if (m && (clock != null || time)) {
      const t = time
        ? (+time[1] - 1) * DAY + (parseClock(time[2] || '') ?? m.hours[0])
        : (m.multi ? Math.floor(S.t / DAY) * DAY : 0) + clock;
      if (t >= m.t0 && t <= m.t1)
        shown.unshift({ group: 'Time', text: `Go to ${label(m, t)}`, icon: 'clock', act: 'go-time', arg: t });
    }
    /* Keep each group together, in the order its best match appears. */
    const groups = [...new Set(shown.map((x) => x.group))];
    shown = groups.flatMap((g) => shown.filter((x) => x.group === g));
  };
  const draw = () => {
    let n = 0;
    $('#found', l.node).innerHTML = shown.length
      ? html`${[...new Set(shown.map((x) => x.group))].map(
          (g) =>
            html`<li class="grp" role="presentation">${g}</li>
              ${shown.filter((x) => x.group === g).map((x) => html`<li role="option" id="found-${n}" aria-selected="${String(n === at)}" data-act="pick-found" data-arg="${n++}">${icon(x.icon || 'blank')}<span class="cut">${mark(x.text)}</span>${x.end ? html`<span class="end">${x.end}</span>` : ''}</li>`)}`
        )}`
      : html`<li class="grp">Nothing matches “${q}”.</li>`;
    $('input', l.node).setAttribute('aria-activedescendant', shown.length ? `found-${at}` : '');
    $(`#found-${at}`, l.node)?.scrollIntoView({ block: 'nearest' });
  };
  const pickIt = (i) => {
    const x = shown[i];
    if (!x) return;
    l.close();
    hooksRun(x);
  };
  const l = openPalette(
    {
      find: (v) => {
        q = v.trim();
        at = 0;
        find();
        draw();
      },
      'pick-found': (i) => pickIt(+i)
    },
    q
  );
  l.node.addEventListener('keydown', (e) => {
    if (/^Arrow(Up|Down)$/.test(e.key) && shown.length) {
      e.preventDefault();
      e.stopPropagation();
      at = (at + (e.key === 'ArrowDown' ? 1 : -1) + shown.length) % shown.length;
      draw();
    }
    if (e.key === 'Enter') {
      e.preventDefault();
      e.stopPropagation();
      pickIt(at);
    }
  });
  find();
  draw();
}
let hooksRun = () => {};
export const onRun = (f) => {
  hooksRun = f;
};
const openPalette = (on, q) =>
  sheet(
    html`<div class="scrim" data-scrim>
      <div class="palette" role="dialog" aria-modal="true" aria-label="Search">
        <div class="q">
          ${icon('search')}<input
            role="combobox"
            aria-expanded="true"
            aria-controls="found"
            aria-autocomplete="list"
            aria-label="Search commands, tasks, objects and times"
            placeholder="${here() ? 'Search, or type a time such as 08:30' : 'Search commands'}"
            value="${q}"
            data-live="find"
            autocomplete="off"
            spellcheck="false"
          />
        </div>
        <ul id="found" role="listbox" aria-label="Results"></ul>
      </div>
    </div>`,
    on
  );
