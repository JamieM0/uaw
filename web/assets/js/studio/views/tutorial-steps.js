/* What each step of the tutorial asks for. check: whether the project or the screen shows it, asked of the
   model and never of the page. It gives { met } with what is true now, { miss } with what is still wrong, or
   null when there is nothing to say yet. where: the control to use next. make: the same step done for
   someone who is stuck. */
import { studio, change, edit, goTo, openProblems, recompute, render, select, redoes } from '../session.js';
import { play, setTime } from '../clock.js';
import { SEPARATOR, label, value } from '../model.js';
import { readDuration, writeDuration, writeStart } from '../calendar.js';
import { parseClock, prop, show } from '../format.js';
import { $, $$ } from '../html.js';
import { addLocation, addObject, addTask, item, setAt, typesOf } from '../edit.js';
import { addChange, dropChange, readChanges } from '../changes-source.js';
import { addRule, checkFor, placeOf, ruleFrom } from '../rules-source.js';
import { readingOf, resolve } from '../run.js';
import { inCode } from './tutorial-guide.js';

/* ---------- Finding the things of the story ----------
   By name, because that is what the step says. Something added since the step began may still have
   another name, and that is the one to talk about. */
const plain = (text) =>
  String(text ?? '')
    .trim()
    .replace(/\s+/g, ' ')
    .toLowerCase();
const same = (a, b) => plain(a) === plain(b);
export const idsOf = (model) =>
  new Set([...model.objects, ...model.locations, ...model.tasks].map((one) => one.id));
const called = (list, name) => list.find((one) => same(one.name, name));
const added = (list) => list.findLast((one) => !studio.lesson.was.ids.has(one.id));
const boxes = () => called(studio.model.objects, 'Boxes') || studio.model.byId.get('boxes');
const kits = () => called(studio.model.objects, 'Kits');
const sealer = () => called(studio.model.objects, 'Sealer') || studio.model.byId.get('sealer');
const shelf = () => called(studio.model.locations, 'Shelf');
const packer = () => called(studio.model.objects, 'Packer') || studio.model.byId.get('packer');
const packing = () => called(studio.model.tasks, 'Pack kit');
const starting = (object) => object?.properties?.quantity;
const say = (text) => ({ miss: text });

/* ---------- What a task does to a quantity ---------- */
const changesOf = (task) => {
  const text = studio.project.files.changes;
  return readChanges(text, readingOf(text), task.id).items;
};
const isShift = (change, object, by) =>
  !change.custom &&
  !change.held &&
  change.kind === 'change' &&
  change.phase === 'completion' &&
  change.target === object.id &&
  change.property === 'quantity' &&
  change.value === by;
/* True when the run shows it: nothing until the task ends, and then this much. */
function shifts(object, by) {
  const { model } = studio;
  const task = packing();
  if (!task?.scheduled || !object) return false;
  const first = starting(object);
  const at = (time) => value(model, object.id, 'quantity', time);
  return at(task.start) === first && at(task.end - 0.01) === first && at(task.end) === first + by;
}
const way = (by) => (by < 0 ? 'down' : 'up');
function wrongShift(object, by) {
  const items = changesOf(packing());
  const index = items.findLastIndex(
    (change) => !isShift(change, boxes(), -1) && !(kits() && isShift(change, kits(), 1))
  );
  if (index < 0) {
    const twice = items.findLastIndex((change) => isShift(change, object, by));
    return twice < 0 || items.findIndex((change) => isShift(change, object, by)) === twice
      ? null
      : { ...say(`${object.name} goes ${way(by)} more than once. Delete one of the two.`), index: twice };
  }
  const one = items[index];
  const name = studio.model.nameOf(one.target);
  const told = one.custom
    ? `That code does something else. ${object.name} quantity should go ${way(by)} by 1.`
    : one.target !== object.id
      ? `That changes ${name}. Choose ${object.name}.`
      : one.property !== 'quantity'
        ? `That changes the ${prop(one.property).name.toLowerCase()}. Choose Quantity.`
        : one.held
          ? `That lasts only while the task runs. Choose When it finishes.`
          : one.phase !== 'completion'
            ? `${name} goes ${way(one.value)} when the task starts. Choose When it finishes.`
            : one.kind !== 'change'
              ? `That makes ${name} ${show(one.value)}. Choose Goes ${way(by)} by, and 1.`
              : Math.sign(one.value) !== Math.sign(by)
                ? `${name} goes ${way(one.value)}. Choose Goes ${way(by)} by.`
                : `${name} goes ${way(by)} by ${show(Math.abs(one.value))}. Make it 1.`;
  return { ...say(told), index };
}

/* ---------- The rule ---------- */
const ruleOf = (constraint) => {
  const source = studio.project.files.constraints;
  const place = placeOf(source, constraint.at);
  return place && ruleFrom(source.slice(place.from, place.to));
};
/* A rule that someone wrote as code is tried out: it has to hold while the boxes just last, and break as
   soon as one is missing. */
const tried = new Map();
function behaves(constraint) {
  const { files } = studio.project;
  const key = [files.start, files.changes, files.constraints, constraint.id].join(SEPARATOR);
  if (!tried.has(key)) {
    const breaks = (quantity) => {
      const doc = structuredClone(studio.model.doc);
      item(doc.simulation, 'object', boxes().id).properties.quantity = quantity;
      const { model } = resolve({ ...files, start: JSON.stringify(doc) }, { seed: studio.project.seed });
      return model.problems.some((problem) => problem.metric_id === constraint.id);
    };
    tried.clear();
    tried.set(key, breaks(0) && !breaks(1));
  }
  return tried.get(key);
}
const isRight = (rule) =>
  rule.kind === 'limit' &&
  rule.object === boxes().id &&
  rule.property === 'quantity' &&
  rule.limit === 'min' &&
  rule.value === 0;
const theRule = () =>
  studio.model.constraints.find((constraint) => {
    const rule = ruleOf(constraint);
    return rule ? isRight(rule) : behaves(constraint);
  });
function wrongRule() {
  const constraint = studio.model.constraints.at(-1);
  if (!constraint) return null;
  const rule = ruleOf(constraint);
  const told = !rule
    ? 'That rule doesn’t stop Boxes from going below 0.'
    : rule.kind !== 'limit'
      ? 'Choose “A value stays within a limit” for this rule.'
      : rule.object !== boxes().id
        ? `That rule is about ${studio.model.nameOf(rule.object)}. Choose Boxes.`
        : rule.property !== 'quantity'
          ? `That rule is about the ${prop(rule.property).name.toLowerCase()}. Choose Quantity.`
          : rule.limit !== 'min'
            ? 'That says At most. Choose At least.'
            : `That says at least ${show(rule.value)}. Make it 0.`;
  return { ...say(told), id: constraint.id };
}
const broken = () => {
  const rule = theRule();
  return rule && openProblems().find((problem) => problem.metric_id === rule.id);
};

/* ---------- The sealer ---------- */
const HEAT = 8;
const LINE = (by) => `change('sealer', 'temperature_c', ${by});`;
const heatOf = () => studio.model.series.get(`${sealer()?.id}${SEPARATOR}temperature_c`)?.points || [];
/* How much warmer it gets each minute, or null when that is not the same all the time. */
function heating() {
  const { start, end } = studio.model;
  const rates = new Set();
  for (let time = start + 1; time <= end; time++) {
    const at = (when) => value(studio.model, sealer()?.id, 'temperature_c', when);
    rates.add(Math.round((at(time) - at(time - 1)) * 1000) / 1000);
  }
  return rates.size === 1 ? [...rates][0] : null;
}

/* ---------- The way to a control ----------
   Each gives the control to use next, as a selector, or as a list from which the first in sight is taken. */
const dialogOpen = () => $('#layer .dialog');
const to = (screen, view) =>
  studio.screen !== screen
    ? `#head nav [data-arg="${screen}"]`
    : view && studio.view[screen] !== view
      ? `.bar [data-act="view-${screen}"][data-arg="${view}"]`
      : null;
const picked = (kind, id) => studio.selection?.kind === kind && studio.selection.id === id;
/* A field of something, in the panel. A folded section is unfolded first. */
const inPanel = (kind, id, view, row, control) =>
  !picked(kind, id)
    ? to('model', view) || [row, '.bar [data-live="find"]']
    : studio.sidePanel !== 'inspector'
      ? '#side [data-act="side"][data-arg="inspector"]'
      : [control, '#side [data-act="fold"][aria-expanded="false"]'].flat();
const inObject = (id, control) =>
  inPanel(
    'object',
    id,
    'objects',
    `.table [data-act="select-object"][data-arg="${id}"]`,
    studio.inspect === 'start' ? control : '#side [data-act="inspect"][data-arg="start"]'
  );
const setting = (set, arg) => `#side [data-set="${set}"]${arg ? `[data-arg="${arg}"]` : ''}`;
const inTask = (id, control) =>
  inPanel('task', id, 'process', `.table [data-act="select-task"][data-arg="${id}"]`, control);
const boxesQuantity = () => inObject(boxes().id, setting('prop', 'quantity'));
/* In a form: the first thing that is not yet as the step says, and then its main button. */
function inForm(fields) {
  const form = dialogOpen();
  const next = fields.find(([, right]) => !right(form));
  return `#layer .dialog ${next ? next[0] : 'footer [type="submit"]'}`;
}
const has = (form, name) => $(`[name="${name}"]`, form);
const text = (form, name) => has(form, name)?.value ?? '';
const chosen = (form, name) =>
  has(form, name)?.type === 'radio' ? $(`[name="${name}"]:checked`, form)?.value : text(form, name);
const typed = (name, wanted) => [`[name="${name}"]`, (form) => same(text(form, name), wanted)];
const chose = (name, wanted) => [`[name="${name}"]`, (form) => chosen(form, name) === wanted];
const ticked = (name, wanted) => [
  `label:has([name="${name}"][value="${wanted}"])`,
  (form) => chosen(form, name) === wanted
];

/* ---------- Doing a step for someone ---------- */
const NEW = { flash: true };
const write = (part, source) => {
  change({ [part]: source }, NEW);
  recompute();
  render();
};
const FILES = () => studio.lesson.files;
const settle = (object, quantity) => {
  goTo('model', 'objects');
  studio.sidePanel = 'inspector';
  edit((sim) => setAt(item(sim, 'object', object.id), 'properties.quantity', quantity), NEW);
  select('object', object.id, { inspect: 'start' });
};
const objectNamed = (name, type, location, found) => {
  if (found) {
    edit((sim) => Object.assign(item(sim, 'object', found.id), { name, type, location }), NEW);
    return found.id;
  }
  return edit((sim) => addObject(sim, { name, type, location }, studio.project.settings), NEW);
};
function setShift(object, by) {
  const task = packing();
  const mine = (change) => !change.custom && change.target === object.id && change.property === 'quantity';
  let source = studio.project.files.changes;
  for (let item; (item = readChanges(source, readingOf(source), task.id).items.find(mine));)
    source = dropChange(source, readingOf(source), item);
  source = addChange(source, readingOf(source), task.id, {
    kind: 'change',
    phase: 'completion',
    target: object.id,
    property: 'quantity',
    value: by
  });
  write('changes', source);
  /* Code of someone's own may still undo it. The story goes on with a file that says only this. */
  if (shifts(object, by)) return;
  source = FILES().changes;
  for (const [thing, amount] of [
    [boxes(), -1],
    [kits(), 1]
  ])
    if (thing === object || shifts(thing, amount))
      source = addChange(source, readingOf(source), task.id, {
        kind: 'change',
        phase: 'completion',
        target: thing.id,
        property: 'quantity',
        value: amount
      });
  write('changes', source);
}
const showTask = () => {
  goTo('model', 'process');
  studio.sidePanel = 'inspector';
  studio.folded = studio.folded.filter((id) => id !== 'task-changes');
  select('task', packing().id);
};
const showFile = (file) => {
  if (!studio.panes.includes(file)) studio.panes = [file, ...studio.panes.slice(1)];
  studio.file = file;
  goTo('editor');
};
const watch = () => {
  studio.selection = null;
  goTo('simulate', 'timeline');
  setTime(studio.model.start, { force: true });
  play(true);
};

/* ---------- Two kinds of step that come more than once ---------- */
/* The run is watched from before its end to its end, on the timeline. Being there already is not enough. */
function watched() {
  if (to('simulate', 'timeline')) return false;
  if (studio.time < studio.model.end - 0.01) studio.lesson.moving = true;
  return Boolean(studio.lesson.moving) && studio.time >= studio.model.end - 0.01;
}
const toWatch = (tracks) =>
  to('simulate', 'timeline') || (studio.playing ? { look: tracks } : '#dock .playbtn');
const seesFile = (file) => $$(`[data-code][data-file="${file}"]`).some((box) => box.checkVisibility());
const toFile = (file) =>
  to('editor') ||
  `.pane [data-act="pane-0"][data-arg="${file}"], .pane [data-act="pane-1"][data-arg="${file}"]`;
const track = (object) => `[data-key="track-${object?.id}-quantity"]`;

/* ---------- The steps ---------- */
const STEPS = {
  look: {
    check: () =>
      !to('model', 'objects') && {
        met: `There is a packer, a sealer, and ${starting(boxes()) === 1 ? '1 empty box' : `${starting(boxes())} empty boxes`}.`
      },
    where: () => to('model', 'objects'),
    make: () => goTo('model', 'objects'),
    seen: () => '.table.things'
  },
  boxes: {
    check: () =>
      starting(boxes()) === 3
        ? { met: 'The day starts with 3 empty boxes.' }
        : say(`Boxes starts at ${show(starting(boxes()))}. Make it 3.`),
    where: boxesQuantity,
    make: () => settle(boxes(), 3),
    seen: () => `#side [data-set="prop"][data-arg="quantity"]`
  },
  shelf: {
    check() {
      const place = shelf() || added(studio.model.locations);
      if (!place) return null;
      if (covers(place)) return say('It covers part of the bench. Drag it to an empty space.');
      return same(place.name, 'Shelf')
        ? { met: 'The shelf is a place in the workshop now.' }
        : say(`This place is called ${place.name}. Name it Shelf.`);
    },
    where() {
      const place = shelf() || added(studio.model.locations);
      const room = place && `.floor .room[data-arg="${place.id}"]`;
      if (place && covers(place)) return to('model', 'physical') || room;
      if (place) return inPanel('location', place.id, 'physical', room, setting('name'));
      return (
        to('model', 'physical') ||
        (studio.tool === 'draw'
          ? emptyFloor()
          : '.bar [data-act="add-location"], .begin [data-act="add-location"]')
      );
    },
    make() {
      const place = shelf() || added(studio.model.locations);
      const shape = { x: 240, y: 40, width: 80, height: 100 };
      studio.tool = 'select';
      const id = edit((sim) => {
        if (!place) return addLocation(sim, { name: 'Shelf', shape });
        const it = item(sim, 'location', place.id);
        it.name = 'Shelf';
        if (covers(place)) it.shape = { ...it.shape, ...shape };
        return place.id;
      }, NEW);
      goTo('model', 'physical');
      studio.sidePanel = 'inspector';
      select('location', id);
    },
    seen: () => `.floor .room[data-arg="${shelf()?.id}"]`
  },
  kits: {
    check() {
      const thing = kits() || added(studio.model.objects);
      if (!thing) return null;
      if (!same(thing.name, 'Kits')) return say(`It is called ${thing.name}. Name it Kits.`);
      if (thing.type !== 'product') {
        const type = typesOf(studio.model.sim, studio.project.settings).find(([id]) => id === thing.type);
        return say(`Kits has the type ${type?.[1] || thing.type}. Make it a Product.`);
      }
      if (thing.location !== shelf()?.id)
        return say(
          thing.location
            ? `Kits is at the ${studio.model.place(thing.location)}. Put it on the Shelf.`
            : 'Kits has no location yet. Put it on the Shelf.'
        );
      return { met: `${show(starting(thing) ?? 0)} kits on the shelf. The packer will make the first one.` };
    },
    where() {
      if (dialogOpen())
        return has(dialogOpen(), 'type') && has(dialogOpen(), 'location')
          ? inForm([typed('name', 'Kits'), ticked('type', 'product'), chose('location', shelf()?.id)])
          : null;
      const thing = kits() || added(studio.model.objects);
      if (thing)
        return inObject(
          thing.id,
          !same(thing.name, 'Kits')
            ? setting('name')
            : thing.type !== 'product'
              ? setting('type')
              : setting('location')
        );
      /* Physical has the same button, so nobody has to go back for it. */
      return !to('model', 'physical')
        ? '.bar [data-act="add-object"]'
        : to('model', 'objects') || '.bar [data-act="add-object"]';
    },
    make() {
      const id = objectNamed('Kits', 'product', shelf().id, kits() || added(studio.model.objects));
      goTo('model', 'objects');
      studio.sidePanel = 'inspector';
      select('object', id, { inspect: 'start' });
    },
    seen: () => `.table [data-act="select-object"][data-arg="${kits()?.id}"]`
  },
  task: {
    check() {
      const task = packing() || added(studio.model.tasks);
      if (!task) return null;
      const length = task.end - task.start;
      if (!same(task.name, 'Pack kit')) return say(`It is called ${task.name}. Call it Pack kit.`);
      if (task.performerId !== packer().id)
        return say(
          task.performerId
            ? `${task.performerName} does it now. Give it to the Packer.`
            : 'Nobody does it yet. Give it to the Packer.'
        );
      if (!task.scheduled || task.start !== 540)
        return say(
          task.scheduled
            ? `It starts at ${label(studio.model, task.start)}. Make it 09:00.`
            : 'It has no start time yet. Make it 09:00.'
        );
      if (Math.abs(length - 10) > 1e-6)
        return say(`It takes ${show(length)} ${length === 1 ? 'minute' : 'minutes'}. Make it 10.`);
      return { met: 'The packer has work from 09:00 to 09:10.' };
    },
    where() {
      if (dialogOpen())
        return has(dialogOpen(), 'duration')
          ? inForm([
              typed('name', 'Pack kit'),
              chose('performer', packer().id),
              ['[name="duration"]', (form) => inMinutes(form) === 10],
              chose('starts', 'at'),
              ['[name="at"]', (form) => parseClock(text(form, 'at')) === 540]
            ])
          : null;
      const task = packing() || added(studio.model.tasks);
      if (task)
        return inTask(
          task.id,
          !same(task.name, 'Pack kit')
            ? setting('name')
            : task.performerId !== packer().id
              ? setting('give-performer')
              : task.start !== 540
                ? [setting('start'), '#side [data-act="starts"][data-arg="at"]']
                : setting('duration')
        );
      return to('model', 'process') || '.bar [data-act="add-task"]';
    },
    make() {
      const found = packing() || added(studio.model.tasks);
      const { frame } = studio.model;
      const wanted = { name: 'Pack kit', performer: packer().id, start: 540, duration: 10 };
      edit((sim) => {
        if (!found) return addTask(sim, frame, wanted);
        const task = item(sim, 'task', found.id);
        delete task.depends_on;
        return Object.assign(task, {
          name: wanted.name,
          actor_id: wanted.performer,
          start: writeStart(frame, wanted.start),
          duration: writeDuration(wanted.duration)
        });
      }, NEW);
      showTask();
    },
    seen: () => `.table [data-act="select-task"][data-arg="${packing()?.id}"]`
  },
  use: shiftStep(boxes, -1, (from) => `Each kit uses a box: ${from} become ${from - 1}.`),
  make: shiftStep(kits, 1, () => 'Now the task turns one box into one kit.'),
  run: {
    check() {
      if (!watched()) return null;
      const { model } = studio;
      const at = (object, time) => show(value(model, object.id, 'quantity', time));
      const moved = (object) =>
        `${object.name} went from ${at(object, model.start)} to ${at(object, model.end)}`;
      return { met: `At ${label(model, packing().end)}, ${moved(boxes())} and ${moved(kits())}.` };
    },
    where: () => toWatch([track(boxes()), track(kits())]),
    make: watch,
    seen: () => ({ look: [track(boxes()), track(kits())] }),
    stay: true
  },
  rule: {
    check() {
      const rule = theRule();
      if (rule)
        return {
          met: rule.problem
            ? 'The rule is tested now, and it breaks.'
            : 'Studio checks your rule every time the project changes.'
        };
      return wrongRule();
    },
    where() {
      if (dialogOpen())
        return has(dialogOpen(), 'kind')
          ? inForm([
              ticked('kind', 'limit'),
              chose('object', boxes().id),
              chose('property', 'quantity'),
              chose('limit', 'min'),
              typed('value', '0')
            ])
          : null;
      const wrong = !theRule() && wrongRule();
      return (
        to('simulate', 'rules') ||
        (wrong ? `.table [data-act="open-rule"][data-arg="${wrong.id}"]` : '.bar [data-act="add-rule"]')
      );
    },
    make() {
      const rule = {
        kind: 'limit',
        object: boxes().id,
        property: 'quantity',
        limit: 'min',
        value: 0,
        severity: 'error',
        message: 'Boxes quantity never drops below 0'
      };
      const taken = new Set(studio.model.constraints.map((constraint) => constraint.id));
      let id = `${rule.object}.min_quantity`;
      while (taken.has(id)) id += '_2';
      write('constraints', addRule(studio.project.files.constraints, id, rule.message, checkFor(rule)).text);
      goTo('simulate', 'rules');
    },
    seen: () => `.table [data-act="open-rule"][data-arg="${theRule()?.id}"]`
  },
  break: {
    check() {
      if (starting(boxes()) !== 0) return say(`Boxes starts at ${show(starting(boxes()))}. Make it 0.`);
      return broken() && { met: 'That breaks the rule. Studio found it straight away.' };
    },
    where: boxesQuantity,
    make: () => settle(boxes(), 0),
    seen: () => '#head .health'
  },
  why: {
    check() {
      const problem = broken();
      if (
        !problem ||
        to('simulate', 'problems') ||
        $('.pitem[aria-current="true"]')?.dataset.arg !== problem.key
      )
        return null;
      return {
        met: `Pack kit used a box at ${label(studio.model, problem.time)}, and there were none left.`
      };
    },
    where: () =>
      to('simulate', 'problems') ? '#head .health' : `.pitem[data-arg="${CSS.escape(broken()?.key || '')}"]`,
    make() {
      studio.problemKey = broken().key;
      studio.problemKind = studio.problemSource = 'all';
      goTo('simulate', 'problems');
    },
    seen: () => '.pdet h2',
    stay: true
  },
  fix: {
    check() {
      const rule = theRule();
      if (rule.problem) return say(`Boxes starts at ${show(starting(boxes()))}, and the rule still breaks.`);
      return { met: 'The rule holds again, and the problem is gone.' };
    },
    where: boxesQuantity,
    make: () => settle(boxes(), 3),
    seen: () => '#head .health'
  },
  generator: {
    check: () => seesFile('generator') && { met: 'This is the Generator. It has one line in it so far.' },
    where: () => toFile('generator'),
    make: () => showFile('generator'),
    seen: () => heatLine()
  },
  heat: {
    check() {
      const { unread, problems } = studio.model;
      if (
        unread.some((file) => file.file === 'generator') ||
        problems.some((p) => /^generator\./.test(p.metric_id))
      )
        return say(`Studio can’t run this. The line should be \`${LINE(HEAT)}\``);
      const rate = heating();
      if (rate === HEAT) return { met: `The sealer now gets ${HEAT} degrees warmer every minute.` };
      return say(
        rate === null || rate === 0
          ? `The sealer stays cold. The line should be \`${LINE(HEAT)}\``
          : `It ${rate < 0 ? 'loses' : 'adds'} ${show(Math.abs(rate))} degrees every minute. Make it ${HEAT}.`
      );
    },
    where: () => (seesFile('generator') ? heatLine() : toFile('generator')),
    make() {
      const source = studio.project.files.generator;
      const next = source.replace(
        /(change\(\s*(['"])sealer\2\s*,\s*(['"])temperature_c\3\s*,)[^)]*\)/,
        `$1 ${HEAT})`
      );
      write('generator', next);
      if (heating() !== HEAT) write('generator', FILES().generator.replace(LINE(0), LINE(HEAT)));
      showFile('generator');
    },
    seen: () => heatLine()
  },
  warm: {
    check() {
      if (!watched()) return null;
      const from = heatOf()[0]?.value;
      const until = heatOf().at(-1)?.value;
      return { met: `The sealer went from ${show(from)} °C to ${show(until)} °C while the packer worked.` };
    },
    where: () => toWatch([`[data-key="track-${sealer()?.id}-temperature_c"]`]),
    make: watch,
    seen: () => ({ look: [`[data-key="track-${sealer()?.id}-temperature_c"]`] }),
    stay: true
  },
  files: {
    check: () => seesFile('constraints') && { met: 'This is the rule you made with the form.' },
    where: () => toFile('constraints'),
    make: () => showFile('constraints'),
    seen: () => inCode('constraints', /(WorkSpec\.constraint\([^,]*,)/)
  }
};
function shiftStep(thing, by, told) {
  return {
    check: () =>
      shifts(thing(), by) ? { met: told(starting(thing())) } : packing() ? wrongShift(thing(), by) : null,
    where() {
      if (dialogOpen())
        return has(dialogOpen(), 'target')
          ? inForm([
              [
                '[data-act="when"][data-arg="completion"]',
                (form) => $('[data-act="when"][data-arg="completion"]', form)?.ariaPressed === 'true'
              ],
              chose('target', thing().id),
              chose('property', 'quantity'),
              chose('how', way(by)),
              typed('value', '1')
            ])
          : null;
      const wrong = wrongShift(thing(), by);
      return inTask(
        packing().id,
        wrong
          ? `#side :is([data-act="edit-change"], [data-act="open-change"])[data-arg="${wrong.index}"]`
          : ['#side [data-act="add-change"]', '#side [data-act="fold"][data-arg="task-changes"]']
      );
    },
    make() {
      setShift(thing(), by);
      showTask();
    },
    seen() {
      const index = changesOf(packing()).findIndex((change) => isShift(change, thing(), by));
      return `#side [data-act="edit-change"][data-arg="${index}"]`;
    }
  };
}
const heatLine = () => inCode('generator', /temperature_c['"]\s*,\s*([^\s)]+)/);
/* The unit beside a duration may be a choice of its own. */
function inMinutes(form) {
  const field = has(form, 'duration');
  const unit = $('select', field.closest('.field'))?.value || '';
  const length = readDuration(field.value);
  return /^h/.test(unit)
    ? length * 60
    : /^d/.test(unit)
      ? length * 1440
      : /^s/.test(unit)
        ? length / 60
        : length;
}
/* Whether a place lies over the bench. */
function covers(place) {
  const bench = studio.model.locations.find((one) => one.id === 'bench')?.shape;
  const its = place.shape;
  return Boolean(
    bench &&
    its &&
    place.id !== 'bench' &&
    its.x < bench.x + bench.width &&
    its.x + its.width > bench.x &&
    its.y < bench.y + bench.height &&
    its.y + its.height > bench.y
  );
}
/* Where a shelf would fit on the plan: beside the bench, as tall as it. */
function emptyFloor() {
  const bench = $('.floor .room[data-arg="bench"]')?.getBoundingClientRect();
  const floor = $('.floor')?.getBoundingClientRect();
  if (!bench || !floor) return null;
  const gap = 24;
  const width = Math.min(bench.width * 0.6, floor.right - bench.right - 2 * gap);
  if (width < 40) return null;
  return { rect: { left: bench.right + gap, top: bench.top, width, height: bench.height }, drag: true };
}

/* ---------- What the story still needs ----------
   Undo, or an edit of someone's own, can take away what an earlier step made. */
const ORDER = Object.keys(STEPS);
const NEEDS = [
  ['look', () => boxes(), 'Boxes'],
  ['look', () => sealer(), 'The Sealer'],
  ['look', () => packer(), 'The Packer'],
  ['shelf', () => shelf(), 'The Shelf'],
  ['kits', () => kits(), 'Kits'],
  ['task', () => packing()?.scheduled, 'Pack kit'],
  ['use', () => shifts(boxes(), -1), 'The change to Boxes'],
  ['make', () => shifts(kits(), 1), 'The change to Kits'],
  ['rule', () => theRule(), 'The rule'],
  ['heat', () => heating() === HEAT, 'The 8 degrees every minute']
];
/* Only what later steps use: once the kits stand on the shelf, the shelf itself may go. */
const UNTIL = { shelf: 'kits' };
const missing = (id) =>
  NEEDS.find(
    ([made, there]) =>
      (made === 'look' || ORDER.indexOf(made) < ORDER.indexOf(id)) &&
      !(UNTIL[made] && ORDER.indexOf(id) > ORDER.indexOf(UNTIL[made])) &&
      !there()
  );
/* What was just undone comes back with Redo. Anything else that went wrong goes away with Undo. */
const remedy = () => (redoes() ? 'redo' : 'undo');
const UNREAD = { changes: 'Changes', constraints: 'Constraints' };
function trouble(id) {
  const press = `Select ${remedy() === 'redo' ? 'Redo' : 'Undo'} at the top`;
  if (studio.fault || !studio.model)
    return say(`Studio can’t read line ${studio.fault?.line} of the Starting State. ${press}.`);
  const unread = studio.model.unread.find((file) => file.file in UNREAD);
  if (unread) return say(`Studio can’t read ${UNREAD[unread.file]}. ${press}.`);
  const gone = missing(id);
  return gone ? say(`${gone[2]} is gone. ${press} to get it back.`) : null;
}

/* ---------- For the bar ---------- */
export function check(id) {
  return STEPS[id] ? trouble(id) || STEPS[id].check() || null : null;
}
/* A step that is complete says so even if the text was never touched. A miss is only worth saying about
   something the person did. */
export const touched = (id) =>
  Boolean(trouble(id)) ||
  Object.keys(studio.lesson.was.files).some(
    (part) => studio.project.files[part] !== studio.lesson.was.files[part]
  );
export function where(id) {
  if (!STEPS[id]) return null;
  if (trouble(id)) return dialogOpen() ? null : `#head [data-act="${remedy()}"]`;
  return STEPS[id].where();
}
export const seen = (id) => (trouble(id) ? null : STEPS[id]?.seen?.());
export const stays = (id) => Boolean(STEPS[id]?.stay);
/* Does a step, after putting back whatever it needs. */
export function make(id) {
  const { files } = studio.project;
  const { good } = studio.lesson;
  const spoilt = studio.fault || !studio.model ? { start: good.start } : {};
  if (studio.fault || !studio.model) write('start', spoilt.start);
  for (const { file } of studio.model.unread) if (files[file] !== good[file]) write(file, good[file]);
  for (let left = NEEDS.length, gone; left-- && (gone = missing(id));) {
    const [made] = gone;
    if (made === 'look') write('start', FILES().start);
    else STEPS[made].make();
  }
  STEPS[id].make();
}
