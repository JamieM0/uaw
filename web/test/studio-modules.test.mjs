/* Studio's modules without a browser: source text, the calendar, time, and how much a view draws. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const studio = (name) => import(`../assets/js/studio/${name}`);
globalThis.window = globalThis;
globalThis.requestAnimationFrame = () => 0;
globalThis.WorkSpecRuntime = require('../packages/workspec/workspec-runtime.js');
globalThis.WorkSpecValidator = require('../packages/workspec/workspec-validator.js');
globalThis.WorkSpecProjectValidator = require('../packages/workspec/workspec-project-validator.js');

const document = (over = {}) => ({
  simulation: {
    schema_version: '2.2',
    meta: { title: 'Test', description: 'A project for tests.', domain: 'Test' },
    world: {
      objects: [
        { id: 'worker', type: 'actor', name: 'Worker', properties: { state: 'idle' } },
        { id: 'oven', type: 'equipment', name: 'Oven', properties: { state: 'cold', temperature: 180 } }
      ],
      layout: { locations: [{ id: 'prep', name: 'Preparation' }] }
    },
    process: {
      tasks: [{ id: 'mix', actor_id: 'worker', start: '08:30', duration: '15m', location: 'prep' }]
    },
    ...over
  }
});
const files = (doc, more = {}) => ({
  start: JSON.stringify(doc, null, 2),
  changes: '',
  generator: '',
  constraints: '',
  ...more
});

test('source text: finding things, and saying what differs', async () => {
  const T = await studio('source-tools.js');
  const doc = document();
  const text = JSON.stringify(doc, null, 2);
  const tree = T.parseTree(text);
  assert.deepEqual(T.findPath(doc, 'object', 'oven'), ['simulation', 'world', 'objects', 1]);
  assert.deepEqual(T.findPath(doc, 'location', 'prep'), ['simulation', 'world', 'layout', 'locations', 0]);
  assert.deepEqual(T.findPath(doc, 'task', 'mix'), ['simulation', 'process', 'tasks', 0]);
  const oven = T.nodeAt(tree, ['simulation', 'world', 'objects', 1]);
  assert.match(text.slice(oven.start, oven.end), /"temperature": 180/);
  const at = T.thingAt(tree, text.indexOf('"temperature"'));
  assert.deepEqual([at.kind, at.id], ['object', 'oven']);
  const next = structuredClone(doc);
  next.simulation.world.objects[1].properties.temperature = 210;
  next.simulation.world.objects.push({ id: 'tray', type: 'equipment' });
  assert.deepEqual(T.diffPaths(doc, next), [
    ['simulation', 'world', 'objects', 1, 'properties', 'temperature'],
    ['simulation', 'world', 'objects', 2]
  ]);
  assert.throws(
    () => T.parse('{\n  "a": 1,\n  "b" 2\n}'),
    (e) => e.line === 3
  );
});

test('every template survives an edit and an undo of it, byte for byte', async () => {
  const T = await studio('source-tools.js');
  const library = JSON.parse(
    readFileSync(new URL('../assets/static/simulation-library.json', import.meta.url), 'utf8')
  ).simulations;
  for (const s of library) {
    const text = JSON.stringify({ simulation: s.simulation }, null, 2);
    const doc = T.parse(text);
    assert.equal(T.rewrite(text, doc), text);
    const task = doc.simulation.process.tasks[1];
    const was = task.duration;
    task.duration = '7m';
    const edited = T.rewrite(text, doc);
    assert.equal(
      edited.split('\n').filter((l, i) => l !== text.split('\n')[i]).length,
      1,
      `${s.id}: one edit changed more than one line`
    );
    task.duration = was;
    assert.equal(T.rewrite(edited, doc), text);
  }
});

test('time: a clock-only project has no date, a dated one shows its own zone', async () => {
  const { resolve } = await studio('run.js');
  const { label, status, beatAt } = await studio('model.js');
  const { readDuration } = await studio('calendar.js');
  const { model } = resolve(files(document()));
  assert.equal(model.frame.dated, false);
  assert.equal(label(model, 510), '08:30');
  const task = model.taskById.get('mix');
  assert.deepEqual(
    [509, 510, 524, 525].map((t) => status(task, t)),
    ['upcoming', 'active', 'active', 'done']
  );
  assert.ok(beatAt(model, 509) < beatAt(model, 510), 'The page is not redrawn when a task starts');
  const dated = document({
    config: { time_unit: 'minutes', start_time: '2027-03-14T08:00:00Z', timezone: 'UTC' },
    schema_version: '2.1'
  });
  dated.simulation.process.tasks = [
    { id: 'setup', actor_id: 'worker', start: '2027-03-14T08:30:00Z', duration: 60 },
    { id: 'report', actor_id: 'worker', start: '2027-04-15T10:32:00Z', duration: '2h' }
  ];
  const april = resolve(files(dated)).model;
  assert.equal(april.frame.dated, true);
  assert.equal(april.multi, true);
  const report = april.taskById.get('report');
  assert.equal(report.end - report.start, 120);
  assert.match(label(april, report.start), /15 Apr|Apr 15/);
  assert.match(label(april, report.start), /10:32$/);
  assert.deepEqual(['30m', '2h', '1h 30m', '90', '9:99'].map(readDuration), [30, 120, 90, 90, null]);
});

test('an update from WorkSpec 1 changes no outcome', async () => {
  globalThis.WorkSpecMigration = require('../packages/workspec/workspec-migrate-v1-to-v2.js');
  const { upgrade } = await studio('upgrade.js');
  const old = document({ schema_version: '2.1', config: { time_unit: 'minutes', start_time: '08:00' } });
  old.simulation.process.tasks[0].interactions = [
    { target_id: 'oven', property_changes: { state: { from: 'cold', to: 'hot' } } }
  ];
  const got = upgrade({ ...files(old), seed: 1 });
  const next = JSON.parse(got.start);
  assert.equal(next.simulation.schema_version, '2.2');
  assert.equal(next.simulation.process.tasks[0].interactions, undefined);
  assert.match(got.changes, /oven/);
  const end = (f) =>
    WorkSpecRuntime.serialiseState(
      WorkSpecRuntime.runProject(JSON.parse(f.start), f.changes, '', { seed: 1 })
    ).objects.oven.properties.state;
  assert.equal(end({ ...files(old) }), 'hot');
  assert.equal(end({ start: got.start, changes: got.changes }), 'hot');
});

test('ten thousand images draw one page of names, and none of their bytes', async () => {
  const { studio: state } = await studio('state.js');
  const { resolve } = await studio('run.js');
  const assets = await studio('views/assets.js');
  state.model = resolve(files(document())).model;
  state.project = { files: files(document()), settings: {} };
  state.view.assets = 'images';
  state.assets = Array.from({ length: 10000 }, (_, i) => ({
    id: `asset_${i}`,
    name: `Asset ${i}`,
    mimeType: 'image/png',
    data: `bytes-${i}`
  }));
  const markup = String(assets.assets());
  const cards = markup.match(/data-act="pick-asset"/g).length;
  assert.ok(cards > 20 && cards <= 60, `${cards} cards`);
  assert.match(markup, /of 10,?000/);
  assert.doesNotMatch(markup, /bytes-/);
});

test('a performer keeps their colour and initials when an edit changes who works first', async () => {
  const { resolve } = await studio('run.js');
  const doc = document();
  const { objects } = doc.simulation.world;
  const { tasks } = doc.simulation.process;
  objects.push({ id: 'walker', type: 'actor', name: 'Walker', properties: { state: 'idle' } });
  tasks.push({ id: 'carry', actor_id: 'walker', start: '09:00', duration: '10m', location: 'prep' });
  const read = () => {
    const { performers } = resolve(files(doc)).model;
    return {
      lanes: performers.map((p) => p.id),
      marks: Object.fromEntries(performers.map((p) => [p.id, [p.slot, p.tag]]))
    };
  };
  const before = read();
  tasks[1].start = '08:00';
  const after = read();
  assert.deepEqual(
    [before.lanes, after.lanes],
    [
      ['worker', 'walker'],
      ['walker', 'worker']
    ]
  );
  assert.deepEqual(after.marks, before.marks);
});

test('initials come from the name, and only then from a digit', async () => {
  const { tagFor } = await studio('format.js');
  const taken = new Set();
  const names = ['Sous Chef', 'Sauté Cook', 'Grill Cook', 'Garde Manger Cook', 'Prep Cook 1', 'Prep Cook 2'];
  const tags = names.map((name) => {
    const tag = tagFor(name, taken);
    taken.add(tag);
    return tag;
  });
  assert.deepEqual(tags, ['SC', 'SA', 'GC', 'GM', 'P1', 'P2']);
  assert.equal(tagFor('A', new Set(['A'])), 'A2');
  assert.equal(tagFor('', new Set()), '?');
});

test('template layout never reaches the page, and spaces between words do', async () => {
  const { html } = await studio('html.js');
  const name = 'A & B';
  const on = true;
  assert.equal(
    String(html`
      <p class="x">
        Hello <b>${name}</b>
        and more
      </p>
      <div class="tools">${on ? '' : 'never'}</div>
    `),
    '<p class="x">Hello <b>A &amp; B</b> and more</p><div class="tools"></div>'
  );
  assert.equal(String(html`<i>${1} ${2}</i>`), '<i>1 2</i>');
});

test('a field keeps its error while a sample turns into a copy, and drops it for another selection', async () => {
  const { studio: state } = await studio('state.js');
  const { errorIn, reject, setting } = await studio('field-errors.js');
  state.project = { id: 'sample' };
  state.selection = { kind: 'task', id: 'bake' };
  const box = { dataset: { set: 'duration' }, value: 'banana' };
  setting(box, () => reject('Enter a length of time.'));
  state.project.id = 'a-copy';
  assert.deepEqual(errorIn('duration'), { text: 'Enter a length of time.', value: 'banana' });
  state.selection = { kind: 'task', id: 'cool' };
  assert.equal(errorIn('duration'), undefined);
  assert.equal(reject('No field is being set.'), false);
});

/* ---------- Two writers of one project ---------- */
const shelf = () => {
  const kept = {};
  const methods = {
    getItem: (key) => kept[key] ?? null,
    setItem: (key, value) => {
      kept[key] = String(value);
    },
    removeItem: (key) => {
      delete kept[key];
    }
  };
  for (const [name, value] of Object.entries(methods)) Object.defineProperty(kept, name, { value });
  return kept;
};
const readAt = async (dir, name) => (await (await dir.getFileHandle(name)).getFile()).text();
const writeAt = async (dir, name, text) => {
  const writer = await (await dir.getFileHandle(name, { create: true })).createWritable();
  await writer.write(text);
  await writer.close();
};
const PART_FILES = {
  start: 'start.workspec.json',
  changes: 'changes.workspec.js',
  generator: 'generator.workspec.js',
  constraints: 'constraints.workspec.js'
};
async function stored(hooks = {}) {
  const { ProjectStore } = await studio('project-store.js');
  const store = new ProjectStore({ env: { crypto: globalThis.crypto, localStorage: shelf() }, ...hooks });
  const project = await store.create({ name: 'Shared', files: files(document()) });
  /* The same folder in memory, treated as one that other programs can reach. */
  project.place = 'folder';
  return { store, project };
}

test('store: no save replaces a file that something else changed', async () => {
  for (const [part, name] of Object.entries(PART_FILES)) {
    const clashes = [];
    const { store, project } = await stored({ clashed: (_, error) => clashes.push(error.name) });
    await writeAt(project.dir, name, '/* theirs */');
    project.files.changes = '/* mine */';
    store.touch();
    await store.chain.catch(() => {});
    assert.equal(await readAt(project.dir, name), '/* theirs */', part);
    assert.equal(store.status.state, 'newer');
    assert.deepEqual(clashes, ['NewerVersionError']);
    /* And it stays so for every later edit, until someone chooses. */
    store.touch();
    await assert.rejects(store.save(), { name: 'NewerVersionError' });
    assert.equal(await readAt(project.dir, name), '/* theirs */', part);
  }
});

test('store: the newer version loads at once, or beside unsaved work after a checkpoint of it', async () => {
  const loads = [];
  const { store, project } = await stored({ loaded: (_, next) => loads.push(Object.keys(next)) });
  await writeAt(project.dir, PART_FILES.generator, '/* one */');
  assert.equal(await store.check(), true);
  assert.deepEqual(loads, [['generator']]);
  assert.equal(project.files.generator, '/* one */');
  assert.equal(store.status.state, 'saved');
  assert.equal(await store.check(), false);

  await writeAt(project.dir, PART_FILES.generator, '/* two */');
  project.files.changes = '/* mine */';
  store.touch();
  await store.chain.catch(() => {});
  await store.loadNewer();
  assert.equal(project.files.generator, '/* two */');
  assert.equal(project.files.changes, '');
  const [kept] = project.checkpoints.slice(-1);
  assert.equal((await store.readCheckpoint(kept.id)).changes, '/* mine */');
  assert.equal(store.status.state, 'saved');
});

test('store: mine can be kept as a copy, and theirs stays as it is', async () => {
  const { store, project } = await stored();
  await writeAt(project.dir, PART_FILES.changes, '/* theirs */');
  project.files.changes = '/* mine */';
  store.touch();
  await store.chain.catch(() => {});
  const copy = await store.keepMine();
  assert.notEqual(copy.id, project.id);
  assert.equal(copy.name, 'Shared copy');
  assert.equal(await readAt(copy.dir, PART_FILES.changes), '/* mine */');
  assert.equal(await readAt(project.dir, PART_FILES.changes), '/* theirs */');
  assert.equal(store.current, copy);
  assert.equal(store.status.state, 'saved');
});

test('store: an edit saves at once, typing waits, and both are kept if the page closes first', async () => {
  const { store, project } = await stored();
  project.files.changes = '/* a click */';
  store.touch();
  assert.equal(store.timer, null);
  assert.equal(store.journal(), true);
  assert.equal(
    Object.keys(store.env.localStorage).filter((key) => key.includes(project.id)).length > 0,
    true
  );
  await store.flush();
  assert.equal(await readAt(project.dir, PART_FILES.changes), '/* a click */');

  project.files.changes = '/* typed */';
  store.touch({ typed: true });
  assert.notEqual(store.timer, null);
  store.journal();
  clearTimeout(store.timer);
  assert.equal(await readAt(project.dir, PART_FILES.changes), '/* a click */');
  /* The next visit: the same browser, and nothing in memory but the folder. */
  const { ProjectStore } = await studio('project-store.js');
  const later = new ProjectStore({ env: store.env, trust: async () => true });
  const again = await later.openFolder(project.dir);
  assert.equal(again.files.changes, '/* typed */');
  await later.flush();
  assert.equal(await readAt(project.dir, PART_FILES.changes), '/* typed */');
});

test('store: a sample that closed while it became a project is a project next time, once', async () => {
  const { ProjectStore } = await studio('project-store.js');
  const env = { crypto: globalThis.crypto, localStorage: shelf() };
  const store = new ProjectStore({ env });
  await store.openSample({ id: 'bread', name: 'Bread', files: files(document()) });
  store.current.files.changes = '/* mine */';
  store.touch();
  store.journal();
  /* What the browser holds at the moment the page is gone. */
  const left = Object.assign(shelf(), env.localStorage);
  const later = new ProjectStore({ env: { ...env, localStorage: left } });
  await later.recoverNew();
  const list = await later.list();
  assert.deepEqual(
    list.map((row) => row.name),
    ['Bread']
  );
  assert.equal((await later.peek(list[0].id)).files.changes, '/* mine */');
  await later.recoverNew();
  assert.equal((await later.list()).length, 1);
});

/* ---------- Changes as sentences ---------- */
const CHANGES = `// Everything here is written by hand.
WorkSpec.task("mix", (task) => {
    task.onStart(() => set("worker", "state", "busy", { temporary: true }));
    task.onComplete((context) => {
        // Flour is weighed once.
        context.change("oven", "temperature", -3);
        for (const id of ["worker"]) {
            set(id, "state", "tired");
        }
        move("worker", "prep");
    });
});
WorkSpec.task("bake").onStart(() => { set("oven", "state", "hot"); });
["cool"].forEach((id) => WorkSpec.task(id).onStart(() => set("oven", "state", "cold")));
`;
test('changes: plain calls read as sentences, and anything else stays code', async () => {
  const { readChanges, sayInCode } = await studio('changes-source.js');
  const { readingOf } = await studio('run.js');
  const say = (id) =>
    readChanges(CHANGES, readingOf(CHANGES), id).items.map((item) =>
      item.custom ? 'code' : `${item.phase}: ${sayInCode(item)}`
    );
  assert.deepEqual(say('mix'), [
    "start: set('worker', 'state', 'busy', { temporary: true })",
    "completion: change('oven', 'temperature', -3)",
    'code',
    "completion: move('worker', 'prep')"
  ]);
  assert.deepEqual(say('bake'), ["start: set('oven', 'state', 'hot')"]);
  /* The package runs the loop, so it knows of an effect that no handler in the text shows. */
  assert.deepEqual(readChanges(CHANGES, readingOf(CHANGES), 'cool'), { items: [], elsewhere: 1 });
  /* Something that only looks like the helper is not one. */
  const other = `WorkSpec.task('a').onStart(() => { const set = () => {}; set('oven', 'state', 'hot'); });`;
  assert.deepEqual(
    readChanges(other, readingOf(other), 'a').items.map((item) => Boolean(item.custom)),
    [true, true]
  );
});

test('changes: adding, editing and deleting one leaves the rest of the source as it was', async () => {
  const { addChange, dropChange, onlyTask, putChange, readChanges } = await studio('changes-source.js');
  const { readingOf } = await studio('run.js');
  const wanted = {
    kind: 'change',
    target: "baker's",
    property: 'n',
    value: -1.5,
    held: false,
    phase: 'completion'
  };
  let text = addChange('', readingOf(''), 'mix', wanted);
  assert.equal(text, `WorkSpec.task('mix').onComplete(() => {\n  change('baker\\'s', 'n', -1.5);\n});\n`);
  text = addChange(text, readingOf(text), 'mix', { ...wanted, value: 2 });
  assert.match(text, /-1\.5\);\n {2}change\('baker\\'s', 'n', 2\);\n\}\);/);
  /* Without its last change a task has nothing to say. */
  for (let left = 2; left; left--)
    text = dropChange(text, readingOf(text), readChanges(text, readingOf(text), 'mix').items[0]);
  assert.equal(text.trim(), '');

  const reading = readingOf(CHANGES);
  const items = readChanges(CHANGES, reading, 'mix').items;
  const edited = putChange(CHANGES, reading, items[1], { ...items[1], value: -4 });
  assert.equal(edited, CHANGES.replace('-3', '-4'));
  const added = addChange(CHANGES, reading, 'mix', { ...wanted, phase: 'start' });
  assert.equal(
    added,
    CHANGES.replace(
      '(() => set("worker", "state", "busy", { temporary: true }))',
      `(() => {\n        set("worker", "state", "busy", { temporary: true });\n        change("baker's", "n", -1.5);\n    })`
    )
  );
  const later = putChange(CHANGES, reading, items[0], { ...items[0], held: false, phase: 'completion' });
  assert.doesNotMatch(later, /onStart\(\(\) => set\("worker"/);
  for (const next of [edited, added, later])
    assert.ok(onlyTask(reading.effects, readingOf(next).effects, 'mix'));
  assert.ok(!onlyTask(reading.effects, readingOf(CHANGES.replace('hot', 'warm')).effects, 'mix'));
});

test('times and lengths are read the ways people write them', async () => {
  const { parseClock } = await studio('format.js');
  const { readDuration } = await studio('calendar.js');
  const clock = {
    '9am': 540,
    '6:15 pm': 1095,
    '6.15PM': 1095,
    '12am': 0,
    '12 pm': 720,
    '9 a.m.': 540,
    930: 570,
    '9.30': 570,
    '07:05': 425
  };
  for (const [text, minutes] of Object.entries(clock)) assert.equal(parseClock(text), minutes, text);
  for (const text of ['9', '13pm', '0am', '9:60', '25:00', 'am', '9 apples', ''])
    assert.equal(parseClock(text), null, text);
  const length = {
    '2h 15': 135,
    '2h15': 135,
    '1 hour 5': 65,
    '1h 30m': 90,
    '1 hour and 30 minutes': 90,
    '1:30': 90,
    45: 45,
    '90 min': 90,
    '1.5h': 90
  };
  for (const [text, minutes] of Object.entries(length)) assert.equal(readDuration(text), minutes, text);
  for (const text of ['2h 75', '2h 15 20', '15 2h', 'soon', '9:99', '1h and'])
    assert.equal(readDuration(text), null, text);
});

test('a broken rule says what the value did, and keeps the words of the rule', async () => {
  const { resolve } = await studio('run.js');
  const { addRule, checkFor } = await studio('rules-source.js');
  const doc = document();
  const id = doc.simulation.process.tasks[0].id;
  const oven = doc.simulation.world.objects.find((object) => object.id === 'oven');
  oven.properties = { ...oven.properties, temperature_c: 20, state: 'off' };
  const changes = `WorkSpec.task('${id}').onComplete(() => { change('oven', 'temperature_c', -25); set('oven', 'state', 'on'); });`;
  const said = (rule, note = 'It holds') => {
    const whole = { severity: 'error', object: 'oven', message: note, ...rule };
    const constraints = addRule('', 'a.rule', note, checkFor(whole)).text;
    const { model } = resolve({ ...files(doc), changes, constraints });
    const [problem] = model.problems.filter((one) => one.metric_id === 'a.rule');
    assert.equal(problem.original, `${note}.`);
    return problem.message;
  };
  const heat = { property: 'temperature_c' };
  assert.equal(said({ ...heat, kind: 'limit', limit: 'min', value: 0 }), 'Oven temperature fell to -5 °C');
  assert.equal(said({ ...heat, kind: 'limit', limit: 'max', value: 10 }), 'Oven temperature was 20 °C');
  assert.equal(said({ ...heat, kind: 'end', value: 20 }), 'Oven temperature ended as -5 °C, not 20 °C');
  assert.equal(said({ property: 'state', kind: 'never', value: 'on' }), 'Oven state became on');
});

test('undo: an edit is named from what it changed', async () => {
  const { nameEdit } = await studio('edit-names.js');
  const doc = document();
  const from = (change) => {
    const next = structuredClone(doc);
    change(next.simulation);
    return nameEdit({ start: [JSON.stringify(doc), JSON.stringify(next)] });
  };
  const task = (sim) => sim.process.tasks[0];
  const name = doc.simulation.process.tasks[0].name || 'Mix';
  assert.equal(
    from((sim) => (task(sim).duration = '7m')),
    `change the duration of ${name}`
  );
  assert.equal(
    from((sim) => (task(sim).start = '09:59')),
    `move ${name}`
  );
  assert.equal(
    from((sim) => (task(sim).emoji = '🧑‍🍳')),
    `change the icon of ${name}`
  );
  assert.equal(
    from((sim) => (task(sim).name = 'Other')),
    'rename Other'
  );
  assert.equal(
    from((sim) => (task(sim).id = 'other_id')),
    'rename Other id'
  );
  assert.equal(
    from((sim) => sim.process.tasks.push({ id: 'cool_down' })),
    'add Cool down'
  );
  assert.equal(
    from((sim) => sim.process.tasks.shift()),
    `delete ${name}`
  );
  assert.equal(
    from((sim) => (sim.meta = { title: 'New' })),
    'edit Starting State'
  );
  assert.equal(nameEdit({ start: ['{', '{}'] }), 'edit Starting State');
  assert.equal(nameEdit({ constraints: ['', 'a'] }), 'edit Constraints');
});

test('mistakes: a bracket or quote without its partner is named with its line', async () => {
  const { mistakeIn } = await studio('js-mistakes.js');
  const at = (text, said) => {
    const found = mistakeIn(text, said);
    return found && [found.line, found.message];
  };
  assert.deepEqual(at("a(() => {\n  b('x');\n);\nc();"), [1, 'The bracket “{” is never closed.']);
  assert.deepEqual(at('a();\nb(1));\n'), [2, 'The bracket “)” closes nothing.']);
  assert.deepEqual(at("a();\nb('x);\nc();\n"), [2, "The text that starts with ' has no closing quote."]);
  assert.equal(at("/* ( */ a(/[(]/, '(', `(`); // ("), null);
  assert.deepEqual(at("/* hot */ a('hot');\nb(hot);", 'hot is not defined'), [
    2,
    'Nothing here is called hot.'
  ]);
  assert.equal(mistakeIn(''), null);
});

test('changes: a copied task brings its handlers, or says that it could not', async () => {
  const { copyChanges } = await studio('changes-source.js');
  const { readingOf } = await studio('run.js');
  const copy = (text, ...pairs) => copyChanges(text, readingOf(text), new Map(pairs));
  const effects = (text, id) =>
    ['start', 'completion'].map((phase) => readingOf(text).effects.get(`${id}:${phase}`) || []);
  const both = copy(CHANGES, ['mix', 'mix_copy'], ['bake', 'bake_copy']);
  assert.deepEqual(both.missed, []);
  for (const id of ['mix', 'bake']) assert.deepEqual(effects(both.text, `${id}_copy`), effects(CHANGES, id));
  assert.ok(both.text.startsWith(CHANGES.trimEnd()), 'nothing that was written changes');
  assert.equal(both.count, effects(CHANGES, 'mix').flat().length + 1);
  /* A loop over IDs, and a handler that leans on a name inside its group, cannot be written again. */
  assert.deepEqual(copy(CHANGES, ['cool', 'cool_copy']), { text: CHANGES, count: 0, missed: ['cool'] });
  const inner = `WorkSpec.task('a', (task) => { const hot = 'hot'; task.onStart(() => set('oven', 'state', hot)); });`;
  assert.deepEqual(copy(inner, ['a', 'b']), { text: inner, count: 0, missed: ['a'] });
  assert.deepEqual(copy(CHANGES, ['none', 'none_copy']), { text: CHANGES, count: 0, missed: [] });
  const chain = `WorkSpec.task('a')\n  .onStart(() => set('oven', 'state', 'hot'))\n  .onComplete(() => set('oven', 'state', 'cold'));\n`;
  assert.deepEqual(effects(copy(chain, ['a', 'b']).text, 'b'), effects(chain, 'a'));
  const stored = `const a = WorkSpec.task('a');\na.onStart(() => set('oven', 'state', 'hot'));\n`;
  assert.deepEqual(effects(copy(stored, ['a', 'b']).text, 'b'), effects(stored, 'a'));
});

test('changes: every call in the samples is a sentence that can be edited', async () => {
  const { addChange, copyChanges, dropChange, onlyTask, putChange, readChanges } =
    await studio('changes-source.js');
  const { readingOf } = await studio('run.js');
  const library = JSON.parse(
    readFileSync(new URL('../assets/static/simulation-library.json', import.meta.url))
  );
  for (const { id: sample, changes: text = '' } of library.simulations || library) {
    const reading = readingOf(text);
    const ids = new Set(reading.analysis.handlers.map((handler) => handler.taskId));
    const copies = new Map([...ids].map((id) => [id, `${id}_copy`]));
    assert.deepEqual(copyChanges(text, reading, copies).missed, [], sample);
    for (const id of ids) {
      const { items, elsewhere } = readChanges(text, reading, id);
      assert.equal(elsewhere, 0, `${sample} ${id}`);
      const [item] = items;
      assert.ok(
        items.every((x) => !x.custom),
        `${sample} ${id}`
      );
      if (item.kind !== 'move') assert.equal(putChange(text, reading, item, item), text);
      const without = dropChange(text, reading, item);
      const back = addChange(without, readingOf(without), id, item);
      assert.ok(onlyTask(reading.effects, readingOf(without).effects, id));
      assert.equal(readChanges(back, readingOf(back), id).items.length, items.length, `${sample} ${id}`);
    }
  }
});

/* ---------- Rules ---------- */
test('clashes: each one is one problem, with its tasks, its time and a way out', async () => {
  const { resolve } = await studio('run.js');
  const { waysOut } = await studio('clashes.js');
  const task = (id, start, duration, more = {}) => ({
    id,
    name: id[0].toUpperCase() + id.slice(1),
    actor_id: 'worker',
    start,
    duration,
    ...more
  });
  const clashes = (tasks) => {
    const doc = document();
    doc.simulation.process.tasks = tasks;
    const { model } = resolve({ ...files(doc), changes: '', constraints: '' });
    return model.problems
      .filter((problem) => problem.context?.conflicting_tasks)
      .map((problem) => {
        const ways = waysOut(model, problem);
        return [problem.message, problem.tasks.sort(), ways && [ways.later.id, ways.first.id, ways.shared]];
      });
  };
  const name = document().simulation.world.objects.find((object) => object.id === 'worker').name || 'Worker';
  const mix = task('mix', '08:00', '30m');
  assert.deepEqual(clashes([mix, task('phone', '08:10', '30m')]), [
    [`${name} is needed by “Mix” and “Phone” from 08:10 to 08:30`, ['mix', 'phone'], ['phone', 'mix', true]]
  ]);
  /* Two that start together clash once, not once each. */
  assert.deepEqual(clashes([mix, task('phone', '08:00', '20m')]), [
    [`${name} is needed by “Mix” and “Phone” from 08:00 to 08:20`, ['mix', 'phone'], ['phone', 'mix', true]]
  ]);
  /* The package makes one report of these. They are two things to put right. */
  assert.deepEqual(
    clashes([mix, task('phone', '08:10', '5m'), task('clean', '08:20', '5m')]).map((x) => x[1]),
    [
      ['mix', 'phone'],
      ['clean', 'mix']
    ]
  );
  /* Not a way out: the other task already waits for this one. */
  const { waysOut: ways } = await studio('clashes.js');
  const model = {
    taskById: new Map([
      ['a', { id: 'a', start: 0, end: 9, scheduled: true }],
      ['b', { id: 'b', start: 5, end: 9, scheduled: true }]
    ]),
    sim: { process: { tasks: [{ id: 'a', depends_on: 'b' }, { id: 'b' }] } }
  };
  assert.equal(ways(model, { context: { task_id: 'b', conflicting_tasks: ['a'] } }), null);
});

test('rules: what the form writes, it can read, change and take away again', async () => {
  const { addRule, checkFor, dropRule, putRule, ruleFrom, placeOf } = await studio('rules-source.js');
  const { constraints } = await studio('code-scan.js');
  const base = { object: "baker's", property: 'quantity', severity: 'error', message: 'Never "low"' };
  const RULES = [
    { ...base, kind: 'limit', limit: 'min', value: 0 },
    { ...base, kind: 'limit', limit: 'max', value: -2.5, severity: 'warning' },
    { ...base, kind: 'end', limit: 'max', value: 'done' },
    { ...base, kind: 'end', limit: 'max', value: true },
    { ...base, kind: 'never', limit: 'max', value: 'faulty', severity: 'info' }
  ];
  const own = `(ctx) => { const x = [1, 2]; return x.length ? null : { message: 'a, b }' }; }`;
  for (const source of [
    '',
    `const close = (a, b) => a === b;\nmodule.exports = {\n    // Mine.\n    'mine.first': ${own},\n    'mine.second': ${own}\n};\n`,
    `// About this file.\n\nWorkSpec.constraint('mine.first', ${own});\n`
  ]) {
    for (const rule of RULES) {
      const added = addRule(source, 'new.rule', rule.message, checkFor(rule)).text;
      const find = (text, id = 'new.rule') => constraints(text).find((x) => x.id === id);
      const read = (text, id) => {
        const place = placeOf(text, find(text, id).at);
        return ruleFrom(text.slice(place.from, place.to));
      };
      assert.deepEqual(read(added), rule);
      /* Formatting the file does not turn it into someone's own code. */
      const place = placeOf(added, find(added).at);
      const spread = added.slice(place.from, place.to).replace(/ \? /, '\n      ? ').replace(/ {4}/g, '\t');
      assert.deepEqual(ruleFrom(spread), rule);
      /* Code that someone changed does. */
      assert.equal(ruleFrom(added.slice(place.from, place.to).replace('const value', 'let value')), null);
      const next = { ...rule, value: rule.value === 0 ? 1 : rule.value, message: 'Another name' };
      const edited = putRule(added, find(added).at, checkFor(next), next.message, rule.message);
      assert.deepEqual(read(edited), next);
      assert.equal(find(edited).note, 'Another name');
      const dropped = dropRule(edited, find(edited).at);
      assert.equal(dropped.trim(), source.trim());
      new Function('WorkSpec', 'module', edited);
      if (source.includes('mine.second')) {
        assert.equal(read(edited, 'mine.first'), null);
        const less = dropRule(source, find(source, 'mine.second').at);
        assert.deepEqual(
          constraints(less).map((x) => x.id),
          ['mine.first']
        );
        new Function('module', less);
      }
    }
  }
});

test('connections keep their own ports, go round cards, and stop short of them alike', async () => {
  const { wires } = await studio('wires.js');
  const card = (x, y) => ({ x, y, w: 200, h: 140 });
  const [one, two, far, below] = [card(0, 0), card(300, 0), card(600, 0), card(320, 260)];
  const cards = [one, two, far, below];
  const row = (box, index) => ({ card: box, row: { y: box.y + 36 + 28 * index, h: 28 } });
  const links = [
    { id: 'level', from: row(one, 0), to: row(two, 0) },
    { id: 'step', from: row(one, 0), to: row(two, 1) },
    { id: 'loop', from: row(one, 1), to: row(one, 0) },
    { id: 'past', from: row(one, 0), to: { card: far }, both: true },
    { id: 'down', from: row(two, 1), to: { card: below } }
  ];
  const routes = wires(cards, links);
  const points = (id) => routes.get(id).points;
  const ports = [points('past')[0], points('level')[0], points('step')[0], points('loop').at(-1)].map(
    ([, y]) => y
  );
  ports.sort((a, b) => a - b);
  assert.deepEqual(
    ports.slice(1).map((y, index) => Math.round(y - ports[index])),
    [7, 7, 7],
    'four lines share the height of one row'
  );
  assert.equal(points('level').length, 2, 'a line between two rows side by side is straight');
  assert.equal(points('down')[0][1], two.y + two.h, 'a line to a card below leaves from the bottom edge');
  assert.equal(points('down').at(-1)[1], below.y - 5.5);
  assert.equal(points('level').at(-1)[0], two.x - 5.5);
  assert.equal(points('past')[0][0], one.x + one.w + 5.5, 'an arrow at the start has the same gap');
  for (const [id, { points: line }] of routes)
    for (const [index, [x2, y2]] of line.slice(1).entries()) {
      const [x1, y1] = line[index];
      assert.ok(Math.abs(x1 - x2) < 0.2 || Math.abs(y1 - y2) < 0.2, `${id} is square`);
      for (const { x, y, w, h } of cards)
        assert.ok(
          Math.max(x1, x2) <= x ||
            Math.min(x1, x2) >= x + w ||
            Math.max(y1, y2) <= y ||
            Math.min(y1, y2) >= y + h,
          `${id} runs over a card`
        );
    }
});

test('several tasks at once: moving keeps who waits for whom, and copies form a block of their own', async () => {
  const B = await studio('bulk-edits.js');
  const { resolve } = await studio('run.js');
  const doc = (tasks) => document({ process: { tasks } });
  const open = (tasks) => {
    const text = files(doc(tasks));
    return { sim: JSON.parse(text.start).simulation, model: resolve(text, {}).model };
  };
  const task = (id, more) => ({ id, actor_id: 'worker', duration: '30m', ...more });
  const day = [
    task('mix', { start: '08:00' }),
    task('rest', { depends_on: ['mix'] }),
    task('check', { depends_on: { any: ['rest'] }, start: '09:15' }),
    task('bake', { depends_on: ['check'] })
  ];
  const after = ({ sim }) => {
    const { model } = resolve(files({ simulation: sim }), {});
    return Object.fromEntries(model.timed.map((one) => [one.id, one.start]));
  };
  let at = open(day);
  assert.deepEqual(after(at), { mix: 480, rest: 510, check: 555, bake: 585 });
  assert.deepEqual(B.shiftTasks(at.sim, at.model, ['mix', 'rest', 'check'], 20), []);
  assert.deepEqual(after(at), { mix: 500, rest: 530, check: 575, bake: 605 });
  assert.deepEqual(
    at.sim.process.tasks.map((one) => one.start),
    ['08:20', undefined, '09:35', undefined],
    'only a task with a time of its own gets a new one'
  );
  at = open(day);
  assert.deepEqual(
    B.shiftTasks(at.sim, at.model, ['rest', 'check'], -30),
    ['rest'],
    'the ones that now start before what they wait for finishes'
  );
  assert.deepEqual(
    at.sim.process.tasks.map((one) => one.start),
    ['08:00', '08:00', '08:45', undefined],
    'all of them move all the way'
  );
  at = open(day);
  assert.deepEqual(B.shiftTasks(at.sim, at.model, ['bake'], 60), []);
  assert.equal(after(at).bake, 645, 'one that waits can start later, at a time of its own');

  at = open(day);
  const copies = B.duplicateTasks(at.sim, at.model, ['rest', 'check']);
  assert.deepEqual(
    [...copies],
    [
      ['rest', 'rest_copy'],
      ['check', 'check_copy']
    ]
  );
  assert.deepEqual(
    at.sim.process.tasks.map((one) => one.id),
    ['mix', 'rest', 'check', 'rest_copy', 'check_copy', 'bake']
  );
  const [first, second] = at.sim.process.tasks.slice(3, 5);
  assert.deepEqual(
    [first.depends_on, first.start],
    [undefined, '09:45'],
    'the block follows the last original'
  );
  assert.deepEqual([second.depends_on, second.start], [{ any: ['rest_copy'] }, '10:30']);
  at = open([...day, task('late', { start: { day: 2, time: '08:00' } })]);
  B.duplicateTasks(at.sim, at.model, ['mix', 'rest']);
  assert.deepEqual(
    at.sim.process.tasks[2].start,
    { day: 2, time: '08:00' },
    'over several days, the next day'
  );
});

test('days: what a field shows, and what a search for a day means', async () => {
  const C = await studio('calendar.js');
  const { resolve } = await studio('run.js');
  const plain = { dated: false, offset: 0 };
  assert.deepEqual(
    ['1', ' 8 ', 'Day 3', '0', '-2', 'two', ''].map((text) => C.readDay(plain, text)),
    [0, 7, 2, null, null, null, null]
  );
  assert.equal(C.writeDay(plain, 4), '5');
  const dated = C.frame({ process: { tasks: [{ start: '2026-03-02T08:00:00Z' }] } });
  assert.equal(C.writeDay(dated, 2), '2026-03-04');
  assert.deepEqual(
    ['2026-03-04', '2026-03-01', ''].map((text) => C.readDay(dated, text)),
    [2, null, null]
  );

  const task = (id, start) => ({ id, actor_id: 'worker', duration: '30m', start });
  const { model } = resolve(
    files(
      document({
        process: {
          tasks: [
            task('open', '08:00'),
            task('close', '17:00'),
            task('open_again', { day: 2, time: '08:00' }),
            task('much_later', { day: 12, time: '08:00' })
          ]
        }
      })
    ),
    {}
  );
  const { taskFinder } = await studio('model.js');
  const found = (query) => model.tasks.filter(taskFinder(model, query)).map((one) => one.id);
  assert.deepEqual(found('day 1'), ['open', 'close'], 'day 1 is not day 12');
  assert.deepEqual(found('open day 2'), ['open_again']);
  assert.deepEqual(found('worker 08:00'), ['open', 'open_again', 'much_later']);
  assert.deepEqual(
    found(''),
    model.tasks.map((one) => one.id)
  );
});

test('emoji: one is one however many characters it has, and text knows where one can go', async () => {
  const { isEmoji, symbol } = await studio('format.js');
  const long = ['🧑‍🍳', '⚙️', '👨‍👩‍👧‍👦', '🏴󠁧󠁢󠁥󠁮󠁧󠁿', '1️⃣', '🇬🇧', '🧑🏻‍❤️‍💋‍🧑🏿'];
  for (const one of long) {
    assert.equal(isEmoji(one), true, one);
    assert.equal(symbol(one), one);
  }
  for (const none of ['', 'a', '7', '.', '<', '🔧🔧', 'x🔧']) assert.equal(isEmoji(none), false, none);
  assert.equal(symbol('<img src=x>'), '');

  const { proseAt } = await studio('js-text.js');
  const source = `// Don't stop\nset('oven', "it's hot"); /* note */ go();`;
  const at = (words) => proseAt(source, source.indexOf(words) + 1);
  assert.deepEqual(["Don't", 'set', 'oven', 's hot', 'note', 'go'].map(at), [
    'comment',
    '',
    'quotes',
    'quotes',
    'comment',
    ''
  ]);

  const T = await studio('source-tools.js');
  const text = JSON.stringify({ simulation: { process: { tasks: [{ id: 'mix', depends_on: ['a'] }] } } });
  const tree = T.parseTree(text);
  assert.equal(T.fieldAt(tree, text.indexOf('mix') + 1), 'id');
  assert.equal(T.fieldAt(tree, text.indexOf('"a"') + 1), 'depends_on');
  assert.equal(T.fieldAt(tree, text.indexOf('"id"') + 1), null);
  assert.deepEqual(T.placeAt(tree, text.indexOf('mix')).path, ['simulation', 'process', 'tasks', 0]);
});
