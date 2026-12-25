/* Every command once. The search box, the shortcuts, the menus and the list of shortcuts all read this. */
import { icon, btn } from './ui.js';
import { studio, history, undo, redo, undoes, redoes, openProblems } from './session.js';
import { VIEWS, SCREENS } from './state.js';
import { play, step, setTime, zoom, fit, pause, showing } from './clock.js';
import { label, taskFinder, DAY } from './model.js';
import { humanise, parseClock } from './format.js';
import { html, $ } from './html.js';
import { dialog, sheet, closeAll, stack } from './layers.js';

const mac = /Mac|iP/.test(globalThis.navigator?.platform || '');
const KEYS = {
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
    .map((key) => KEYS[key] || (key.length > 1 ? key : key.toUpperCase()))
    .join('');
export const here = () => Boolean(studio.project) && studio.screen !== 'projects';
/* The lists and the timeline can have everything in them selected. */
const canPickAll = () => Boolean($('#main .rowlink[data-act^="select-"], #main .tl [data-drag]'));
const model = () => here() && Boolean(studio.model);
const timed = () => model() && studio.model.timed.length > 0;
const sel = () => model() && Boolean(studio.selection);
const inDialog = () => Boolean(stack.at(-1)?.modal);
/* [id, group, text, icon, shortcut, when it applies]. The id is also the name of the action that runs. */
const LIST = [
  ['new', 'Project', 'New project', 'plus'],
  ['open-folder', 'Project', 'Open folder', 'folder'],
  ['import', 'Project', 'Import a file', 'import'],
  ['checkpoint', 'Project', 'Save a checkpoint', 'disk', 'mod+s', here],
  ['checkpoints', 'Project', 'Restore a checkpoint', 'undo', '', here],
  [
    'save-folder',
    'Project',
    'Save to a folder',
    'folder',
    '',
    () => here() && studio.project.place !== 'folder'
  ],
  ['export', 'Project', 'Export', 'export', '', here],
  ['rename', 'Project', 'Rename project', 'text', '', here],
  ['duplicate', 'Project', 'Duplicate project', 'copy', '', here],
  [
    'delete-project',
    'Project',
    'Delete project',
    'trash',
    '',
    () => here() && !/^(?:sample|folder)$/.test(studio.project.place)
  ],
  [
    'delete-project:folder',
    'Project',
    'Remove project from the list',
    'trash',
    '',
    () => here() && studio.project.place === 'folder'
  ],
  [
    'update-version',
    'Project',
    'Update to WorkSpec 2.2',
    'refresh',
    '',
    () =>
      here() &&
      (studio.fault?.kind === 'version' || (Boolean(studio.model) && studio.model.version !== '2.2'))
  ],
  ['screen:projects', 'Go to', 'Projects', 'folder', 'alt+1'],
  ...SCREENS.map(([id, title], index) => [
    `screen:${id}`,
    'Go to',
    title,
    { model: 'location', editor: 'code', simulate: 'tracks', assets: 'image' }[id],
    `alt+${index + 2}`,
    here
  ]),
  ...VIEWS.model.map(([id, title]) => [
    `view-model:${id}`,
    'Go to',
    title,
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
  ['add-task', 'Add', 'Add task', 'task', 'n', model],
  ['add-object:actor', 'Add', 'Add person', 'actor', '', model],
  ['add-object', 'Add', 'Add object', 'resource', '', model],
  ['add-location', 'Add', 'Add location', 'location', '', model],
  ['add-digital', 'Add', 'Add digital location', 'database', '', model],
  ['add-display', 'Add', 'Add display', 'display', '', model],
  ['add-rule', 'Add', 'New rule', 'check', '', model],
  ['add-library', 'Add', 'New State Library', 'states', '', model],
  ['upload', 'Add', 'Upload images', 'image', '', here],
  ['undo', 'Edit', 'Undo', 'undo', 'mod+z', () => here() && history.past.length > 0],
  ['redo', 'Edit', 'Redo', 'redo', 'mod+shift+z', () => here() && history.next.length > 0],
  ['select-all', 'Edit', 'Select everything in the list', 'check', 'mod+a', () => model() && canPickAll()],
  ['duplicate-item', 'Edit', 'Duplicate what is selected', 'copy', 'mod+d', sel],
  ['delete', 'Edit', 'Delete what is selected', 'trash', 'backspace', sel],
  ['icon', 'Edit', 'Choose an icon or insert an emoji', 'face', 'mod+.', () => here() || inDialog()],
  ['reveal', 'Edit', 'Show what is selected in the source', 'code', 'mod+j', sel],
  ['check', 'Edit', 'Check the project', 'check', 'mod+enter', here],
  [
    'format',
    'Edit',
    'Format the file',
    'text',
    '',
    () => here() && (studio.screen === 'editor' || studio.sidePanel === 'source')
  ],
  ['search', 'Studio', 'Search', 'search', 'mod+k'],
  [
    'source',
    'Studio',
    'Show the source beside this',
    'code',
    'mod+e',
    () => model() && studio.screen !== 'editor'
  ],
  [
    'moment',
    'Studio',
    'Show what happens at the current moment',
    'panel',
    '',
    () => model() && !!document.querySelector('.bar [data-act="moment"]')
  ],
  ['agent', 'Studio', 'Agent', 'agent', '', here],
  ['settings', 'Studio', 'Settings', 'gear', 'mod+comma'],
  ['theme', 'Studio', 'Change theme', 'moon'],
  ['look', 'Studio', 'Change look', 'sun'],
  ['tutorial', 'Studio', 'Start the tutorial', 'help'],
  ['shortcuts', 'Studio', 'Keyboard shortcuts', 'help', '?'],
  ['docs', 'Studio', 'Documentation', 'open'],
  ['feedback', 'Studio', 'Send feedback', 'open']
].map(([id, group, text, ic, combo, when]) => {
  const [act, arg] = id.split(':');
  return { id, act, arg, group, text, icon: ic, combo, when: when || (() => true) };
});

/* What else people call these. Search finds a command by its own words or by these. */
const ALSO = {
  'add-task': 'new create step activity job work process',
  'add-object:actor': 'new create people actor worker staff employee operator performer role',
  'add-object':
    'new create thing person people actor worker equipment machine tool resource material ingredient stock product service',
  'add-location': 'new create room place area zone draw',
  'add-digital': 'new create storage database file server system',
  'add-display': 'new create screen interface ui panel',
  'add-rule': 'add create constraint limit check requirement validation',
  'add-library': 'add create state status look appearance',
  upload: 'add picture photo icon asset',
  'duplicate-item': 'copy clone repeat',
  duplicate: 'copy clone save as',
  delete: 'remove erase clear',
  'delete-project': 'remove erase trash',
  'delete-project:folder': 'delete erase trash',
  checkpoint: 'save version snapshot backup',
  checkpoints: 'history versions earlier previous snapshot backup revert',
  undo: 'back history revert',
  redo: 'again repeat forward history',
  icon: 'emoji symbol picture smiley',
  rename: 'title name',
  export: 'download share save as json file',
  import: 'load upload json file',
  'open-folder': 'load',
  'save-folder': 'keep disk computer',
  check: 'run validate test problems',
  play: 'run simulate start stop',
  'zoom-fit': 'reset all',
  source: 'code json javascript editor',
  reveal: 'code json find go to',
  format: 'tidy prettify indent',
  theme: 'dark light mode colour color',
  look: 'quiet standard calm plain neutral grey gray glow colour color appearance theme mode',
  settings: 'preferences options',
  shortcuts: 'keys hotkeys',
  tutorial: 'learn guide lesson introduction help',
  docs: 'help manual reference guide',
  feedback: 'help support bug report contact',
  agent: 'ai assistant chat',
  'view-simulate:problems': 'errors warnings issues',
  'view-simulate:rules': 'constraints checks',
  'view-model:process': 'tasks steps schedule list',
  'view-model:objects': 'people actors equipment resources',
  'view-model:physical': 'map floor plan layout rooms locations',
  'view-model:digital': 'storage database',
  'view-model:displays': 'screens',
  'screen:simulate': 'timeline gantt run',
  'screen:editor': 'code source json',
  'screen:assets': 'pictures images files'
};
/* The first word of the text that starts with this one. */
const startsWith = (text, word) =>
  text
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .find((one) => (word.length > 2 ? one.startsWith(word) : one === word));

export const acts = {
  undo,
  redo,
  play: () => play(),
  step: (d) => step(+d),
  minute: (d) => {
    pause();
    setTime(Math.round(studio.time) + +d);
  },
  edge: (event) => {
    pause();
    setTime(+event ? studio.model.end : studio.model.start, { force: true });
  },
  'zoom-in': () => zoom(1.6),
  'zoom-out': () => zoom(1 / 1.6),
  'zoom-fit': fit,
  search: () => search(),
  shortcuts
};

/* ---------- Shortcuts ---------- */
const pressed = (event) => {
  const name =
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
    }[event.key] ||
    (/^Digit\d$/.test(event.code) && event.altKey
      ? event.code.slice(5)
      : event.key.length === 1
        ? event.key.toLowerCase()
        : '');
  return [
    (mac ? event.metaKey : event.ctrlKey) && 'mod',
    event.altKey && 'alt',
    event.shiftKey && !/^[?=.]$/.test(name) && 'shift',
    name
  ]
    .filter(Boolean)
    .join('+');
};
/* Returns true when the event ran a command. Plain keys are left alone while someone is typing. */
export function shortcut(event, run) {
  let combo = pressed(event);
  if (combo === 'mod+p') combo = 'mod+k';
  if (combo === 'mod+y') combo = 'mod+shift+z';
  const typing =
    event.target.matches?.('input:not([type=checkbox], [type=radio]), textarea, select, [contenteditable]') ||
    event.target.closest?.('.monaco-editor');
  const command = LIST.find((x) => x.combo && x.combo === combo && x.when());
  if (!command) return false;
  if (typing && !/^(mod|alt)\+/.test(combo)) return false;
  if (typing && /^(undo|redo|select-all|duplicate-item|delete)$/.test(command.id)) return false;
  if (
    combo === 'space' &&
    event.target.matches?.('button, a, [role=option]') &&
    !event.target.matches('.playbtn, .grip')
  )
    return false;
  if (
    /^(left|right|home|end)$/.test(combo) &&
    event.target.closest?.('[role=tablist], .floor, [role=separator], [role=menu]')
  )
    return false;
  if (combo === 'backspace' && event.target.closest?.('.floor') === null && event.target.matches?.('input'))
    return false;
  event.preventDefault();
  run(command);
  return true;
}
/* A dialog keeps every other shortcut to itself, but an emoji can go into its fields. */
export function dialogShortcut(event, run) {
  if (!inDialog() || pressed(event) !== 'mod+.') return false;
  event.preventDefault();
  run(LIST.find((command) => command.id === 'icon'));
  return true;
}
function shortcuts() {
  const extra = [
    ['Edit', 'Add the next row to the selection', 'shift+↑', 'shift+↓'],
    ['Edit', 'Add or take away one', 'shift+enter'],
    ['Edit', 'Move a task on the timeline', 'alt+left', 'alt+right'],
    ['Edit', 'Change how long it takes', 'shift+alt+left', 'shift+alt+right'],
    ['Edit', 'Give it to another performer', 'alt+↑', 'alt+↓'],
    ['Go to', 'Next part of the window', 'F6'],
    ['Studio', 'Close or clear', 'Esc']
  ];
  const groups = ['Time', 'Edit', 'Go to', 'Project', 'Add', 'Studio'];
  dialog({
    title: 'Keyboard shortcuts',
    cls: 'wide shortcuts',
    body: html`<div class="keys">
      ${groups.map(
        (group) =>
          html`<section>
            <h3>${group}</h3>
            ${LIST.filter((c) => c.group === group && c.combo).map(
              (c) => html`<div><span>${c.text}</span><kbd>${keyText(c.combo)}</kbd></div>`
            )}${extra
              .filter((x) => x[0] === group)
              .map(
                ([, t, ...key]) => html`<div><span>${t}</span><kbd>${key.map(keyText).join(' ')}</kbd></div>`
              )}
          </section>`
      )}
    </div>`,
    foot: btn('dismiss', 'Close', { cls: 'main', focus: true })
  });
}

/* ---------- Search ---------- */
export function search(query = '') {
  let shown = [];
  let at = 0;
  closeAll();
  const model = here() ? studio.model : null;
  const runner = (command) => ({
    group: command.group,
    text: [command.text, { undo: undoes, redo: redoes }[command.id]?.()].filter(Boolean).join(' '),
    icon: command.icon,
    end: keyText(command.combo),
    act: command.act,
    arg: command.arg,
    also: ALSO[command.id]
  });
  const go2 = (kind) => ({ act: `select-${kind}` });
  const things = model
    ? [
        ...model.tasks.map((task) => ({
          group: 'Tasks',
          text: task.name,
          icon: 'task',
          end: `${task.performerName}${task.scheduled ? `, ${label(model, task.start)}` : ''}`,
          task,
          ...go2('task'),
          arg: task.id
        })),
        ...model.objects.map((object) => ({
          group: 'Objects',
          text: object.name || humanise(object.id),
          icon: object.type,
          end: humanise(object.type),
          ...go2('object'),
          arg: object.id
        })),
        ...model.locations.map((location) => ({
          group: 'Locations',
          text: location.name || humanise(location.id),
          icon: 'location',
          ...go2('location'),
          arg: location.id
        })),
        ...model.displays.map((display) => ({
          group: 'Displays',
          text: display.name || humanise(display.id),
          icon: 'display',
          ...go2('display'),
          arg: display.id
        })),
        ...model.digital.locations.map((location) => ({
          group: 'Digital',
          text: location.name || humanise(location.id),
          icon: 'database',
          ...go2('digital-location'),
          arg: location.id
        })),
        ...openProblems().map((problem) => ({
          group: 'Problems',
          text: problem.message,
          icon: 'problem',
          end: problem.time != null ? label(model, problem.time) : '',
          act: 'problem',
          arg: problem.key
        }))
      ]
    : [];
  const mark = (text) => {
    const i = query ? text.toLowerCase().indexOf(query.toLowerCase()) : -1;
    return i < 0
      ? text
      : html`${text.slice(0, i)}<mark>${text.slice(i, i + query.length)}</mark>${text.slice(i + query.length)}`;
  };
  const find = () => {
    const commands = LIST.filter((x) => x.when() && x.id !== 'search').map(runner);
    const wanted = query.toLowerCase();
    const words = wanted.split(/\s+/).filter(Boolean);
    /* A task is found by its performer, day and time too, after everything whose name matches. */
    const fits = query && model ? taskFinder(model, query) : null;
    const rank = (x) => {
      const a = x.text.toLowerCase();
      const i = a.indexOf(wanted);
      if (i >= 0) return i === 0 ? 3 : a[i - 1] === ' ' ? 2 : 1;
      if (x.task) return fits(x.task) ? 0.5 : 0;
      /* Every word has to be somewhere, in the name or in what else people call it. */
      const other = words.filter((word) => !startsWith(x.text, word));
      if (!other.length) return 0.9;
      const known = other.map((word) => startsWith(x.also || '', word));
      if (!known.every(Boolean)) return 0;
      /* The word that found it, so nobody wonders why it is here. */
      x.end ||= known[0];
      return 0.8;
    };
    shown = query
      ? [...things, ...commands]
          .map((x) => [rank(x), x])
          .filter((x) => x[0])
          .sort((x, y) => y[0] - x[0])
          .slice(0, 40)
          .map((x) => x[1])
      : commands.filter((x) => /Project|Go to|Add|Studio/.test(x.group));
    const clock = parseClock(query);
    const dayAndTime = model && query.match(/^day\s*(\d+)(?:[ ,]+(\S+))?$/i);
    if (model && (clock != null || dayAndTime)) {
      const minute = dayAndTime
        ? (+dayAndTime[1] - 1) * DAY + (parseClock(dayAndTime[2] || '') ?? model.hours[0])
        : (model.multi ? Math.floor(studio.time / DAY) * DAY : 0) + clock;
      if (minute >= model.start && minute <= model.end)
        shown.unshift({
          group: 'Time',
          text: `Go to ${label(model, minute)}`,
          icon: 'clock',
          act: 'go-time',
          arg: minute
        });
    }
    /* Keep each group together, in the order its best match appears. */
    const groups = [...new Set(shown.map((x) => x.group))];
    shown = groups.flatMap((g) => shown.filter((x) => x.group === g));
  };
  const draw = () => {
    let position = 0;
    $('#found', layer.node).innerHTML = shown.length
      ? html`${[...new Set(shown.map((x) => x.group))].map(
          (g) =>
            html`<li class="grp" role="presentation">${g}</li>
              ${shown
                .filter((x) => x.group === g)
                .map(
                  (x) =>
                    html`<li
                      role="option"
                      id="found-${position}"
                      aria-selected="${String(position === at)}"
                      data-act="pick-found"
                      data-arg="${position++}"
                    >
                      ${icon(x.icon || 'blank')}<span class="cut">${mark(x.text)}</span
                      >${x.end ? html`<span class="end">${x.end}</span>` : ''}
                    </li>`
                )}`
        )}`
      : html`<li class="grp">Nothing matches “${query}”.</li>`;
    $('input', layer.node).setAttribute('aria-activedescendant', shown.length ? `found-${at}` : '');
    $(`#found-${at}`, layer.node)?.scrollIntoView({ block: 'nearest' });
  };
  const pickIt = (i) => {
    const item = shown[i];
    if (!item) return;
    layer.close();
    hooksRun(item);
  };
  const layer = openPalette(
    {
      find: (value) => {
        query = value.trim();
        at = 0;
        find();
        draw();
      },
      'pick-found': (i) => pickIt(+i)
    },
    query
  );
  layer.node.addEventListener('keydown', (event) => {
    if (/^Arrow(Up|Down)$/.test(event.key) && shown.length) {
      event.preventDefault();
      event.stopPropagation();
      at = (at + (event.key === 'ArrowDown' ? 1 : -1) + shown.length) % shown.length;
      draw();
    }
    if (event.key === 'Enter') {
      event.preventDefault();
      event.stopPropagation();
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
const openPalette = (on, query) =>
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
            value="${query}"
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
