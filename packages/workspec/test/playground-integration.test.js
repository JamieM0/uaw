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

const { repoRoot } = require('./helpers.js');

const packageValidatorPath = path.join(repoRoot, 'packages', 'workspec', 'workspec-validator.js');
const packageRuntimePath = path.join(repoRoot, 'packages', 'workspec', 'workspec-runtime.js');
const packageMigratorPath = path.join(repoRoot, 'packages', 'workspec', 'workspec-migrate-v1-to-v2.js');
const webValidatorPath = path.join(repoRoot, 'web', 'packages', 'workspec', 'workspec-validator.js');
const webRuntimePath = path.join(repoRoot, 'web', 'packages', 'workspec', 'workspec-runtime.js');
const webMigratorPath = path.join(repoRoot, 'web', 'packages', 'workspec', 'workspec-migrate-v1-to-v2.js');
const playgroundHtmlPath = path.join(repoRoot, 'web', 'playground.html');
const migrateCliPath = path.join(repoRoot, 'web', 'scripts', 'workspec-migrate.js');
const studioTaskEditorPath = path.join(repoRoot, 'web', 'assets', 'js', 'playground', 'playground-objects.js');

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

test('Studio task editing preserves WorkSpec 2.1 JSON-only structures', () => {
    const source = readText(studioTaskEditorPath);
    assert.match(source, /\.\.\.\(existingTask \|\| \{\}\)/, 'Task save must retain task-level when/requires/timing/reservations');
    assert.match(source, /dataset\.originalInteraction = JSON\.stringify\(interaction\)/, 'Interaction JSON is not captured for lossless editing');
    assert.match(source, /dataset\.preserveJson === 'true'/, 'Advanced interactions are not preserved on save');
    assert.match(source, /interaction\.at !== undefined \|\| interaction\.when !== undefined/, 'at/when interactions are not classified as JSON-preserved structures');
});

test('Studio preserves compact expression interactions and dynamic actor bindings', () => {
    const runtime = require(packageRuntimePath);
    const sandbox = {
        window: { WorkSpecRuntime: runtime },
        document: { addEventListener() {} },
        console
    };
    vm.createContext(sandbox);
    vm.runInContext(readText(studioTaskEditorPath), sandbox, { filename: studioTaskEditorPath });

    assert.equal(typeof sandbox.interactionNeedsJsonPreservation, 'function');
    assert.equal(sandbox.interactionNeedsJsonPreservation({
        target_id: '@selected_file.id',
        property_changes: { quantity: { delta: { '+': ['@batch.amount', 1] } } }
    }), true);
    assert.equal(sandbox.interactionNeedsJsonPreservation({
        target_id: 'item',
        description: 'Retain this valid unrepresented field.',
        property_changes: { quantity: { delta: -1 } }
    }), true);
    assert.equal(sandbox.interactionNeedsJsonPreservation({
        action: 'create',
        object: { id: 'created', type: 'resource', name: 'Created', properties: { custom_value: 1 } }
    }), true);

    const source = readText(studioTaskEditorPath);
    assert.match(source, /dataset\.originalActorId = JSON\.stringify\(task\.actor_id\)/);
    assert.match(source, /actor_id: preserveActorJson \? JSON\.parse\(actorSelect\.dataset\.originalActorId\) : actorId/);
});

const studioScript = (name) => path.join(repoRoot, 'web', 'assets', 'js', 'playground', name);

test('Studio has one sanitizeHTML and it is safe inside attributes', () => {
    // Studio scripts share one global scope: a second declaration in any of
    // them silently replaces the first.
    const scripts = [...readText(playgroundHtmlPath).matchAll(/<script[^>]* src="(\/assets\/js\/[^"?]+)/g)]
        .map((match) => path.join(repoRoot, 'web', match[1]));
    const declaring = scripts.filter((file) => /function sanitizeHTML\s*\(/.test(readText(file)));
    assert.deepEqual(declaring.map((file) => path.basename(file)), ['html-sanitizer.js']);

    const sandbox = {};
    vm.createContext(sandbox);
    vm.runInContext(readText(declaring[0]), sandbox);
    assert.equal(sandbox.sanitizeHTML(0), '0');
    assert.equal(sandbox.sanitizeHTML(null), '');
    assert.equal(sandbox.sanitizeHTML('a" onerror=\'x\'<b>'), 'a&quot; onerror=&#039;x&#039;&lt;b&gt;');
});

test('New rule templates cover every dialog option and report real problems', () => {
    const sandbox = { window: { addEventListener() {} }, console };
    vm.createContext(sandbox);
    vm.runInContext(readText(studioScript('playground-metrics-editor.js')), sandbox);
    const select = readText(playgroundHtmlPath).match(/<select id="metric-validation-logic">([\s\S]*?)<\/select>/)[1];
    const options = [...select.matchAll(/value="([^"]+)"/g)].map((match) => match[1]);
    assert.deepEqual(vm.runInContext('Object.keys(RULE_TEMPLATE_BODIES)', sandbox).join(), options.join());

    const simulation = {
        world: { objects: [{ id: 'flour', type: 'resource', properties: { quantity: -1 } }] },
        process: { tasks: [{ id: 'mix', depends_on: { all: ['missing', { any: ['mix'] }] } }] }
    };
    const run = (logic, sim = simulation) => {
        const code = sandbox.generateValidatorFunctionFromTemplate('validateX', logic, 'Ends */ throw 1; /* the comment');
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

test('Studio wires the New rule dialog and checkpoint restore', () => {
    const rules = readText(studioScript('playground-metrics-editor.js'));
    assert.match(rules.match(/function setupMetricsMode\(\) \{[\s\S]*?\n\}/)[0], /setupAddMetricModal\(\)/);
    const html = readText(playgroundHtmlPath);
    for (const id of ['add-metric-btn', 'metric-cancel-btn', 'metric-add-btn']) {
        assert.ok(html.includes(`id="${id}"`) && rules.includes(`'${id}'`), `${id} is not wired`);
    }
    assert.match(readText(studioScript('playground-shell-v2.js')), /projectStore\.restoreCheckpoint\(/);
});
