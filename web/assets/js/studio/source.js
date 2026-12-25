/* The five source files as text: one Monaco model for each, shown in up to three places.
   Monaco comes from the network. Until it is here, or without it, a plain text box edits the same files. */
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
import { parseTree, valueOf, nodeAt, findPath, thingAt, smallest } from './source-tools.js';
import { analyse } from './run.js';
import { $$ } from './html.js';
import { clamp } from './format.js';
import { toast, menu } from './layers.js';
import { FILE } from './project-files.js';
import { taskSources } from './code-scan.js';
import { theme, monaco, OPTIONS, stage, load, whenLoaded } from './monaco.js';
import { plainEditor, lineOf } from './plain-editor.js';
import { correct, suggestedStart } from './corrections.js';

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

function setup() {
  theme();
  /* Quick Fix gives its usual key to the emoji picker, and says so wherever its own key is shown. */
  monaco.editor.addKeybindingRules([
    { keybinding: monaco.KeyMod.CtrlCmd | monaco.KeyCode.Period, command: '-editor.action.quickFix' },
    {
      keybinding: monaco.KeyMod.Alt | monaco.KeyCode.Enter,
      command: 'editor.action.quickFix',
      when: 'editorHasCodeActionsProvider && textInputFocus && !editorReadonly'
    }
  ]);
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
            title: `Start it at ${suggestedStart(problem)}, when it can start`,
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
whenLoaded(setup);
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
  for (const slot in plains) plains[slot].file = '';
  seen = '';
  checked = null;
  wanted = null;
}

/* ---------- Editors in the page ---------- */
const slots = {};
const plains = {};
let seen = '';
let checked = null;
let wanted = null;
export let cursor = null;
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
  bind(KeyMod.CtrlCmd | KeyCode.Period, () => runs('icon'));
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
  const textModel = view.editor.getModel();
  if (textModel)
    pointAt(slot, view.file, textModel.getValue(), textModel.getOffsetAt(view.editor.getPosition()));
}
function pointAt(slot, file, text, at) {
  if (file !== 'start' && file !== 'changes') return;
  let thing = null;
  if (file === 'start') {
    try {
      thing = thingAt(parseTree(text), at);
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
function linesFor(id, text) {
  const selection = studio.selection;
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
    const src = studio.model && taskSources(text, studio.model.refs, selection.id)[0];
    if (!src) return null;
    from = src.at;
    to = src.end;
  } else return null;
  return [lineOf(text, from), lineOf(text, to)];
}
const pathOf = (doc, selection) =>
  selection.kind === 'element'
    ? findPath(doc, 'display', studio.displayId, selection.id)
    : findPath(doc, selection.kind.startsWith('digital') ? 'digital' : selection.kind, selection.id);
/* Runs after every redraw. It does nothing unless something it shows has changed. */
let asked = false;
export function mount() {
  const boxes = $$('[data-code]');
  if (!boxes.length || !studio.project) return;
  if (!asked) {
    asked = true;
    load().then(render);
  }
  for (const box of boxes) {
    const slot = box.dataset.code;
    const id = box.dataset.file;
    if (!monaco || plains[slot]?.composing) {
      plain(box, slot, id);
      continue;
    }
    const view = slots[slot] || make(slot);
    const left = plains[slot];
    /* Read before the box leaves the page, which clears all three. */
    if (left)
      Object.assign(left, {
        focused: document.activeElement === left.box,
        top: left.box.scrollTop,
        across: left.box.scrollLeft
      });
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
    const lines = linesFor(id, view.editor.getModel().getValue());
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
    if (left) {
      delete plains[slot];
      if (left.file === id) {
        takeOver(view.editor, left);
        view.sig = sig;
      }
    }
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
/* The same file in the plain editor. */
function plain(box, slot, id) {
  const view = (plains[slot] ||= plainEditor({
    typed: () => typed(view.file, () => view.box.value),
    blur: commitAll,
    moved: () => pointAt(slot, view.file, view.box.value, view.box.selectionStart),
    composed: render,
    undo,
    redo
  }));
  if (box.firstChild !== view.host) box.replaceChildren(view.host);
  if (view.file !== id) {
    commitAll();
    view.open(id, textOf(id), `${nameOf(id)} source`);
    view.sig = '';
  } else if (!waiting.has(id) && view.box.value !== textOf(id)) view.setText(textOf(id));
  view.note(stage);
  const lines = linesFor(id, view.box.value);
  view.mark(lines);
  const sig = JSON.stringify([studio.selection, id]);
  if (sig !== view.sig && lines && document.activeElement !== view.box) view.reveal(lines[0]);
  view.sig = sig;
  if (wanted?.file === id) {
    view.box.setSelectionRange(wanted.at, wanted.at);
    view.reveal(lineOf(view.box.value, wanted.at));
    if (wanted.focus) view.box.focus({ preventScroll: true });
    wanted = null;
  }
}
/* The code editor arrived while someone was working in the plain one. It opens with their text, their
   selection and their place in the file, and has the focus if they were typing. */
function takeOver(editor, left) {
  const textModel = editor.getModel();
  const { box, file, focused } = left;
  const entry = waiting.get(file);
  if (entry) {
    quiet = true;
    textModel.setValue(box.value);
    quiet = false;
    entry.read = () => textModel.getValue();
  }
  const from = textModel.getPositionAt(box.selectionStart);
  const to = textModel.getPositionAt(box.selectionEnd);
  editor.setSelection(
    box.selectionDirection === 'backward'
      ? monaco.Selection.fromPositions(to, from)
      : monaco.Selection.fromPositions(from, to)
  );
  editor.layout();
  editor.setScrollPosition({ scrollTop: left.top, scrollLeft: left.across });
  if (focused) editor.focus();
}

/* ---------- The cursor, for the emoji picker ---------- */
/* What the editor that holds el shows, and where its cursor is: { file, text, from, to, at, box }. at is the
   cursor itself, and box its place on the screen. put() writes there, in whichever editor there is by then.
   Returns null when el is not the text of an editor. */
export function caretIn(el) {
  const holder = el?.closest?.('[data-code]');
  if (!holder) return null;
  const { code: slot, file } = holder.dataset;
  const plainOne = plains[slot]?.box === el ? plains[slot] : null;
  const view = plainOne ? null : slots[slot];
  if (!plainOne && !(view && el.matches('.inputarea'))) return null;
  commitAll();
  const place = plainOne ? plainCaret(plainOne) : codeCaret(view);
  /* The cursor may be out of sight. The picker then opens at the edge it is behind. */
  const room = holder.getBoundingClientRect();
  const y = clamp(place.box.y, room.top, room.bottom - (place.box.bottom - place.box.y));
  const box = {
    x: clamp(place.box.x, room.left, room.right),
    y,
    bottom: y + (place.box.bottom - place.box.y)
  };
  return {
    ...place,
    box,
    file,
    put(from, to, text) {
      const plainNow = plains[slot];
      if (plainNow) plainNow.insert(from, to, text);
      else {
        const { editor } = slots[slot];
        const textModel = editor.getModel();
        const range = monaco.Range.fromPositions(textModel.getPositionAt(from), textModel.getPositionAt(to));
        editor.focus();
        editor.setSelection(range);
        editor.executeEdits('emoji', [{ range, text, forceMoveMarkers: true }]);
        editor.setPosition(textModel.getPositionAt(from + text.length));
      }
      commitAll();
    },
    focus: () => (plains[slot]?.box || slots[slot].editor).focus()
  };
}
const plainCaret = (view) => {
  const { box } = view;
  const { selectionStart: from, selectionEnd: to } = box;
  return {
    text: box.value,
    from,
    to,
    at: box.selectionDirection === 'backward' ? from : to,
    box: view.caret()
  };
};
function codeCaret({ editor, host }) {
  const textModel = editor.getModel();
  const selection = editor.getSelection();
  const position = editor.getPosition();
  const { left, top } = host.getBoundingClientRect();
  const seen = editor.getScrolledVisiblePosition(position) || { left: 0, top: 0, height: OPTIONS.lineHeight };
  return {
    text: textModel.getValue(),
    from: textModel.getOffsetAt(selection.getStartPosition()),
    to: textModel.getOffsetAt(selection.getEndPosition()),
    at: textModel.getOffsetAt(position),
    box: { x: left + seen.left, y: top + seen.top, bottom: top + seen.top + seen.height }
  };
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
        .flatMap((problem) => [problem, ...problem.also])
        .filter((problem) => problem.instance?.startsWith('/simulation') && problem.severity !== 'info')
        .slice(0, 200)
        .map((problem) => {
          let node = nodeOf(tree, problem);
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
    const at = model.unread.find((unread) => unread.file === 'generator')?.offset ?? 0;
    put(
      'generator',
      problem
        ? [
            {
              ...span(models.generator, at, at + 1),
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
/* Where the document has what a problem is about. A clash over a performer points nowhere, but names its task. */
function nodeOf(tree, { instance, context }) {
  if (/^\/\//.test(instance) && context?.task_id) {
    const path = pathOf(valueOf(tree), { kind: 'task', id: context.task_id });
    if (path) return nodeAt(tree, path);
  }
  const path = String(instance || '/simulation')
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
  const unread = studio.model?.unread.find((file) => file.key === problem.key);
  if (unread) return openAt(unread.file, unread.offset ?? 0, { editor: true });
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
    const n = nodeOf(parseTree(studio.project.files.start), problem);
    return openAt('start', n?.start ?? 0, { editor: true });
  } catch {
    return openAt('start', studio.fault?.offset ?? 0, { editor: true });
  }
}
export const openFault = () => openAt('start', studio.fault?.offset ?? 0, { editor: true });
export async function format(at) {
  const slot = slots[at]
    ? at
    : studio.screen === 'editor'
      ? ['left', 'right'].find((s) => slots[s]?.editor.hasTextFocus()) ||
        (slots.left?.file === studio.file || !slots.right?.host.isConnected ? 'left' : 'right')
      : 'side';
  const view = slots[slot];
  if (!monaco) return toast('Format needs the full editor, which has not loaded.');
  if (!view?.host.isConnected) return toast('Open a source file first.');
  await view.editor.getAction('editor.action.formatDocument').run();
  commitAll();
  toast(`Formatted ${nameOf(view.file)}.`);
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
  'dock-menu': (_, el) =>
    menu(
      el,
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
  'open-unread': () => {
    const [{ file, offset = 0 }] = studio.model.unread;
    openAt(file, offset, { editor: true });
  },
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
/* An empty Generator is normal, so say what the file is for. */
export const EXAMPLE = `// Runs as time passes, for things that no task causes.
WorkSpec.onStart(({ set, state }) => {
    // Runs once, before the first task.
});

WorkSpec.onUpdate(({ time, change, random, state }) => {
    // Runs for every minute of the project.
});
`;
