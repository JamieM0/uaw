'use strict';

// CLI runs in these tests trust their own fixture projects. Remembered trust
// goes to a throwaway file so the developer's real trust list is untouched.
process.env.WORKSPEC_TRUST_FILE = process.env.WORKSPEC_TRUST_FILE || require('path').join(require('os').tmpdir(), `workspec-test-trust-${process.pid}.json`);
process.env.WORKSPEC_TRUST = '1';

const test = require('node:test');
const assert = require('assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { pathToFileURL } = require('url');

const { repoRoot } = require('./helpers.js');

const packageValidatorPath = path.join(repoRoot, 'packages', 'workspec', 'workspec-validator.js');
const packageRuntimePath = path.join(repoRoot, 'packages', 'workspec', 'workspec-runtime.js');
const packageMigratorPath = path.join(repoRoot, 'packages', 'workspec', 'workspec-migrate-v1-to-v2.js');
const webValidatorPath = path.join(repoRoot, 'web', 'packages', 'workspec', 'workspec-validator.js');
const webRuntimePath = path.join(repoRoot, 'web', 'packages', 'workspec', 'workspec-runtime.js');
const webMigratorPath = path.join(repoRoot, 'web', 'packages', 'workspec', 'workspec-migrate-v1-to-v2.js');
const playgroundHtmlPath = path.join(repoRoot, 'web', 'playground.html');
const migrateCliPath = path.join(repoRoot, 'web', 'scripts', 'workspec-migrate.js');
const studioPath = path.join(repoRoot, 'web', 'assets', 'js', 'studio');
const studioModule = (name) => import(pathToFileURL(path.join(studioPath, name)));

function readText(filePath) {
    return fs.readFileSync(filePath, 'utf8');
}

function assertMirrored(sourcePath, mirrorPath) {
    assert.equal(
        readText(mirrorPath),
        readText(sourcePath),
        `Mirror file is out of sync: ${path.relative(repoRoot, mirrorPath)}`
    );
}

function loadBrowserValidator(runtimePath, filePath) {
    const sandbox = { window: {}, console };
    sandbox.globalThis = sandbox.window;
    vm.createContext(sandbox);
    vm.runInContext(readText(runtimePath), sandbox, { filename: runtimePath });
    vm.runInContext(readText(filePath), sandbox, { filename: filePath });

    assert.ok(
        sandbox.window.WorkSpecValidator && typeof sandbox.window.WorkSpecValidator.validate === 'function',
        'Browser validator failed to expose window.WorkSpecValidator.validate'
    );

    return sandbox.window.WorkSpecValidator;
}

function clone(value) {
    return JSON.parse(JSON.stringify(value));
}

function normalizeResult(value) {
    return JSON.parse(JSON.stringify(value));
}

function baseDoc() {
    return {
        simulation: {
            schema_version: '2.1',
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

test('playground wiring uses package-backed WorkSpec assets and preserves validator parity', () => {
    const playgroundHtml = readText(playgroundHtmlPath);
    // Script tags carry an optional cache-busting ?v= query; parity is about
    // loading the package-backed asset, not the exact URL.
    const packageScript = (file) => new RegExp(`<script src="/packages/workspec/${file}(\\?v=[^"]*)?" defer></script>`);
    assert.match(
        playgroundHtml,
        packageScript('workspec-runtime\\.js'),
        'Playground is not loading the package-backed runtime script'
    );
    assert.match(
        playgroundHtml,
        packageScript('workspec-validator\\.js'),
        'Playground is not loading the package-backed validator script'
    );
    assert.match(
        playgroundHtml,
        /<script src="\/packages\/workspec\/workspec-migrate-v1-to-v2\.js(?:\?v=[^"]+)?" defer><\/script>/,
        'Playground is not loading the package-backed migrator script'
    );

    assert.match(
        readText(migrateCliPath),
        /require\('\.\.\/\.\.\/packages\/workspec\/workspec-migrate-v1-to-v2\.js'\)/,
        'web/scripts/workspec-migrate.js is not wired to the canonical workspec package'
    );

    assertMirrored(packageValidatorPath, webValidatorPath);
    assertMirrored(packageRuntimePath, webRuntimePath);
    assertMirrored(packageMigratorPath, webMigratorPath);

    const nodeValidator = require(packageValidatorPath);
    const browserValidator = loadBrowserValidator(webRuntimePath, webValidatorPath);

    const validDoc = baseDoc();
    const invalidDoc = baseDoc();
    invalidDoc.simulation.process.tasks[0].actor_id = 'missing_actor';

    assert.deepEqual(
        normalizeResult(browserValidator.validate(clone(validDoc))),
        normalizeResult(nodeValidator.validate(clone(validDoc))),
        'Validator mismatch on valid document'
    );
    assert.deepEqual(
        normalizeResult(browserValidator.validate(clone(invalidDoc))),
        normalizeResult(nodeValidator.validate(clone(invalidDoc))),
        'Validator mismatch on invalid document'
    );
});

test('Studio task editing preserves WorkSpec 2.1 JSON-only structures', async () => {
    const { parse, rewrite } = await studioModule('source-tools.js');
    const { item, moveTask, setDuration, setDependencies } = await studioModule('edit.js');
    const document = baseDoc();
    document.simulation.process.tasks.push({
        id: 'task_2',
        actor_id: { select: { type: 'actor', policy: 'first' }, as: 'worker' },
        depends_on: ['task_1'],
        duration: '30m',
        when: { exists: 'actor_a' },
        requires: [{ exists: 'actor_a' }],
        timing: { jitter: '1m' },
        reservations: [{ resource: 'actor_a', mode: 'exclusive', note: 'kept' }],
        interactions: [
            { target_id: '@selected_file.id', property_changes: { quantity: { delta: { '+': ['@batch.amount', 1] } } } },
            { target_id: 'item', description: 'Retain this valid unrepresented field.', at: '5m', property_changes: { quantity: { delta: -1 } } },
            { action: 'create', object: { id: 'created', type: 'resource', name: 'Created', properties: { custom_value: 1 } } }
        ],
        unknown_field: { deep: [1, { two: 2 }] }
    });
    const text = JSON.stringify(document, null, 2);
    const edited = parse(text);
    const task = item(edited.simulation, 'task', 'task_2');
    setDuration(task, 45);
    task.name = 'Second task';
    setDependencies(task, { all: ['task_1'], any: [] });
    const saved = JSON.parse(rewrite(text, edited));

    const expected = clone(document);
    expected.simulation.process.tasks[1].duration = saved.simulation.process.tasks[1].duration;
    expected.simulation.process.tasks[1].name = 'Second task';
    assert.deepEqual(saved, expected, 'A task edit changed something it was not asked to change');
    assert.match(saved.simulation.process.tasks[1].duration, /^45m$/);

    // Moving a task keeps its dynamic performer unless a new one is chosen.
    const run = { taskById: new Map([['task_2', { id: 'task_2', start: 540, end: 570, by: 'actor_a', task }]]), multi: false, frame: { offset: 0 } };
    moveTask(edited.simulation, run, 'task_2', undefined, undefined);
    assert.deepEqual(JSON.parse(rewrite(text, edited)).simulation.process.tasks[1].actor_id, document.simulation.process.tasks[1].actor_id);
});

test('A project that nobody edited is written back byte for byte', async () => {
    const { parse, rewrite } = await studioModule('source-tools.js');
    const odd = '{\r\n\t"simulation" : { "b":1,   "a" : [ 1,2 , {"x":"\\u00e9"} ], "n": 1.0e3 }\r\n}\r\n';
    assert.equal(rewrite(odd, parse(odd)), odd);
    const changed = parse(odd);
    changed.simulation.b = 2;
    assert.equal(rewrite(odd, changed), odd.replace('"b":1', '"b":2'));
});

const RAW_ALLOWED = [
    'icons.js: `<svg class="i', "shell.js: $('#mark').innerHTML", 'html.js: name) : html`', "layers.js: '<hr>'",
    'html.js: name)}=', 'tutorial.js: current.instructions)', 'digital-drawing.js: `<${tag} `)', 'digital-drawing.js: `</${tag}>`)'
];

test('Studio escapes every value it puts in markup, and is safe inside attributes', async () => {
    const { html, esc, attr } = await studioModule('html.js');
    assert.equal(esc(0), '0');
    assert.equal(esc(null), '');
    assert.equal(esc('a" onerror=\'x\'<b>'), 'a&quot; onerror=&#39;x&#39;&lt;b&gt;');
    const name = '"><img src=x onerror=alert(1)>';
    assert.equal(String(html`<b title="${name}">${name}</b>`), '<b title="&quot;&gt;&lt;img src=x onerror=alert(1)&gt;">&quot;&gt;&lt;img src=x onerror=alert(1)&gt;</b>');
    assert.equal(String(html`<i>${[name, html`<u>${name}</u>`]}</i>`).includes('<img'), false);
    assert.equal(String(attr('title', name)).includes('<img'), false);

    // raw() is the only way past that, so each use must be one of these: the logo in the page, the
    // icon set, names of attributes written in Studio, and the tutorial's own text.
    const files = require(path.join(repoRoot, 'web', 'scripts', 'studio-version.js')).modules();
    const uses = files.flatMap((file) => [...readText(path.join(repoRoot, 'web', file)).matchAll(/(?<![.\w])raw\(\s*([^;,]{0,40})/g)].map((match) => `${path.basename(file)}: ${match[1]}`));
    assert.deepEqual(uses.filter((use) => !RAW_ALLOWED.some((allowed) => use.startsWith(allowed))), []);
    for (const file of files) assert.doesNotMatch(readText(path.join(repoRoot, 'web', file)), /insertAdjacentHTML|document\.write\(|\.outerHTML\s*=/, `${file} writes markup around the escaping`);
});

test('New rule templates cover every dialog option and report real problems', async () => {
    const { TEMPLATES, fromTemplate } = await studioModule('custom-rules.js');
    assert.deepEqual(Object.keys(TEMPLATES), ['basic', 'resource', 'timing', 'dependency', 'custom']);
    assert.match(readText(path.join(studioPath, 'views', 'rules.js')), /Object\.entries\(TEMPLATES\)/, 'The New rule dialog does not offer every template');

    const simulation = {
        world: { objects: [{ id: 'flour', type: 'resource', properties: { quantity: -1 } }] },
        process: { tasks: [{ id: 'mix', depends_on: { all: ['missing', { any: ['mix'] }] } }] }
    };
    const run = (logic, sim = simulation) => {
        const code = fromTemplate('validateX', logic, 'Ends */ throw 1; /* the comment');
        const results = [];
        new Function('self', 'metric', `"use strict";\n${code}\nvalidateX.call(self, metric);`)(
            { simulation: sim, addResult: (result) => results.push(result) }, { id: 'custom.x', severity: 'warning', params: {} });
        return results.map((result) => `${result.status}: ${result.message}`);
    };
    assert.deepEqual(run('basic'), ['success: No problems found.']);
    assert.deepEqual(run('resource'), ['warning: Resource "flour" starts at -1, below 0.']);
    assert.deepEqual(run('timing'), ['warning: Task "mix" has no duration.']);
    assert.deepEqual(run('dependency'), ['warning: Task "mix" depends on unknown task "missing".']);
    assert.match(run('custom')[0], /^warning: .*no check yet/);
});

test('Restoring a checkpoint keeps what it replaces', async () => {
    const { ProjectStore } = await studioModule('project-store.js');
    const { MemoryDirectory } = await studioModule('directories.js');
    let id = 0;
    const store = new ProjectStore({ env: { crypto: { randomUUID: () => `id-${++id}` } } });
    const first = JSON.stringify(baseDoc(), null, 2);
    const project = await store.create({ name: 'Checkpoints', files: { start: first }, parent: new MemoryDirectory('work') });
    const checkpoint = await store.checkpoint('Before the change');
    project.files.start = first.replace('Actor A', 'Actor B');
    await store.save();
    const files = await store.restoreCheckpoint(checkpoint.id);
    assert.equal(files.start, first);
    const kept = store.current.checkpoints.find((entry) => entry.label === 'Before checkpoint restore');
    assert.match((await store.readCheckpoint(kept.id)).start, /Actor B/);
    assert.match(readText(path.join(studioPath, 'views', 'project-dialogs.js')), /store\.restoreCheckpoint\(/);
});

test('Nothing in a project is trusted until the person says so', async () => {
    const { ProjectStore } = await studioModule('project-store.js');
    const { MemoryDirectory } = await studioModule('directories.js');
    let id = 0;
    const asked = [];
    const store = new ProjectStore({ env: { crypto: { randomUUID: () => `id-${++id}` } }, trust: async (project) => { asked.push(project); return false; } });
    const made = await store.create({ name: 'Someone else’s', files: { start: JSON.stringify(baseDoc()) }, parent: new MemoryDirectory('work'), trusted: false, open: false });
    assert.equal(await store.openFolder(made.dir), null, 'A project opened although trust was refused');
    assert.equal(asked.length, 1);
    assert.equal(store.current, null);
    assert.equal(store.isTrusted(made.id), false);
});
