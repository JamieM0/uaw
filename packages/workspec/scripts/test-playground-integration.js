#!/usr/bin/env node
'use strict';

const assert = require('assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { pathToFileURL } = require('url');

const repoRoot = path.resolve(__dirname, '..', '..', '..');

const packageValidatorPath = path.join(repoRoot, 'packages', 'workspec', 'workspec-validator.js');
const packageRuntimePath = path.join(repoRoot, 'packages', 'workspec', 'workspec-runtime.js');
const packageProjectValidatorPath = path.join(repoRoot, 'packages', 'workspec', 'workspec-project-validator.js');
const packageMigratorPath = path.join(repoRoot, 'packages', 'workspec', 'workspec-migrate-v1-to-v2.js');
const packageStateVisualsPath = path.join(repoRoot, 'packages', 'workspec', 'state-visuals.js');
const packagePlaybackStatePath = path.join(repoRoot, 'packages', 'workspec', 'playback-state.js');
const webValidatorPath = path.join(repoRoot, 'web', 'packages', 'workspec', 'workspec-validator.js');
const webRuntimePath = path.join(repoRoot, 'web', 'packages', 'workspec', 'workspec-runtime.js');
const webProjectValidatorPath = path.join(repoRoot, 'web', 'packages', 'workspec', 'workspec-project-validator.js');
const webMigratorPath = path.join(repoRoot, 'web', 'packages', 'workspec', 'workspec-migrate-v1-to-v2.js');
const webStateVisualsPath = path.join(repoRoot, 'web', 'packages', 'workspec', 'state-visuals.js');
const webPlaybackStatePath = path.join(repoRoot, 'web', 'packages', 'workspec', 'playback-state.js');
const declarationNames = ['workspec-changes.d.ts', 'workspec-constraints.d.ts', 'workspec-generator.d.ts'];
const playgroundHtmlPath = path.join(repoRoot, 'web', 'playground.html');
const studioPath = path.join(repoRoot, 'web', 'assets', 'js', 'studio');
const studioPagePath = path.join(repoRoot, 'web', 'scripts', 'studio-version.js');
const tutorialContentPath = path.join(repoRoot, 'web', 'assets', 'static', 'tutorial-content.json');
const migrateCliPath = path.join(repoRoot, 'web', 'scripts', 'workspec-migrate.js');

function readText(filePath) {
    return fs.readFileSync(filePath, 'utf8');
}

function assertMirrored(sourcePath, mirrorPath) {
    const source = readText(sourcePath);
    const mirror = readText(mirrorPath);
    assert.equal(mirror, source, `Mirror file is out of sync: ${path.relative(repoRoot, mirrorPath)}`);
}

function loadBrowserValidator(filePath) {
    const source = readText(filePath);
    const sandbox = { window: {}, console };
    vm.createContext(sandbox);
    vm.runInContext(source, sandbox, { filename: filePath });

    assert.ok(
        sandbox.window.WorkSpecValidator && typeof sandbox.window.WorkSpecValidator.validate === 'function',
        'Browser validator failed to expose window.WorkSpecValidator.validate'
    );

    return sandbox.window.WorkSpecValidator;
}

function loadBrowserProjectValidator() {
    const sandbox = { console };
    sandbox.window = sandbox;
    vm.createContext(sandbox);
    for (const filePath of [webRuntimePath, webValidatorPath, webProjectValidatorPath]) {
        vm.runInContext(readText(filePath), sandbox, { filename: filePath });
    }
    assert.equal(typeof sandbox.WorkSpecProjectValidator?.validateProject, 'function', 'Browser project validator did not expose validateProject');
    return sandbox.WorkSpecProjectValidator;
}

function baseDoc() {
    return {
        simulation: {
            schema_version: '2.0',
            meta: {
                title: 'Integration Smoke Test',
                description: 'Validates package + playground parity.',
                domain: 'qa'
            },
            config: {
                time_unit: 'minutes',
                start_time: '08:00',
                end_time: '10:00',
                currency: 'USD',
                locale: 'en-US',
                timezone: 'UTC'
            },
            world: {
                objects: [
                    { id: 'actor_a', type: 'actor', name: 'Actor A', properties: { state: 'idle' } }
                ]
            },
            process: {
                tasks: [
                    { id: 'task_1', actor_id: 'actor_a', start: '08:30', duration: 30 }
                ]
            }
        }
    };
}

function clone(value) {
    return JSON.parse(JSON.stringify(value));
}

function normalizeResult(value) {
    return JSON.parse(JSON.stringify(value));
}

const studioModule = (name) => import(pathToFileURL(path.join(studioPath, name)));

// Studio runs the package through the globals its script tags leave behind.
function loadPackageGlobals() {
    globalThis.window = globalThis;
    globalThis.WorkSpecRuntime = require(packageRuntimePath);
    globalThis.WorkSpecValidator = require(packageValidatorPath);
    globalThis.WorkSpecProjectValidator = require(packageProjectValidatorPath);
}

function projectFiles() {
    return {
        start: JSON.stringify({
            simulation: {
                schema_version: '2.2',
                meta: { title: 'Studio run', description: 'Runs through the Studio model.', domain: 'qa' },
                world: {
                    objects: [
                        { id: 'packer', type: 'actor', name: 'Packer', properties: { state: 'available' } },
                        { id: 'parts', type: 'resource', name: 'Parts', properties: { quantity: 1, unit: 'items' } }
                    ],
                    layout: { locations: [] }
                },
                process: { tasks: [{ id: 'pack', actor_id: 'packer', start: '09:00', duration: '10m' }, { id: 'seal', actor_id: 'packer', duration: '5m', depends_on: ['pack'] }] }
            }
        }, null, 2),
        changes: 'WorkSpec.task("pack").onComplete(() => { change("parts", "quantity", -2); });',
        generator: '',
        constraints: 'module.exports = { "parts.never_negative": (ctx) => { for (const time of ctx.times()) { const observed = ctx.getAt(time, "parts", "quantity"); if (observed < 0) return { time, objects: ["parts"], property: "quantity", observed, expected: { min: 0 }, message: "Parts ran out." }; } return null; } };'
    };
}

async function assertStudioRunsThePackage() {
    loadPackageGlobals();
    const { resolve, BLOCKING } = await studioModule('run.js');
    const { status, label } = await studioModule('model.js');

    // One package run answers both the timeline and the problems.
    const real = globalThis.WorkSpecRuntime.runProject;
    const realCheck = globalThis.WorkSpecProjectValidator.validateProject;
    let runs = 0;
    let checks = 0;
    globalThis.WorkSpecRuntime = { ...globalThis.WorkSpecRuntime, runProject: (...args) => { runs += 1; return real(...args); } };
    globalThis.WorkSpecProjectValidator = { ...globalThis.WorkSpecProjectValidator, validateProject: (...args) => { checks += 1; return realCheck(...args); } };
    const files = projectFiles();
    const { model } = resolve(files);
    assert.equal(checks, 1, 'Studio validation must call the project validator once for each edit');
    assert.equal(runs, 1, 'Studio validation does not reuse the shared run');
    loadPackageGlobals();

    // Nothing the package reports is filtered out or renamed.
    const direct = globalThis.WorkSpecProjectValidator.validateProject(JSON.parse(files.start), { changesSource: files.changes, generatorSource: '', constraintsSource: files.constraints, seed: 1 });
    const everyReport = (found) => found.flatMap((p) => [p, ...p.also]).map((p) => p.metric_id).sort();
    assert.deepEqual(everyReport(model.problems), direct.problems.map((p) => p.metric_id).sort(), 'Studio does not show every problem the package reports');

    // Several reports about one missing value make one entry, which keeps every report behind it.
    const nobody = JSON.parse(files.start);
    delete nobody.simulation.process.tasks[0].actor_id;
    const missing = resolve({ ...files, start: JSON.stringify(nobody) }).model;
    const reported = globalThis.WorkSpecProjectValidator.validateProject(nobody, { changesSource: files.changes, generatorSource: '', constraintsSource: files.constraints, seed: 1 }).problems;
    assert.deepEqual(everyReport(missing.problems), reported.map((p) => p.metric_id).sort(), 'Grouping problems lost one the package reports');
    const entries = missing.problems.filter((p) => p.instance === '/simulation/process/tasks/0/actor_id');
    assert.equal(entries.length, 1, 'One missing performer is shown as more than one problem');
    assert.match(entries[0].message, /has no performer$/, 'A missing performer is not said in plain words');
    for (const report of [entries[0], ...entries[0].also]) assert.ok(reported.some((p) => p.detail === report.detail), 'Studio changed the wording the package reports');

    // A violation carries the moment and the objects that Studio jumps to.
    const violation = model.problems.find((p) => p.metric_id === 'parts.never_negative');
    assert.ok(violation, 'A failing Constraint does not reach Studio');
    assert.equal(label(model, violation.time), '09:10', 'Runtime violations cannot move the Studio clock');
    assert.deepEqual([...violation.violation.objects], ['parts'], 'Runtime violations cannot identify affected Studio objects');
    assert.equal(status(model.taskById.get('seal'), 551), 'active', 'A dependent task is not scheduled by the package');

    // A schedule the package rejects blocks playback, and says which problem did it.
    const late = JSON.parse(files.start);
    late.simulation.process.tasks[1].start = '09:05';
    const blocked = resolve({ ...files, start: JSON.stringify(late) }).model;
    assert.equal(blocked.blocked?.metric_id, BLOCKING, 'A dependency violation does not block playback');
    assert.equal(BLOCKING, 'temporal.scheduling.dependency_violation');
    assert.equal(model.blocked, null, 'Playback is blocked without a dependency violation');

    // A file that cannot be read is a fault with a place, not a crash.
    assert.deepEqual([resolve({ ...files, start: '{ "simulation": ' }).fault.kind, resolve({ ...files, start: '{}' }).fault.kind], ['syntax', 'shape']);
}

async function assertStudioEditsWorkSpec() {
    const { parse, rewrite } = await studioModule('source-tools.js');
    const { item, setDependencies } = await studioModule('edit.js');
    const files = projectFiles();
    const document = parse(files.start);
    setDependencies(item(document.simulation, 'task', 'seal'), { all: [], any: ['pack'] });
    const saved = JSON.parse(rewrite(files.start, document)).simulation.process.tasks[1];
    assert.deepEqual(saved.depends_on, { any: ['pack'] }, 'Task dependencies are not persisted from Model');
    setDependencies(item(document.simulation, 'task', 'seal'), { all: ['pack'], any: [] });
    assert.equal(rewrite(files.start, document), files.start, 'Setting a dependency back does not give the same file');
}

// Check now, for people who turn automatic checking off, must find exactly what an edit would.
async function assertManualCheckMatchesAutomatic() {
    loadPackageGlobals();
    const { studio } = await studioModule('state.js');
    const { change } = await studioModule('session.js');
    const { resolve, BLOCKING } = await studioModule('run.js');
    const { checkNow } = await studioModule('source.js');
    const files = projectFiles();
    const late = JSON.parse(files.start);
    late.simulation.process.tasks[1].start = '09:05';
    const edited = { ...files, start: JSON.stringify(late) };
    Object.assign(studio, { project: { id: 'check', place: 'sample', seed: 1, settings: {}, files }, model: resolve(files).model, tracks: [], autoCheck: false });
    change({ start: edited.start });
    assert.equal(studio.model.blocked, null, 'An edit was checked although automatic checking is off');
    checkNow();
    assert.equal(studio.model.blocked?.metric_id, BLOCKING, 'Manual validation does not use the automatic validation path');
    assert.deepEqual(studio.model.problems.map((p) => p.key), resolve(edited).model.problems.map((p) => p.key), 'Manual validation does not use the automatic validation path');
    Object.assign(studio, { project: null, model: null, tracks: null, autoCheck: true });
}

async function run() {
    const playgroundHtml = readText(playgroundHtmlPath);
    assert.match(
        playgroundHtml,
        /<script src="\/packages\/workspec\/workspec-runtime\.js(?:\?v=[^"]+)?" defer><\/script>/,
        'Playground is not loading the WorkSpec 2 runtime'
    );
    assert.match(
        playgroundHtml,
        /<script src="\/packages\/workspec\/playback-state\.js(?:\?v=[^"]+)?" defer><\/script>/,
        'Playground is not loading the shared playback-state resolver'
    );
    assert.match(
        playgroundHtml,
        /<script src="\/packages\/workspec\/workspec-validator\.js(?:\?v=[^"]+)?" defer><\/script>/,
        'Playground is not loading the package-backed validator script'
    );
    assert.match(
        playgroundHtml,
        /<script src="\/packages\/workspec\/workspec-project-validator\.js(?:\?v=[^"]+)?" defer><\/script>/,
        'Playground is not loading the project validation orchestrator'
    );
    assert.match(
        playgroundHtml,
        /<script src="\/packages\/workspec\/workspec-migrate-v1-to-v2\.js(?:\?v=[^"]+)?" defer><\/script>/,
        'Playground is not loading the package-backed migrator script'
    );
    assert.match(
        playgroundHtml,
        /<script src="\/packages\/workspec\/state-visuals\.js(?:\?v=[^"]+)?" defer><\/script>/,
        'Playground is not loading the shared state visual resolver'
    );
    assert.deepEqual(require(studioPagePath).check(), [], 'The Studio page does not list every module with one version');
    assert.match(playgroundHtml, /<script type="module" src="\/assets\/js\/studio\/app\.js\?v=[^"]+"><\/script>/, 'Playground is not loading Studio');

    const sources = Object.fromEntries(require(studioPagePath).modules().map((file) => [file.replace('/assets/js/studio/', ''), readText(path.join(repoRoot, 'web', file))]));
    const everything = Object.values(sources).join('\n');
    const { SCREENS, VIEWS, SOURCES } = await studioModule('state.js');
    assert.deepEqual(SCREENS.map(([, name]) => name), ['Model', 'Editor', 'Simulate', 'Assets'], 'Studio is missing a workspace');
    assert.match(sources['shell.js'], /btn\('screen', 'Projects'/, 'Studio is missing the Projects workspace');
    assert.deepEqual(VIEWS.model, [['process', 'Process'], ['objects', 'Objects'], ['physical', 'Physical'], ['digital', 'Digital'], ['displays', 'Displays']], 'Model is missing a view');
    assert.match(sources['shell.js'], /'Model views'/, 'Visual views are not grouped under Model');
    const { FILE } = await studioModule('project-files.js');
    assert.deepEqual(Object.values(FILE).sort(), ['changes.workspec.js', 'constraints.workspec.js', 'generator.workspec.js', 'start.workspec.json'], 'Project persistence is missing a file');
    assert.deepEqual(SOURCES.map(([, name]) => name), ['Starting State', 'Changes', 'Generator', 'Constraints', 'Constraint Library'], 'Editor is missing a source');
    declarationNames.forEach((name) => {
        assert.match(sources['monaco.js'], new RegExp(name.replace(/\.d\.ts$/, '').replace(/\./g, '\\.')), `Studio is not loading ${name}`);
        assertMirrored(
            path.join(repoRoot, 'packages', 'workspec', name),
            path.join(repoRoot, 'web', 'packages', 'workspec', name)
        );
    });
    assert.doesNotMatch(everything, /const (?:CHANGES|GENERATOR|CONSTRAINTS)_TYPES/, 'Studio still embeds WorkSpec declarations');
    assert.equal((everything.match(/\.validateProject\(/g) || []).length, 1, 'Studio validation must call the project validator from one place');
    // upgrade.js runs a project that is not open yet, to prove an update changes no outcome.
    assert.deepEqual(Object.keys(sources).filter((name) => /\.runProject\(/.test(sources[name])).sort(), ['run.js', 'upgrade.js'], 'Studio must run the open project from one place');
    assert.doesNotMatch(everything, /problems\.filter\([^\n]{0,40}metric_id\.startsWith/, 'Studio filters problems by metric prefix');
    await assertStudioRunsThePackage();
    await assertStudioEditsWorkSpec();
    await assertManualCheckMatchesAutomatic();

    // Rules kept in project settings still run. A built-in entry in an old catalogue does not.
    const { readRules } = await studioModule('custom-rules.js');
    assert.deepEqual(readRules({ customMetrics: { catalog: JSON.stringify([{ id: 'custom.mine', source: 'custom', function: 'mine' }, { id: 'resource.flow.negative_stock' }]) } }).rules.map((rule) => rule.id), ['custom.mine'], 'Studio runs legacy built-in metrics');

    assert.match(sources['source.js'], /registerCodeActionProvider/, 'Starting State corrections are not exposed as code actions');
    assert.match(sources['views/process.js'], /data-act="show-changes"/, 'Process view does not expose the Changes of a task');
    assert.match(sources['views/task-panel.js'], /changesSection\(/, 'Inspector does not show the Changes of a task');
    assert.match(sources['views/task-changes.js'], /edit-changes/, 'Inspector does not expose Changes references');
    assert.match(sources['run.js'], /\.compileChanges\(/, 'Studio does not take the effects of Changes from the package');
    assert.match(sources['app.js'], /run\('tutorial'\)/, 'Studio does not expose the guided tutorial');
    // Authored JavaScript runs in the package runtime. The one exception is a custom rule, which
    // runs in a worker that has lost the network and storage first.
    for (const [name, text] of Object.entries(sources)) {
        if (name !== 'custom-rules.js') assert.doesNotMatch(text, /new Function|\beval\s*\(/, `${name} executes authored JavaScript directly`);
    }
    const worker = sources['custom-rules.js'].match(/const WORKER = `([\s\S]*?)`;/)[1];
    assert.doesNotMatch(sources['custom-rules.js'].replace(worker, ''), /new Function|\beval\s*\(/, 'Custom rules run outside their worker');
    for (const name of ['fetch', 'XMLHttpRequest', 'WebSocket', 'EventSource', 'importScripts', 'indexedDB', 'caches']) assert.ok(worker.indexOf(`'${name}'`) >= 0 && worker.indexOf(`'${name}'`) < worker.indexOf('new Function'), `A custom rule can reach ${name}`);
    for (const name of ['views/process.js', 'views/inspector.js', 'views/task-panel.js', 'views/object-panel.js', 'views/panel-parts.js']) assert.doesNotMatch(sources[name], /\binteractions?\b/, `${name} offers legacy task interactions`);

    const tutorial = JSON.parse(readText(tutorialContentPath));
    assert.equal(tutorial.steps.length, 8, 'The first-run tutorial should remain a short progressive path');
    assert.deepEqual(tutorial.steps.map(step => step.id), [
        'starting_state', 'draw_place', 'add_task', 'add_change',
        'simulate', 'add_constraint', 'violate_constraint', 'ready'
    ]);
    assert.ok(tutorial.steps.every((step) => step.open.screen !== 'editor'), 'A tutorial step needs the code editor');
    assert.equal(JSON.parse(tutorial.steps[0].files.start).simulation.schema_version, '2.2', 'Tutorial is not WorkSpec 2');
    assert.doesNotMatch(tutorial.steps.map((step) => Object.values(step.files || {}).join('\n')).join('\n'), /"interactions"\s*:/, 'Tutorial teaches legacy task interactions');
    assert.match(tutorial.steps.at(-1).instructions, /Generator[\s\S]*Most projects never need it/, 'Tutorial does not explain that Generator is optional');

    const migrateCli = readText(migrateCliPath);
    assert.match(
        migrateCli,
        /require\('\.\.\/\.\.\/packages\/workspec\/workspec-migrate-v1-to-v2\.js'\)/,
        'web/scripts/workspec-migrate.js is not wired to the canonical workspec package'
    );

    assertMirrored(packageValidatorPath, webValidatorPath);
    assertMirrored(packageRuntimePath, webRuntimePath);
    assertMirrored(packageProjectValidatorPath, webProjectValidatorPath);
    assertMirrored(packageMigratorPath, webMigratorPath);
    assertMirrored(packageStateVisualsPath, webStateVisualsPath);
    assertMirrored(packagePlaybackStatePath, webPlaybackStatePath);

    const nodeValidator = require(packageValidatorPath);
    const browserValidator = loadBrowserValidator(webValidatorPath);
    const nodeRuntime = require(packageRuntimePath);
    const browserProjectValidator = loadBrowserProjectValidator();
    assert.equal(typeof nodeRuntime.analyzeChanges, 'function', 'Package runtime does not expose Changes analysis');
    assert.equal(typeof nodeRuntime.compileGenerator, 'function', 'Package runtime does not expose Generator compilation');
    assert.equal(typeof nodeRuntime.runConstraints, 'function', 'Package runtime does not expose runtime constraints');
    assert.equal(typeof browserProjectValidator.validateProject, 'function', 'Browser project validator does not expose project validation');
    assert.equal(nodeRuntime.analyzeChanges('WorkSpec.task("task_1").onStart(() => {});').handlers[0].taskId, 'task_1');

    const validDoc = baseDoc();
    const invalidDoc = baseDoc();
    invalidDoc.simulation.process.tasks[0].actor_id = 'missing_actor';

    const nodeValid = normalizeResult(nodeValidator.validate(clone(validDoc)));
    const browserValid = normalizeResult(browserValidator.validate(clone(validDoc)));
    assert.deepEqual(browserValid, nodeValid, 'Validator mismatch on valid document');

    const nodeInvalid = normalizeResult(nodeValidator.validate(clone(invalidDoc)));
    const browserInvalid = normalizeResult(browserValidator.validate(clone(invalidDoc)));
    assert.deepEqual(browserInvalid, nodeInvalid, 'Validator mismatch on invalid document');

    const capacityDoc = baseDoc();
    capacityDoc.simulation.schema_version = '2.2';
    capacityDoc.simulation.world.objects = [
        { id: 'actor_a', type: 'actor', name: 'Actor A', properties: { state: 'idle' } },
        { id: 'actor_b', type: 'actor', name: 'Actor B', properties: { state: 'idle' } },
        { id: 'station', type: 'equipment', name: 'Station', properties: { state: 'idle', capacity: 1 } }
    ];
    capacityDoc.simulation.process.tasks = [
        { id: 'task_a', actor_id: 'actor_a', start: '08:30', duration: 30, reservations: [{ resource: 'station', mode: 'capacity', amount: 1 }] },
        { id: 'task_b', actor_id: 'actor_b', start: '08:30', duration: 30, reservations: [{ resource: 'station', mode: 'capacity', amount: 1 }] }
    ];
    const browserCapacity = normalizeResult(browserProjectValidator.validateProject(capacityDoc));
    assert.equal(browserCapacity.problems.some((problem) => problem.metric_id === 'reservation.capacity.exceeded' && problem.scope === 'runtime'), true, 'Browser project validation lost reservation capacity diagnostics');

    const templateLibrary = JSON.parse(readText(path.join(repoRoot, 'web', 'assets', 'static', 'simulation-library.json')));
    assert.equal(templateLibrary.simulations.length, 7, 'Studio template inventory changed unexpectedly');
    templateLibrary.simulations.forEach(template => {
        assert.equal(template.simulation.schema_version, '2.2', `${template.id} is not WorkSpec 2`);
        assert.equal(nodeValidator.validate({ simulation: template.simulation }).ok, true, `${template.id} Starting State is not WorkSpec-valid`);
        assert.equal(typeof template.changes, 'string', `${template.id} has no Changes`);
        assert.equal(typeof template.constraints, 'string', `${template.id} has no Constraints`);
    });
    const sterilisation = templateLibrary.simulations.find(template => template.id === 'steam_sterilisation');
    assert.ok(sterilisation, 'steam_sterilisation template is missing');
    assert.equal(typeof sterilisation.generator, 'string', 'steam_sterilisation has no Generator');
    assert.match(sterilisation.generator, /WorkSpec\.onUpdate/, 'steam_sterilisation Generator is not computational');

    process.stdout.write('✓ playground integration uses package-backed WorkSpec runtime\n');
}

run().catch((error) => { console.error(error); process.exitCode = 1; });
