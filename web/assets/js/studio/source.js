/* The five source files as text: one Monaco model for each, shown in up to three places.
   Monaco comes from the network. Without it, a plain text box edits the same files. */
import { html, btn, icon, input, select, pick, tabs, toast, menu, $, $$ } from './ui.js';
import {
  studio,
  hooks,
  change,
  configure,
  recompute,
  render,
  goTo,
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

const MONACO_URL = 'https://unpkg.com/monaco-editor@0.44.0/min/vs';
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
    ? (studio.project.settings.constraintLibrary ?? studio.project.settings.customMetrics?.catalog ?? '[]')
    : studio.project.files[id];

/* ---------- Loading Monaco ---------- */
let monaco = null;
let loading = null;
let plain = false;
function load() {
  return (loading ||= new Promise((resolve, reject) => {
    const script = document.createElement('script');
    const late = setTimeout(() => reject(new Error('timeout')), 12000);
    script.src = `${MONACO_URL}/loader.js`;
    script.onerror = () => reject(new Error('blocked'));
    script.onload = () => {
      window.require.config({ paths: { vs: MONACO_URL } });
      window.require(
        ['vs/editor/editor.main'],
        () => {
          clearTimeout(late);
          resolve(window.monaco);
        },
        reject
      );
    };
    document.head.append(script);
  })
    .then(async (loaded) => {
      monaco = loaded;
      setup();
      await Promise.all([schema(), declarations()]).catch(() => {});
      return loaded;
    })
    .catch(() => {
      plain = true;
    }));
}
async function schema() {
  const { $schema: _, ...schema } = await (await fetch(SCHEMA)).json();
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
        schema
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
  const probe = document.createElement('i');
  probe.style.color = `var(--${name})`;
  document.body.append(probe);
  const c = getComputedStyle(probe).color;
  probe.remove();
  const [r, g, b] = c.match(/[\d.]+/g).map(Number);
  return [r, g, b].map((value) => Math.round(value).toString(16).padStart(2, '0')).join('');
}
export function theme() {
  if (!monaco) return;
  const hexOf = colour;
  const dark = matchMedia('(prefers-color-scheme: dark)');
  const isDark = document.documentElement.dataset.theme
    ? document.documentElement.dataset.theme === 'dark'
    : dark.matches;
  const hex = (n, a = '') => `#${hexOf(n)}${a}`;
  monaco.editor.defineTheme('studio', {
    base: isDark ? 'vs-dark' : 'vs',
    inherit: true,
    rules: [
      { token: '', foreground: hexOf('ink') },
      { token: 'string.key.json', foreground: hexOf('code-key') },
      { token: 'string', foreground: hexOf('code-string') },
      { token: 'string.value.json', foreground: hexOf('code-string') },
      { token: 'number', foreground: hexOf('code-number') },
      { token: 'keyword', foreground: hexOf('code-word') },
      { token: 'keyword.json', foreground: hexOf('code-number') },
      { token: 'comment', foreground: hexOf('code-comment') },
      { token: 'delimiter', foreground: hexOf('soft') }
    ],
    colors: {
      'editor.background': hex('surface'),
      'editor.foreground': hex('ink'),
      'editorLineNumber.foreground': hex('faint'),
      'editorLineNumber.activeForeground': hex('ink'),
      'editor.lineHighlightBackground': hex('hover'),
      'editor.lineHighlightBorder': hex('surface', '00'),
      'editor.selectionBackground': hex('segment-on'),
      'editor.inactiveSelectionBackground': hex('press'),
      'editorCursor.foreground': hex('ink'),
      'editorIndentGuide.background1': hex('fine'),
      'editorIndentGuide.activeBackground1': hex('line'),
      'editorIndentGuide.background': hex('fine'),
      'editorIndentGuide.activeBackground': hex('line'),
      'editorGutter.background': hex('surface'),
      'editorOverviewRuler.border': hex('surface', '00'),
      'scrollbarSlider.background': hex('line', '99'),
      'scrollbarSlider.hoverBackground': hex('control', '99'),
      'scrollbarSlider.activeBackground': hex('control'),
      'scrollbar.shadow': hex('surface', '00'),
      'editorError.foreground': hex('bad'),
      'editorWarning.foreground': hex('warn'),
      'editorWidget.background': hex('raised'),
      'editorWidget.border': hex('line'),
      'editorHoverWidget.background': hex('raised'),
      'editorHoverWidget.border': hex('line'),
      'editorSuggestWidget.background': hex('raised'),
      'editorSuggestWidget.border': hex('line'),
      'editorSuggestWidget.selectedBackground': hex('picked'),
      'editorSuggestWidget.selectedForeground': hex('ink'),
      'editorSuggestWidget.highlightForeground': hex('ink'),
      'editorSuggestWidget.focusHighlightForeground': hex('ink'),
      'list.hoverBackground': hex('hover'),
      focusBorder: hex('ink'),
      'input.background': hex('surface'),
      'input.border': hex('control'),
      'diffEditor.insertedLineBackground': hex('code-added', 'cc'),
      'diffEditor.removedLineBackground': hex('code-removed', 'cc'),
      'diffEditor.insertedTextBackground': hex('code-added'),
      'diffEditor.removedTextBackground': hex('code-removed'),
      'diffEditor.border': hex('line'),
      ...Object.fromEntries(
        [1, 2, 3, 4, 5, 6].map((n) => [`editorBracketHighlight.foreground${n}`, hex('soft')])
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
      if (model !== models.start || !studio.model) return none;
      return {
        actions: corrections().map(({ problem, text }) => {
          const change = smallest(model.getValue(), text);
          const from = model.getPositionAt(change.start);
          const to = model.getPositionAt(change.end);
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
                  textEdit: { range: monaco.Range.fromPositions(from, to), text: change.text }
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
const show = (value) =>
  typeof value === 'string'
    ? value
    : value?.time
      ? `${value.time} on day ${value.day}`
      : JSON.stringify(value);
/* The package suggests when a task that starts too early could start. */
export function correct(problem) {
  const value = problem?.context?.suggested_start;
  if (value === undefined || problem.metric_id !== BLOCKING) return null;
  let doc;
  try {
    doc = valueOf(parseTree(studio.project.files.start));
  } catch {
    return null;
  }
  const task = item(doc.simulation, 'task', problem.context.task_id);
  if (!task) return null;
  task.start = value;
  return rewrite(studio.project.files.start, doc);
}
const corrections = () =>
  studio.model.problems.map((problem) => ({ problem, text: correct(problem) })).filter((x) => x.text);

/* ---------- Text in and out ---------- */
const models = {};
const waiting = new Map();
let quiet = false;
function modelOf(id) {
  if (models[id]) return models[id];
  const textModel = (models[id] = monaco.editor.createModel(
    textOf(id),
    LANGUAGE[id],
    monaco.Uri.parse(`inmemory://studio/${FILE[id] || 'constraint-library.json'}`)
  ));
  textModel.onDidChangeContent(() => {
    if (!quiet) typed(id, () => textModel.getValue());
  });
  return textModel;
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
  const entry = {
    read,
    timer: setTimeout(() => {
      if (whole(id, read())) return commit(id);
      entry.timer = setTimeout(() => commit(id), TYPING - SOON);
    }, SOON)
  };
  waiting.set(id, entry);
}
/* What was typed becomes an edit to the project. Edits close together undo as one. */
function commit(id) {
  const entry = waiting.get(id);
  if (!entry) return;
  clearTimeout(entry.timer);
  waiting.delete(id);
  if (!studio.project) return;
  const text = entry.read();
  if (text === textOf(id)) return;
  if (id === 'library') {
    const settings = { ...studio.project.settings, constraintLibrary: text };
    return configure({ settings });
  }
  change({ [id]: text }, { key: `type-${id}`, typed: true });
  if (studio.autoCheck) recompute();
  else studio.needsCheck = true;
  render();
}
export const commitAll = () => {
  for (const id of [...waiting.keys()]) commit(id);
};
const flashes = [];
hooks.text = (files, options = {}) => {
  if (options.typed) return;
  for (const file of files) {
    clearTimeout(waiting.get(file)?.timer);
    waiting.delete(file);
    const textModel = models[file];
    if (!textModel) continue;
    const next = textOf(file);
    const was = textModel.getValue();
    if (was === next) continue;
    const change = smallest(was, next);
    const from = textModel.getPositionAt(change.start);
    const b = textModel.getPositionAt(change.end);
    quiet = true;
    textModel.pushEditOperations(
      [],
      [{ range: monaco.Range.fromPositions(from, b), text: change.text }],
      () => null
    );
    quiet = false;
    if (options.flash) {
      const l1 = from.lineNumber;
      const l2 = textModel.getPositionAt(change.start + change.text.length).lineNumber;
      if (l2 - l1 < 60) flash(file, l1, l2);
    }
  }
};
function flash(id, firstLine, lastLine) {
  const textModel = models[id];
  const ids = textModel.deltaDecorations(
    [],
    [
      {
        range: new monaco.Range(firstLine, 1, lastLine, 1),
        options: { isWholeLine: true, className: 'changed-line' }
      }
    ]
  );
  const timer = setTimeout(() => {
    if (!textModel.isDisposed()) textModel.deltaDecorations(ids, []);
  }, 2200);
  flashes.push(timer);
}
/* A different project: its text replaces everything, with nothing marked as changed. */
export function opened() {
  for (const entry of waiting.values()) clearTimeout(entry.timer);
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
  const editor = monaco.editor.create(host, { ...OPTIONS, model: null, ariaLabel: 'Source' });
  const KeyMod = monaco.KeyMod;
  const KeyCode = monaco.KeyCode;
  const bind = (combo, f) => editor.addCommand(combo, () => f());
  bind(KeyMod.CtrlCmd | KeyCode.KeyZ, undo);
  bind(KeyMod.CtrlCmd | KeyMod.Shift | KeyCode.KeyZ, redo);
  bind(KeyMod.CtrlCmd | KeyCode.KeyY, redo);
  bind(KeyMod.CtrlCmd | KeyCode.KeyK, () => runs('search'));
  bind(KeyMod.CtrlCmd | KeyCode.Enter, () => runs('check'));
  editor.onDidChangeCursorPosition((event) => {
    if (event.reason === 3 || event.source === 'mouse' || event.source === 'keyboard') {
      cancelAnimationFrame(slots[slot].wait);
      slots[slot].wait = requestAnimationFrame(() => where(slot));
    }
  });
  editor.onDidBlurEditorText(commitAll);
  return (slots[slot] = { host, editor, marks: editor.createDecorationsCollection([]) });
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
  const view = slots[slot];
  if (!view.editor.getModel() || (view.file !== 'start' && view.file !== 'changes')) return;
  const textModel = view.editor.getModel();
  const at = textModel.getOffsetAt(view.editor.getPosition());
  let thing = null;
  if (view.file === 'start') {
    try {
      thing = thingAt(parseTree(textModel.getValue()), at);
    } catch {
      /* Not readable just now. */
    }
    if (thing?.kind === 'digital')
      thing.kind = studio.model?.digital.locations.some((l) => l.id === thing.id)
        ? 'digital-location'
        : 'digital-object';
  } else
    thing =
      studio.model?.tasks
        .map((t) => (t.source && at >= t.source.at && at <= t.source.end ? { kind: 'task', id: t.id } : null))
        .find(Boolean) || null;
  if (cursor?.slot === slot && cursor.id === thing?.id && cursor.kind === thing?.kind) return;
  cursor = thing ? { slot, ...thing } : null;
  render();
}
/* Lines that belong to what is selected, or null. */
function linesFor(id) {
  const selection = studio.selection;
  const textModel = models[id];
  const text = textModel.getValue();
  if (!selection) return null;
  let from;
  let to;
  if (id === 'start') {
    try {
      const tree = parseTree(text);
      const path = pathOf(valueOf(tree), selection);
      const node = path && nodeAt(tree, path);
      if (!node) return null;
      from = node.start;
      to = node.end;
    } catch {
      return null;
    }
  } else if (id === 'changes' && selection.kind === 'task') {
    const src = studio.model && taskSource(text, studio.model.refs, selection.id);
    if (!src) return null;
    from = src.at;
    to = src.end;
  } else return null;
  return [textModel.getPositionAt(from).lineNumber, textModel.getPositionAt(to).lineNumber];
}
const pathOf = (doc, selection) =>
  selection.kind === 'element'
    ? findPath(doc, 'display', studio.displayId, selection.id)
    : findPath(doc, selection.kind.startsWith('digital') ? 'digital' : selection.kind, selection.id);
/* Runs after every redraw. It does nothing unless something it shows has changed. */
export async function mount() {
  const boxes = $$('[data-code]');
  if (!boxes.length || !studio.project) return;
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
    const view = slots[slot] || make(slot);
    if (box.firstChild !== view.host) box.replaceChildren(view.host);
    if (view.file !== id) {
      if (view.file) (view.views ||= {})[view.file] = view.editor.saveViewState();
      view.editor.setModel(modelOf(id));
      view.file = id;
      view.editor.updateOptions({
        ariaLabel: `${nameOf(id)} source. Press ${/Mac/.test(navigator.platform) ? 'Control+Shift+M' : 'Control+M'} to let Tab leave the editor.`
      });
      if (view.views?.[id]) view.editor.restoreViewState(view.views[id]);
      view.sig = '';
    }
    const lines = linesFor(id);
    const only = lines && studio.editorScope === 'part';
    const sig = JSON.stringify([studio.selection, only, id]);
    view.marks.set(
      lines
        ? [
            {
              range: new monaco.Range(lines[0], 1, lines[1], 1),
              options: { isWholeLine: true, className: 'hit' }
            }
          ]
        : []
    );
    const last = view.editor.getModel().getLineCount();
    view.editor.setHiddenAreas?.(
      only
        ? [
            lines[0] > 1 && new monaco.Range(1, 1, lines[0] - 1, 1),
            lines[1] < last && new monaco.Range(lines[1] + 1, 1, last, 1)
          ].filter(Boolean)
        : []
    );
    if (sig !== view.sig && !view.editor.hasTextFocus()) {
      if (lines)
        view.editor.revealLinesInCenterIfOutsideViewport(lines[0], Math.min(lines[1], lines[0] + 12));
    }
    view.sig = sig;
    if (wanted?.file === id) {
      const p = view.editor.getModel().getPositionAt(wanted.at);
      view.editor.setPosition(p);
      view.editor.revealLineInCenter(p.lineNumber);
      if (wanted.focus) view.editor.focus();
      wanted = null;
    }
  }
  markers();
}
function fallback(box, id) {
  let textarea = $('textarea', box);
  if (!textarea) {
    box.innerHTML = html`<p class="soft plain-note">
        The full editor could not load, so this is a plain text box. Check the connection and reload to get it
        back.
      </p>
      <textarea class="input mono" spellcheck="false"></textarea>`;
    textarea = $('textarea', box);
    textarea.addEventListener('input', () => typed(textarea.dataset.file, () => textarea.value));
    textarea.addEventListener('blur', commitAll);
  }
  if (textarea.dataset.file !== id || (!waiting.has(id) && textarea.value !== textOf(id))) {
    textarea.dataset.file = id;
    textarea.setAttribute('aria-label', `${nameOf(id)} source`);
    textarea.value = textOf(id);
  }
  if (wanted?.file === id) {
    textarea.setSelectionRange(wanted.at, wanted.at);
    if (wanted.focus) textarea.focus();
    wanted = null;
  }
}

/* ---------- What is wrong, under the text it is about ---------- */
function markers() {
  if (!monaco) return;
  const now = `${Object.keys(models)}|${studio.fault?.offset ?? ''}|${studio.project.files.changes}`;
  if (checked === studio.model && seen === now) return;
  checked = studio.model;
  seen = now;
  const model = studio.model;
  const Severity = monaco.MarkerSeverity;
  const level = { error: Severity.Error, warning: Severity.Warning, info: Severity.Info };
  const put = (id, list) => {
    if (models[id]) monaco.editor.setModelMarkers(models[id], 'workspec', list);
  };
  const span = (model, a, b) => {
    const from = model.getPositionAt(a);
    const to = model.getPositionAt(Math.max(a + 1, b));
    return {
      startLineNumber: from.lineNumber,
      startColumn: from.column,
      endLineNumber: to.lineNumber,
      endColumn: to.column
    };
  };
  if (!model || studio.stale) return put('start', []);
  if (models.start) {
    let tree;
    try {
      tree = parseTree(models.start.getValue());
    } catch {
      return put('start', []);
    }
    put(
      'start',
      model.problems
        .filter((problem) => problem.instance?.startsWith('/simulation') && problem.severity !== 'info')
        .slice(0, 200)
        .map((problem) => {
          let node = nodeOf(tree, problem.instance);
          if (node?.type === 'object') {
            const id = node.props.find((event) => event.key === 'id');
            if (id) node = { start: id.start, end: id.node.end };
          }
          return (
            node && {
              ...span(models.start, node.start, Math.min(node.end, node.start + 200)),
              message: problem.detail,
              severity: level[problem.severity] || Severity.Warning,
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
        studio.project.files.changes,
        model.tasks.map((task) => task.id)
      ).diagnostics.map((problem) => ({
        ...span(models.changes, problem.offset ?? 0, problem.endOffset ?? (problem.offset ?? 0) + 1),
        message: problem.message,
        severity: level[problem.severity] || Severity.Error,
        source: 'WorkSpec'
      }))
    );
  if (models.constraints)
    put(
      'constraints',
      model.constraints
        .filter((constraint) => constraint.problem)
        .map((constraint) => ({
          ...span(models.constraints, constraint.at, constraint.at + constraint.id.length + 2),
          message: constraint.problem.detail,
          severity: level[constraint.problem.severity] || Severity.Error,
          source: 'WorkSpec'
        }))
    );
  if (models.generator) {
    const problem = model.problems.find((problem) => problem.metric_id.startsWith('generator.'));
    put(
      'generator',
      problem
        ? [
            {
              ...span(models.generator, 0, 1),
              message: problem.detail,
              severity: Severity.Error,
              source: 'WorkSpec'
            }
          ]
        : []
    );
  }
}
/* The value a problem points at, or its nearest parent that exists. */
function nodeOf(tree, pointer) {
  const path = String(pointer)
    .split('/')
    .slice(1)
    .map((key) => key.replace(/~1/g, '/').replace(/~0/g, '~'));
  for (; path.length; path.pop()) {
    const node = nodeAt(
      tree,
      path.map((key) => (/^\d+$/.test(key) ? +key : key))
    );
    if (node) return node;
  }
  return null;
}

/* ---------- Finding a place in the text ---------- */
const inSide = (file, at, focus) => {
  studio.sidePanel = 'source';
  studio.file = file;
  studio.editorScope = 'whole';
  wanted = at == null ? null : { file, at, focus };
};
export function openAt(file, at, options = {}) {
  if (studio.screen === 'editor' || options.editor) {
    const i = studio.panes.indexOf(file);
    if (i < 0) studio.panes[0] = file;
    studio.file = file;
    wanted = { file, at: at ?? 0, focus: true };
    if (studio.screen !== 'editor') return goTo('editor');
    return render();
  }
  if (studio.screen === 'projects' || studio.screen === 'assets') studio.screen = 'model';
  inSide(file, at, options.focus);
  render();
}
export function reveal() {
  const selection = studio.selection;
  if (!selection) return;
  commitAll();
  try {
    const tree = parseTree(studio.project.files.start);
    const n = nodeAt(tree, pathOf(valueOf(tree), selection));
    openAt('start', n?.start);
  } catch {
    openAt('start', studio.fault?.offset);
  }
}
/* To the code that says what a task changes, written first if there is none. */
export function editChanges(id) {
  const model = studio.model;
  const task = model.taskById.get(id);
  if (!task) return;
  studio.selection = { kind: 'task', id };
  if (task.source) {
    const inner = task.source.text.search(/=>\s*\{\s*\n?\s*/);
    return openAt('changes', task.source.at + Math.max(0, inner), { focus: true });
  }
  const was = studio.project.files.changes.replace(/\s*$/, '');
  const stub = `${was ? '\n\n' : ''}WorkSpec.task('${id}', (task) => {\n  task.onComplete(() => {\n    `;
  const end = '\n  });\n});\n';
  change({ changes: was + stub + end }, { flash: true });
  recompute();
  openAt('changes', was.length + stub.length, { focus: true });
}
export function openProblem(problem) {
  const src = problem.provenance?.source || '';
  const constraint = studio.model?.constraints.find((x) => x.id === problem.metric_id);
  const line = problem.instance?.match(/^\/(?:changes|generator|constraints):(\d+):(\d+)/);
  const at = (file, line, col) =>
    studio.project.files[file]
      .split('\n')
      .slice(0, line - 1)
      .reduce((n, x) => n + x.length + 1, 0) +
    col -
    1;
  if (constraint) return openAt('constraints', constraint.at, { editor: true });
  if (line) return openAt('changes', at('changes', +line[1], +line[2]), { editor: true });
  if (/^\/constraints/.test(problem.instance) || src === FILE.constraints) {
    const n = problem.instance.split('/')[2];
    return openAt('constraints', Math.max(0, n ? studio.project.files.constraints.indexOf(n) : 0), {
      editor: true
    });
  }
  if (/^\/generator/.test(problem.instance) || src === FILE.generator)
    return openAt('generator', 0, { editor: true });
  if (problem.scope === 'custom') return goTo('simulate', 'rules');
  try {
    const n = nodeOf(parseTree(studio.project.files.start), problem.instance || '/simulation');
    return openAt('start', n?.start ?? 0, { editor: true });
  } catch {
    return openAt('start', studio.fault?.offset ?? 0, { editor: true });
  }
}
const openFault = () => openAt('start', studio.fault?.offset ?? 0, { editor: true });
export async function format(at) {
  const slot = slots[at]
    ? at
    : studio.screen === 'editor'
      ? ['left', 'right'].find((s) => slots[s]?.editor.hasTextFocus()) ||
        (slots.left?.file === studio.file || !slots.right?.host.isConnected ? 'left' : 'right')
      : 'side';
  const view = slots[slot];
  if (!view?.host.isConnected) return toast('Open a source file first.');
  await view.editor.getAction('editor.action.formatDocument').run();
  commitAll();
  toast(`Formatted ${nameOf(view.file)}.`);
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
  const original = monaco.editor.createModel(before, language);
  const modified = monaco.editor.createModel(after, language);
  const editor = monaco.editor.createDiffEditor(box, {
    ...OPTIONS,
    readOnly: true,
    originalEditable: false,
    renderSideBySide: box.clientWidth > 760,
    hideUnchangedRegions: { enabled: true, contextLineCount: 3, minimumLineCount: 6 },
    renderOverviewRuler: false
  });
  editor.setModel({ original, modified });
  return () => {
    editor.dispose();
    original.dispose();
    modified.dispose();
  };
}

/* ---------- The panes ---------- */
const code = (slot, id) => html`<div class="code" data-keep data-code="${slot}" data-file="${id}"></div>`;
function trail(id, slot) {
  const bits = [];
  if (studio.fault && id === 'start')
    return html`<span class="bad cut">Line ${studio.fault.line}: ${studio.fault.message}</span>`;
  if (cursor?.slot === slot) {
    const model = studio.model;
    const name =
      {
        task: () => model.taskById.get(cursor.id)?.name,
        object: () => model.nameOf(cursor.id),
        location: () => model.place(cursor.id),
        display: () => model.displays.find((display) => display.id === cursor.id)?.name
      }[cursor.kind]?.() || humanise(cursor.id);
    bits.push(btn('show-thing', name, { cls: 'link here', title: 'Show it in the model' }));
  }
  return html`<span class="cut">${FILE[id] || 'Kept in this project’s settings'}</span
    >${bits.map((b) => html`${icon('right')}${b}`)}`;
}
const partPick = (id) =>
  studio.selection && (id === 'start' || (id === 'changes' && studio.selection.kind === 'task'))
    ? pick(
        'How much to show',
        [
          ['whole', 'Whole file'],
          ['part', 'This part']
        ],
        studio.editorScope,
        'scope',
        'small'
      )
    : '';
const seed = (id) =>
  id === 'generator'
    ? html`<label class="seed"
        ><span data-tip="The same seed gives the same random values each time.">Seed</span
        >${input('seed', studio.project.seed, { number: true, label: 'Seed for random values' })}</label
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
  id === 'generator' && !studio.project.files.generator.trim()
    ? html`<p class="plain-note">
        This file is optional. Use it for things that change as time passes without a task, such as a room
        that cools or customers who arrive.
        ${btn('start-generator', 'Start from an example', { cls: 'link' })}
      </p>`
    : '';
export function pane(position, only, narrow) {
  const id = studio.panes[position];
  const slot = position ? 'right' : 'left';
  const bad = (f) => (f === 'start' && studio.fault ? '!' : '');
  return html`<section class="pane" aria-label="${nameOf(id)}">
    <div class="bar">
      ${tabs(
        position ? 'Right pane' : 'Left pane',
        SOURCES.map(([id, title]) => [
          id,
          title,
          bad(id) ? html`<span class="count bad" aria-label="cannot be read">!</span>` : ''
        ]),
        id,
        `pane-${position}`
      )}
      <div class="tools">
        ${position === 0 && studio.needsCheck ? btn('check', 'Check now', { icon: 'refresh', cls: 'line' }) : ''}${narrow ? '' : only ? btn('split', '', { icon: 'split', cls: 'icon', label: 'Show two files' }) : position ? btn('split', '', { icon: 'x', cls: 'icon', label: 'Show one file' }) : ''}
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
  const id = studio.file === 'library' ? 'start' : studio.file;
  return html`<section class="pane">
    <div class="path">
      ${select('side-file', SOURCES.slice(0, 4), id, { label: 'File' })}${studio.fault && id === 'start' ? html`<span class="bad cut">Line ${studio.fault.line}: ${studio.fault.message}</span>` : ''}${partPick(id)}${seed(id)}${btn('dock-menu', '', { icon: 'panel', cls: 'icon', label: 'Where the source sits', menu: true })}
    </div>
    ${unused(id)}${code('side', id)}
  </section>`;
}

/* The check an edit makes, for when automatic checking is off. */
export function checkNow() {
  commitAll();
  recompute();
  render();
}
export const acts = {
  'pane-0': (id) => setPane(0, id),
  'pane-1': (id) => setPane(1, id),
  split: () => {
    studio.panes =
      studio.panes.length > 1
        ? studio.panes.slice(0, 1)
        : [studio.panes[0], studio.panes[0] === 'changes' ? 'start' : 'changes'];
    render();
  },
  scope: (value) => {
    studio.editorScope = value;
    render();
  },
  'show-thing': () => {
    const c = cursor;
    if (c && studio.model) choose(c.kind, c.id);
  },
  'dock-menu': (_, event) =>
    menu(
      event,
      [
        ['right', 'On the right'],
        ['left', 'On the left'],
        ['bottom', 'At the bottom']
      ].map(([id, text]) => ({
        text,
        checked: studio.dock === id,
        run: () => {
          studio.dock = id;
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
    checkNow();
    toast(studio.fault ? `Line ${studio.fault.line} of the Starting State has a mistake.` : 'Checked.');
  }
};
function setPane(i, id) {
  commitAll();
  studio.panes[i] = id;
  studio.file = id;
  studio.editorScope = 'whole';
  render();
}
export const sets = {
  'side-file': (id) => {
    commitAll();
    studio.file = id;
    studio.editorScope = 'whole';
    render();
  },
  seed: (value) => {
    const count = Number(value);
    if (!Number.isSafeInteger(count) || count < 0) {
      toast('A seed is a whole number, 0 or more.');
      return render();
    }
    configure({ seed: count });
  }
};
