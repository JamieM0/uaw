/* The five source files as text: one Monaco model for each, shown in up to three places.
   Monaco comes from the network. Without it, a plain text box edits the same files. */
import { html, btn, icon, input, select, pick, tabs, toast, menu, $, $$ } from './ui.js';
import {
  S,
  hooks,
  change,
  configure,
  recompute,
  render,
  go,
  select as choose,
  undo as undoEdit,
  redo as redoEdit
} from './session.js';
import { SOURCES, savePrefs } from './state.js';
import { FILE } from './project-store.js';
import { parseTree, valueOf, rewrite, nodeAt, findPath, thingAt, smallest } from './source-tools.js';
import { analyse, BLOCKING } from './run.js';
import { taskSource } from './model.js';
import { item } from './edit.js';
import { humanise } from './format.js';

const AT = 'https://unpkg.com/monaco-editor@0.44.0/min/vs';
const SCHEMA = '/packages/workspec/v2.2.schema.json';
const TYPES = ['workspec-changes.d.ts', 'workspec-constraints.d.ts', 'workspec-generator.d.ts'];
const LANGUAGE = {
  start: 'json',
  library: 'json',
  changes: 'javascript',
  generator: 'javascript',
  constraints: 'javascript'
};
const SOON = 80;
const TYPING = 400;
export const nameOf = (id) => SOURCES.find((s) => s[0] === id)[1];
export const textOf = (id) =>
  id === 'library'
    ? (S.project.settings.constraintLibrary ?? S.project.settings.customMetrics?.catalog ?? '[]')
    : S.project.files[id];

/* ---------- Loading Monaco ---------- */
let monaco = null;
let loading = null;
let plain = false;
function load() {
  return (loading ||= new Promise((ok, no) => {
    const s = document.createElement('script');
    const late = setTimeout(() => no(new Error('timeout')), 12000);
    s.src = `${AT}/loader.js`;
    s.onerror = () => no(new Error('blocked'));
    s.onload = () => {
      window.require.config({ paths: { vs: AT } });
      window.require(
        ['vs/editor/editor.main'],
        () => {
          clearTimeout(late);
          ok(window.monaco);
        },
        no
      );
    };
    document.head.append(s);
  })
    .then(async (m) => {
      monaco = m;
      setup();
      await Promise.all([schema(), declarations()]).catch(() => {});
      return m;
    })
    .catch(() => {
      plain = true;
    }));
}
async function schema() {
  const { $schema: _, ...s } = await (await fetch(SCHEMA)).json();
  /* The schema gives completion and descriptions. The package's own checks decide what is wrong. */
  monaco.languages.json.jsonDefaults.setDiagnosticsOptions({
    validate: true,
    allowComments: true,
    comments: 'ignore',
    schemaValidation: 'ignore',
    schemaRequest: 'ignore',
    schemas: [
      {
        uri: 'https://universalautomation.wiki/workspec/v2.2.schema.json',
        fileMatch: [`*/${FILE.start}`],
        schema: s
      }
    ]
  });
}
const declarations = () =>
  Promise.all(
    TYPES.map(async (name) =>
      monaco.languages.typescript.javascriptDefaults.addExtraLib(
        await (await fetch(`/packages/workspec/${name}`)).text(),
        name
      )
    )
  );

/* Monaco draws its own colours, so the tokens are handed to it as hex. */
function colour(name) {
  const n = document.createElement('i');
  n.style.color = `var(--${name})`;
  document.body.append(n);
  const c = getComputedStyle(n).color;
  n.remove();
  const [r, g, b] = c.match(/[\d.]+/g).map(Number);
  return [r, g, b].map((v) => Math.round(v).toString(16).padStart(2, '0')).join('');
}
export function theme() {
  if (!monaco) return;
  const c = colour;
  const dark = matchMedia('(prefers-color-scheme: dark)');
  const isDark = document.documentElement.dataset.theme
    ? document.documentElement.dataset.theme === 'dark'
    : dark.matches;
  const h = (n, a = '') => `#${c(n)}${a}`;
  monaco.editor.defineTheme('studio', {
    base: isDark ? 'vs-dark' : 'vs',
    inherit: true,
    rules: [
      { token: '', foreground: c('ink') },
      { token: 'string.key.json', foreground: c('code-key') },
      { token: 'string', foreground: c('code-string') },
      { token: 'string.value.json', foreground: c('code-string') },
      { token: 'number', foreground: c('code-number') },
      { token: 'keyword', foreground: c('code-word') },
      { token: 'keyword.json', foreground: c('code-number') },
      { token: 'comment', foreground: c('code-comment') },
      { token: 'delimiter', foreground: c('soft') }
    ],
    colors: {
      'editor.background': h('surface'),
      'editor.foreground': h('ink'),
      'editorLineNumber.foreground': h('faint'),
      'editorLineNumber.activeForeground': h('ink'),
      'editor.lineHighlightBackground': h('hover'),
      'editor.lineHighlightBorder': h('surface', '00'),
      'editor.selectionBackground': h('segment-on'),
      'editor.inactiveSelectionBackground': h('press'),
      'editorCursor.foreground': h('ink'),
      'editorIndentGuide.background1': h('fine'),
      'editorIndentGuide.activeBackground1': h('line'),
      'editorIndentGuide.background': h('fine'),
      'editorIndentGuide.activeBackground': h('line'),
      'editorGutter.background': h('surface'),
      'editorOverviewRuler.border': h('surface', '00'),
      'scrollbarSlider.background': h('line', '99'),
      'scrollbarSlider.hoverBackground': h('control', '99'),
      'scrollbarSlider.activeBackground': h('control'),
      'scrollbar.shadow': h('surface', '00'),
      'editorError.foreground': h('bad'),
      'editorWarning.foreground': h('warn'),
      'editorWidget.background': h('raised'),
      'editorWidget.border': h('line'),
      'editorHoverWidget.background': h('raised'),
      'editorHoverWidget.border': h('line'),
      'editorSuggestWidget.background': h('raised'),
      'editorSuggestWidget.border': h('line'),
      'editorSuggestWidget.selectedBackground': h('picked'),
      'editorSuggestWidget.selectedForeground': h('ink'),
      'editorSuggestWidget.highlightForeground': h('ink'),
      'editorSuggestWidget.focusHighlightForeground': h('ink'),
      'list.hoverBackground': h('hover'),
      focusBorder: h('ink'),
      'input.background': h('surface'),
      'input.border': h('control'),
      'diffEditor.insertedLineBackground': h('code-added', 'cc'),
      'diffEditor.removedLineBackground': h('code-removed', 'cc'),
      'diffEditor.insertedTextBackground': h('code-added'),
      'diffEditor.removedTextBackground': h('code-removed'),
      'diffEditor.border': h('line'),
      ...Object.fromEntries(
        [1, 2, 3, 4, 5, 6].map((n) => [`editorBracketHighlight.foreground${n}`, h('soft')])
      )
    }
  });
  monaco.editor.setTheme('studio');
}
const OPTIONS = {
  automaticLayout: true,
  minimap: { enabled: false },
  fontSize: 13,
  lineHeight: 21,
  fontFamily: 'ui-monospace, "SF Mono", Menlo, Consolas, monospace',
  scrollBeyondLastLine: false,
  padding: { top: 6, bottom: 24 },
  lineNumbersMinChars: 4,
  bracketPairColorization: { enabled: false },
  overviewRulerLanes: 0,
  stickyScroll: { enabled: false },
  scrollbar: { verticalScrollbarSize: 10, horizontalScrollbarSize: 10, alwaysConsumeMouseWheel: false },
  fixedOverflowWidgets: true,
  wordBasedSuggestions: false,
  tabSize: 2,
  renderLineHighlight: 'line'
};

function setup() {
  theme();
  monaco.languages.registerCodeActionProvider('json', {
    provideCodeActions: (model) => {
      const none = { actions: [], dispose() {} };
      if (model !== models.start || !S.m) return none;
      return {
        actions: corrections().map(({ problem, text }) => {
          const e = smallest(model.getValue(), text);
          const a = model.getPositionAt(e.start);
          const b = model.getPositionAt(e.end);
          return {
            title: `Start it at ${show(problem.context.suggested_start)}, when it can start`,
            kind: 'quickfix',
            isPreferred: true,
            diagnostics: [],
            edit: {
              edits: [
                {
                  resource: model.uri,
                  versionId: undefined,
                  textEdit: { range: monaco.Range.fromPositions(a, b), text: e.text }
                }
              ]
            }
          };
        }),
        dispose() {}
      };
    }
  });
}
const show = (v) => (typeof v === 'string' ? v : v?.time ? `${v.time} on day ${v.day}` : JSON.stringify(v));
/* The package suggests when a task that starts too early could start. */
export function correct(problem) {
  const value = problem?.context?.suggested_start;
  if (value === undefined || problem.metric_id !== BLOCKING) return null;
  let doc;
  try {
    doc = valueOf(parseTree(S.project.files.start));
  } catch {
    return null;
  }
  const task = item(doc.simulation, 'task', problem.context.task_id);
  if (!task) return null;
  task.start = value;
  return rewrite(S.project.files.start, doc);
}
const corrections = () =>
  S.m.problems.map((problem) => ({ problem, text: correct(problem) })).filter((x) => x.text);

/* ---------- Text in and out ---------- */
const models = {};
const waiting = new Map();
let quiet = false;
function modelOf(id) {
  if (models[id]) return models[id];
  const m = (models[id] = monaco.editor.createModel(
    textOf(id),
    LANGUAGE[id],
    monaco.Uri.parse(`inmemory://studio/${FILE[id] || 'constraint-library.json'}`)
  ));
  m.onDidChangeContent(() => {
    if (!quiet) typed(id, () => m.getValue());
  });
  return m;
}
/* JSON that reads well is used at once. Text that may be half typed waits, so Studio does not report a mistake while it is being fixed. */
const whole = (id, text) => {
  if (LANGUAGE[id] !== 'json') return false;
  try {
    parseTree(text);
    return true;
  } catch {
    return false;
  }
};
function typed(id, read) {
  clearTimeout(waiting.get(id)?.timer);
  const w = {
    read,
    timer: setTimeout(() => {
      if (whole(id, read())) return commit(id);
      w.timer = setTimeout(() => commit(id), TYPING - SOON);
    }, SOON)
  };
  waiting.set(id, w);
}
/* What was typed becomes an edit to the project. Edits close together undo as one. */
function commit(id) {
  const w = waiting.get(id);
  if (!w) return;
  clearTimeout(w.timer);
  waiting.delete(id);
  if (!S.project) return;
  const text = w.read();
  if (text === textOf(id)) return;
  if (id === 'library') {
    const settings = { ...S.project.settings, constraintLibrary: text };
    return configure({ settings });
  }
  change({ [id]: text }, { key: `type-${id}`, typed: true });
  if (S.autoCheck) recompute();
  else S.behind = true;
  render();
}
export const commitAll = () => {
  for (const id of [...waiting.keys()]) commit(id);
};
const flashes = [];
hooks.text = (files, o = {}) => {
  if (o.typed) return;
  for (const id of files) {
    clearTimeout(waiting.get(id)?.timer);
    waiting.delete(id);
    const m = models[id];
    if (!m) continue;
    const next = textOf(id);
    const was = m.getValue();
    if (was === next) continue;
    const e = smallest(was, next);
    const a = m.getPositionAt(e.start);
    const b = m.getPositionAt(e.end);
    quiet = true;
    m.pushEditOperations([], [{ range: monaco.Range.fromPositions(a, b), text: e.text }], () => null);
    quiet = false;
    if (o.flash) {
      const l1 = a.lineNumber;
      const l2 = m.getPositionAt(e.start + e.text.length).lineNumber;
      if (l2 - l1 < 60) flash(id, l1, l2);
    }
  }
};
function flash(id, l1, l2) {
  const m = models[id];
  const ids = m.deltaDecorations(
    [],
    [{ range: new monaco.Range(l1, 1, l2, 1), options: { isWholeLine: true, className: 'changed-line' } }]
  );
  const t = setTimeout(() => {
    if (!m.isDisposed()) m.deltaDecorations(ids, []);
  }, 2200);
  flashes.push(t);
}
/* A different project: its text replaces everything, with nothing marked as changed. */
export function opened() {
  for (const w of waiting.values()) clearTimeout(w.timer);
  waiting.clear();
  flashes.splice(0).forEach(clearTimeout);
  quiet = true;
  for (const id in models) models[id].setValue(textOf(id));
  quiet = false;
  seen = '';
  checked = null;
  wanted = null;
}

/* ---------- Editors in the page ---------- */
const slots = {};
let seen = '';
let checked = null;
let wanted = null;
let cursor = null;
function make(slot) {
  const host = document.createElement('div');
  host.className = 'code-host';
  const ed = monaco.editor.create(host, { ...OPTIONS, model: null, ariaLabel: 'Source' });
  const K = monaco.KeyMod;
  const C = monaco.KeyCode;
  const bind = (k, f) => ed.addCommand(k, () => f());
  bind(K.CtrlCmd | C.KeyZ, undo);
  bind(K.CtrlCmd | K.Shift | C.KeyZ, redo);
  bind(K.CtrlCmd | C.KeyY, redo);
  bind(K.CtrlCmd | C.KeyK, () => runs('search'));
  bind(K.CtrlCmd | C.Enter, () => runs('check'));
  ed.onDidChangeCursorPosition((e) => {
    if (e.reason === 3 || e.source === 'mouse' || e.source === 'keyboard') {
      cancelAnimationFrame(slots[slot].wait);
      slots[slot].wait = requestAnimationFrame(() => where(slot));
    }
  });
  ed.onDidBlurEditorText(commitAll);
  return (slots[slot] = { host, ed, marks: ed.createDecorationsCollection([]) });
}
let runs = () => {};
export const onRun = (f) => {
  runs = f;
};
export const undo = () => {
  commitAll();
  undoEdit();
};
export const redo = () => {
  commitAll();
  redoEdit();
};
/* What the cursor is in, shown above the code. */
function where(slot) {
  const s = slots[slot];
  if (!s.ed.getModel() || (s.file !== 'start' && s.file !== 'changes')) return;
  const m = s.ed.getModel();
  const at = m.getOffsetAt(s.ed.getPosition());
  let thing = null;
  if (s.file === 'start') {
    try {
      thing = thingAt(parseTree(m.getValue()), at);
    } catch {
      /* Not readable just now. */
    }
    if (thing?.kind === 'digital')
      thing.kind = S.m?.digital.locations.some((l) => l.id === thing.id)
        ? 'digital-location'
        : 'digital-object';
  } else
    thing =
      S.m?.tasks
        .map((t) => (t.source && at >= t.source.at && at <= t.source.end ? { kind: 'task', id: t.id } : null))
        .find(Boolean) || null;
  if (cursor?.slot === slot && cursor.id === thing?.id && cursor.kind === thing?.kind) return;
  cursor = thing ? { slot, ...thing } : null;
  render();
}
/* Lines that belong to what is selected, or null. */
function linesFor(id) {
  const s = S.sel;
  const m = models[id];
  const text = m.getValue();
  if (!s) return null;
  let a;
  let b;
  if (id === 'start') {
    try {
      const tree = parseTree(text);
      const path = pathOf(valueOf(tree), s);
      const node = path && nodeAt(tree, path);
      if (!node) return null;
      a = node.start;
      b = node.end;
    } catch {
      return null;
    }
  } else if (id === 'changes' && s.kind === 'task') {
    const src = S.m && taskSource(text, S.m.refs, s.id);
    if (!src) return null;
    a = src.at;
    b = src.end;
  } else return null;
  return [m.getPositionAt(a).lineNumber, m.getPositionAt(b).lineNumber];
}
const pathOf = (doc, s) =>
  s.kind === 'element'
    ? findPath(doc, 'display', S.display, s.id)
    : findPath(doc, s.kind.startsWith('digital') ? 'digital' : s.kind, s.id);
/* Runs after every redraw. It does nothing unless something it shows has changed. */
export async function mount() {
  const boxes = $$('[data-code]');
  if (!boxes.length || !S.project) return;
  if (!monaco && !plain) {
    await load();
    return render();
  }
  for (const box of boxes) {
    const slot = box.dataset.code;
    const id = box.dataset.file;
    if (plain) {
      fallback(box, id);
      continue;
    }
    const s = slots[slot] || make(slot);
    if (box.firstChild !== s.host) box.replaceChildren(s.host);
    if (s.file !== id) {
      if (s.file) (s.views ||= {})[s.file] = s.ed.saveViewState();
      s.ed.setModel(modelOf(id));
      s.file = id;
      s.ed.updateOptions({
        ariaLabel: `${nameOf(id)} source. Press ${/Mac/.test(navigator.platform) ? 'Control+Shift+M' : 'Control+M'} to let Tab leave the editor.`
      });
      if (s.views?.[id]) s.ed.restoreViewState(s.views[id]);
      s.sig = '';
    }
    const lines = linesFor(id);
    const only = lines && S.scope === 'part';
    const sig = JSON.stringify([S.sel, only, id]);
    s.marks.set(
      lines
        ? [
            {
              range: new monaco.Range(lines[0], 1, lines[1], 1),
              options: { isWholeLine: true, className: 'hit' }
            }
          ]
        : []
    );
    const last = s.ed.getModel().getLineCount();
    s.ed.setHiddenAreas?.(
      only
        ? [
            lines[0] > 1 && new monaco.Range(1, 1, lines[0] - 1, 1),
            lines[1] < last && new monaco.Range(lines[1] + 1, 1, last, 1)
          ].filter(Boolean)
        : []
    );
    if (sig !== s.sig && !s.ed.hasTextFocus()) {
      if (lines) s.ed.revealLinesInCenterIfOutsideViewport(lines[0], Math.min(lines[1], lines[0] + 12));
    }
    s.sig = sig;
    if (wanted?.file === id) {
      const p = s.ed.getModel().getPositionAt(wanted.at);
      s.ed.setPosition(p);
      s.ed.revealLineInCenter(p.lineNumber);
      if (wanted.focus) s.ed.focus();
      wanted = null;
    }
  }
  markers();
}
function fallback(box, id) {
  let t = $('textarea', box);
  if (!t) {
    box.innerHTML = html`<p class="soft plain-note">
        The full editor could not load, so this is a plain text box. Check the connection and reload to get it
        back.
      </p>
      <textarea class="input mono" spellcheck="false"></textarea>`;
    t = $('textarea', box);
    t.addEventListener('input', () => typed(t.dataset.file, () => t.value));
    t.addEventListener('blur', commitAll);
  }
  if (t.dataset.file !== id || (!waiting.has(id) && t.value !== textOf(id))) {
    t.dataset.file = id;
    t.setAttribute('aria-label', `${nameOf(id)} source`);
    t.value = textOf(id);
  }
  if (wanted?.file === id) {
    t.setSelectionRange(wanted.at, wanted.at);
    if (wanted.focus) t.focus();
    wanted = null;
  }
}

/* ---------- What is wrong, under the text it is about ---------- */
function markers() {
  if (!monaco) return;
  const now = `${Object.keys(models)}|${S.fault?.offset ?? ''}|${S.project.files.changes}`;
  if (checked === S.m && seen === now) return;
  checked = S.m;
  seen = now;
  const m = S.m;
  const E = monaco.MarkerSeverity;
  const level = { error: E.Error, warning: E.Warning, info: E.Info };
  const put = (id, list) => {
    if (models[id]) monaco.editor.setModelMarkers(models[id], 'workspec', list);
  };
  const span = (model, a, b) => {
    const p = model.getPositionAt(a);
    const q = model.getPositionAt(Math.max(a + 1, b));
    return {
      startLineNumber: p.lineNumber,
      startColumn: p.column,
      endLineNumber: q.lineNumber,
      endColumn: q.column
    };
  };
  if (!m || S.stale) return put('start', []);
  if (models.start) {
    let tree;
    try {
      tree = parseTree(models.start.getValue());
    } catch {
      return put('start', []);
    }
    put(
      'start',
      m.problems
        .filter((p) => p.instance?.startsWith('/simulation') && p.severity !== 'info')
        .slice(0, 200)
        .map((p) => {
          let n = nodeOf(tree, p.instance);
          if (n?.type === 'object') {
            const id = n.props.find((x) => x.key === 'id');
            if (id) n = { start: id.start, end: id.node.end };
          }
          return (
            n && {
              ...span(models.start, n.start, Math.min(n.end, n.start + 200)),
              message: p.detail,
              severity: level[p.severity] || E.Warning,
              source: 'WorkSpec'
            }
          );
        })
        .filter(Boolean)
    );
  }
  if (models.changes)
    put(
      'changes',
      analyse(
        S.project.files.changes,
        m.tasks.map((t) => t.id)
      ).diagnostics.map((d) => ({
        ...span(models.changes, d.offset ?? 0, d.endOffset ?? (d.offset ?? 0) + 1),
        message: d.message,
        severity: level[d.severity] || E.Error,
        source: 'WorkSpec'
      }))
    );
  if (models.constraints)
    put(
      'constraints',
      m.constraints
        .filter((c) => c.problem)
        .map((c) => ({
          ...span(models.constraints, c.at, c.at + c.id.length + 2),
          message: c.problem.detail,
          severity: level[c.problem.severity] || E.Error,
          source: 'WorkSpec'
        }))
    );
  if (models.generator) {
    const p = m.problems.find((x) => x.metric_id.startsWith('generator.'));
    put(
      'generator',
      p ? [{ ...span(models.generator, 0, 1), message: p.detail, severity: E.Error, source: 'WorkSpec' }] : []
    );
  }
}
/* The value a problem points at, or its nearest parent that exists. */
function nodeOf(tree, pointer) {
  const path = String(pointer)
    .split('/')
    .slice(1)
    .map((k) => k.replace(/~1/g, '/').replace(/~0/g, '~'));
  for (; path.length; path.pop()) {
    const n = nodeAt(
      tree,
      path.map((k) => (/^\d+$/.test(k) ? +k : k))
    );
    if (n) return n;
  }
  return null;
}

/* ---------- Finding a place in the text ---------- */
const inSide = (file, at, focus) => {
  S.side = 'source';
  S.file = file;
  S.scope = 'whole';
  wanted = at == null ? null : { file, at, focus };
};
export function openAt(file, at, o = {}) {
  if (S.screen === 'editor' || o.editor) {
    const i = S.panes.indexOf(file);
    if (i < 0) S.panes[0] = file;
    S.file = file;
    wanted = { file, at: at ?? 0, focus: true };
    if (S.screen !== 'editor') return go('editor');
    return render();
  }
  if (S.screen === 'projects' || S.screen === 'assets') S.screen = 'model';
  inSide(file, at, o.focus);
  render();
}
export function reveal() {
  const s = S.sel;
  if (!s) return;
  commitAll();
  try {
    const tree = parseTree(S.project.files.start);
    const n = nodeAt(tree, pathOf(valueOf(tree), s));
    openAt('start', n?.start);
  } catch {
    openAt('start', S.fault?.offset);
  }
}
/* To the code that says what a task changes, written first if there is none. */
export function editChanges(id) {
  const m = S.m;
  const t = m.taskById.get(id);
  if (!t) return;
  S.sel = { kind: 'task', id };
  if (t.source) {
    const inner = t.source.text.search(/=>\s*\{\s*\n?\s*/);
    return openAt('changes', t.source.at + Math.max(0, inner), { focus: true });
  }
  const was = S.project.files.changes.replace(/\s*$/, '');
  const stub = `${was ? '\n\n' : ''}WorkSpec.task('${id}', (task) => {\n  task.onComplete(() => {\n    `;
  const end = '\n  });\n});\n';
  change({ changes: was + stub + end }, { flash: true });
  recompute();
  openAt('changes', was.length + stub.length, { focus: true });
}
export function openProblem(p) {
  const src = p.provenance?.source || '';
  const c = S.m?.constraints.find((x) => x.id === p.metric_id);
  const line = p.instance?.match(/^\/(?:changes|generator|constraints):(\d+):(\d+)/);
  const at = (file, l, col) =>
    S.project.files[file]
      .split('\n')
      .slice(0, l - 1)
      .reduce((n, x) => n + x.length + 1, 0) +
    col -
    1;
  if (c) return openAt('constraints', c.at, { editor: true });
  if (line) return openAt('changes', at('changes', +line[1], +line[2]), { editor: true });
  if (/^\/constraints/.test(p.instance) || src === FILE.constraints) {
    const n = p.instance.split('/')[2];
    return openAt('constraints', Math.max(0, n ? S.project.files.constraints.indexOf(n) : 0), {
      editor: true
    });
  }
  if (/^\/generator/.test(p.instance) || src === FILE.generator)
    return openAt('generator', 0, { editor: true });
  if (p.scope === 'custom') return go('simulate', 'rules');
  try {
    const n = nodeOf(parseTree(S.project.files.start), p.instance || '/simulation');
    return openAt('start', n?.start ?? 0, { editor: true });
  } catch {
    return openAt('start', S.fault?.offset ?? 0, { editor: true });
  }
}
const openFault = () => openAt('start', S.fault?.offset ?? 0, { editor: true });
export async function format(at) {
  const slot = slots[at]
    ? at
    : S.screen === 'editor'
      ? ['left', 'right'].find((s) => slots[s]?.ed.hasTextFocus()) ||
        (slots.left?.file === S.file || !slots.right?.host.isConnected ? 'left' : 'right')
      : 'side';
  const s = slots[slot];
  if (!s?.host.isConnected) return toast('Open a source file first.');
  await s.ed.getAction('editor.action.formatDocument').run();
  commitAll();
  toast(`Formatted ${nameOf(s.file)}.`);
}

/* ---------- Comparing two versions ---------- */
export async function diff(box, before, after, language = 'json') {
  if (!monaco && !plain) await load();
  if (!box.isConnected) return () => {};
  if (plain) {
    box.innerHTML = html`<textarea class="input mono" readonly aria-label="The new version">
${after}</textarea>`;
    return () => {};
  }
  box.replaceChildren();
  const a = monaco.editor.createModel(before, language);
  const b = monaco.editor.createModel(after, language);
  const ed = monaco.editor.createDiffEditor(box, {
    ...OPTIONS,
    readOnly: true,
    originalEditable: false,
    renderSideBySide: box.clientWidth > 760,
    hideUnchangedRegions: { enabled: true, contextLineCount: 3, minimumLineCount: 6 },
    renderOverviewRuler: false
  });
  ed.setModel({ original: a, modified: b });
  return () => {
    ed.dispose();
    a.dispose();
    b.dispose();
  };
}

/* ---------- The panes ---------- */
const code = (slot, id) => html`<div class="code" data-keep data-code="${slot}" data-file="${id}"></div>`;
function trail(id, slot) {
  const bits = [];
  if (S.fault && id === 'start')
    return html`<span class="bad cut">Line ${S.fault.line}: ${S.fault.message}</span>`;
  if (cursor?.slot === slot) {
    const m = S.m;
    const name =
      {
        task: () => m.taskById.get(cursor.id)?.name,
        object: () => m.nameOf(cursor.id),
        location: () => m.place(cursor.id),
        display: () => m.displays.find((d) => d.id === cursor.id)?.name
      }[cursor.kind]?.() || humanise(cursor.id);
    bits.push(btn('show-thing', name, { cls: 'link here', title: 'Show it in the model' }));
  }
  return html`<span class="cut">${FILE[id] || 'Kept in this project’s settings'}</span
    >${bits.map((b) => html`${icon('right')}${b}`)}`;
}
const partPick = (id) =>
  S.sel && (id === 'start' || (id === 'changes' && S.sel.kind === 'task'))
    ? pick(
        'How much to show',
        [
          ['whole', 'Whole file'],
          ['part', 'This part']
        ],
        S.scope,
        'scope',
        'small'
      )
    : '';
const seed = (id) =>
  id === 'generator'
    ? html`<label class="seed"
        ><span data-tip="The same seed gives the same random values each time.">Seed</span
        >${input('seed', S.project.seed, { number: true, label: 'Seed for random values' })}</label
      >`
    : '';
/* An empty Generator is normal, so say what the file is for. */
const EXAMPLE = `// Runs as time passes, for things that no task causes.
WorkSpec.onStart(({ set, state }) => {
    // Runs once, before the first task.
});

WorkSpec.onUpdate(({ time, change, random, state }) => {
    // Runs for every minute of the project.
});
`;
const unused = (id) =>
  id === 'generator' && !S.project.files.generator.trim()
    ? html`<p class="plain-note">
        This file is optional. Use it for things that change as time passes without a task, such as a room
        that cools or customers who arrive.
        ${btn('start-generator', 'Start from an example', { cls: 'link' })}
      </p>`
    : '';
export function pane(i, only, narrow) {
  const id = S.panes[i];
  const slot = i ? 'right' : 'left';
  const bad = (f) => (f === 'start' && S.fault ? '!' : '');
  return html`<section class="pane" aria-label="${nameOf(id)}">
    <div class="bar">
      ${tabs(
        i ? 'Right pane' : 'Left pane',
        SOURCES.map(([k, t]) => [
          k,
          t,
          bad(k) ? html`<span class="count bad" aria-label="cannot be read">!</span>` : ''
        ]),
        id,
        `pane-${i}`
      )}
      <div class="tools">
        ${i === 0 && S.behind ? btn('check', 'Check now', { icon: 'refresh', cls: 'line' }) : ''}${narrow ? '' : only ? btn('split', '', { icon: 'split', cls: 'icon', label: 'Show two files' }) : i ? btn('split', '', { icon: 'x', cls: 'icon', label: 'Show one file' }) : ''}
      </div>
    </div>
    <div class="path">
      ${trail(id, slot)}<span class="path-end"
        >${partPick(id)}${seed(id)}${btn('format', 'Format', { icon: 'text', arg: slot, title: 'Tidy the spacing of this file' })}</span
      >
    </div>
    ${unused(id)}${code(slot, id)}
  </section>`;
}
export function source() {
  const id = S.file === 'library' ? 'start' : S.file;
  return html`<section class="pane">
    <div class="path">
      ${select('side-file', SOURCES.slice(0, 4), id, { label: 'File' })}${S.fault && id === 'start' ? html`<span class="bad cut">Line ${S.fault.line}: ${S.fault.message}</span>` : ''}${partPick(id)}${seed(id)}${btn('dock-menu', '', { icon: 'panel', cls: 'icon', label: 'Where the source sits', menu: true })}
    </div>
    ${unused(id)}${code('side', id)}
  </section>`;
}

export const acts = {
  'pane-0': (id) => setPane(0, id),
  'pane-1': (id) => setPane(1, id),
  split: () => {
    S.panes =
      S.panes.length > 1 ? S.panes.slice(0, 1) : [S.panes[0], S.panes[0] === 'changes' ? 'start' : 'changes'];
    render();
  },
  scope: (v) => {
    S.scope = v;
    render();
  },
  'show-thing': () => {
    const c = cursor;
    if (c && S.m) choose(c.kind, c.id);
  },
  'dock-menu': (_, e) =>
    menu(
      e,
      [
        ['right', 'On the right'],
        ['left', 'On the left'],
        ['bottom', 'At the bottom']
      ].map(([id, text]) => ({
        text,
        checked: S.dock === id,
        run: () => {
          S.dock = id;
          savePrefs();
          render();
        }
      }))
    ),
  'start-generator': () => {
    change({ generator: EXAMPLE }, { flash: true });
    recompute();
    render();
  },
  format,
  reveal,
  'open-fault': openFault,
  check: () => {
    commitAll();
    recompute();
    render();
    toast(S.fault ? `Line ${S.fault.line} of the Starting State has a mistake.` : 'Checked.');
  }
};
function setPane(i, id) {
  commitAll();
  S.panes[i] = id;
  S.file = id;
  S.scope = 'whole';
  render();
}
export const sets = {
  'side-file': (id) => {
    commitAll();
    S.file = id;
    S.scope = 'whole';
    render();
  },
  seed: (v) => {
    const n = Number(v);
    if (!Number.isSafeInteger(n) || n < 0) {
      toast('A seed is a whole number, 0 or more.');
      return render();
    }
    configure({ seed: n });
  }
};
