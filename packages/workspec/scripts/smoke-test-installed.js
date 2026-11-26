#!/usr/bin/env node
'use strict';

// Smoke-test an installed copy of the published package (for example
// node_modules/workspec after `npm install workspec-x.y.z.tgz`). It checks the
// files the package must ship and runs each CLI command once, so a file left
// out of package.json "files" fails CI instead of publishing.
//
// Usage: node smoke-test-installed.js <installed package directory>

const assert = require('assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const packageDirectory = path.resolve(process.argv[2] || '');
assert.ok(process.argv[2], 'Pass the installed package directory, for example node_modules/workspec.');
const metadata = JSON.parse(fs.readFileSync(path.join(packageDirectory, 'package.json'), 'utf8'));

// Every file the package entry points need must be present.
for (const relative of [metadata.main, metadata.types, 'custom-validation-worker.js', 'custom-validation-runner.js', 'v2.2.schema.json']) {
    assert.ok(fs.existsSync(path.join(packageDirectory, relative)), `Installed package is missing ${relative}.`);
}

// The library entry point loads and exposes the documented API.
const workspec = require(packageDirectory);
for (const name of ['validate', 'validateProject', 'migrate', 'runCustomValidation', 'resolveWorldStateAtTime', 'renderProjectToSvg']) {
    assert.equal(typeof workspec[name], 'function', `index.js does not export ${name}.`);
}
for (const name of ['runProject', 'snapshotRunAt', 'runConstraintsOnResult']) {
    assert.equal(typeof workspec.runtime?.[name], 'function', `index.js runtime does not export ${name}.`);
}

const cli = path.join(packageDirectory, metadata.bin.workspec);
const project = fs.mkdtempSync(path.join(os.tmpdir(), 'workspec-smoke-'));
const start = path.join(project, 'start.workspec.json');
fs.writeFileSync(start, JSON.stringify({
    simulation: {
        schema_version: '2.2',
        meta: { title: 'Smoke test', description: 'Installed package smoke test', domain: 'qa' },
        config: { time_unit: 'minutes', start_time: '09:00', end_time: '10:00' },
        world: {
            layout: { locations: [{ id: 'room', name: 'Room' }] },
            objects: [
                { id: 'worker', type: 'actor', name: 'Worker', location: 'room', properties: { state: 'available' } },
                { id: 'stock', type: 'resource', name: 'Stock', location: 'room', properties: { quantity: 3 } }
            ]
        },
        process: { tasks: [{ id: 'use_stock', actor_id: 'worker', start: '09:00', duration: 10 }] }
    }
}, null, 2));
fs.writeFileSync(path.join(project, 'changes.workspec.js'), "console.log('changes loaded');\nWorkSpec.task('use_stock').onComplete(() => change('stock', 'quantity', -1));\n");
fs.writeFileSync(path.join(project, 'constraints.workspec.js'), "WorkSpec.constraint('stock.non_negative', (ctx) => ctx.get('stock', 'quantity') < 0 ? 'Stock went negative.' : null);\n");
fs.writeFileSync(path.join(project, 'custom.js'), 'function validateAlwaysPasses() { return []; }\n');

const env = { ...process.env, WORKSPEC_TRUST: '1', WORKSPEC_TRUST_FILE: path.join(project, 'trust.json') };
const run = (args) => spawnSync(process.execPath, [cli, ...args], { encoding: 'utf8', env, cwd: project });

const version = run(['--version']);
assert.equal(version.stdout.trim(), metadata.version);

const validation = run(['validate', start, '--json']);
assert.equal(validation.status, 0, validation.stderr);
assert.equal(JSON.parse(validation.stdout).validation.mode, 'project');

const snapshot = run(['snapshot', start, '--time', '09:10', '--json']);
assert.equal(snapshot.status, 0, snapshot.stderr);
assert.equal(JSON.parse(snapshot.stdout).state.objects.stock.properties.quantity, 2, 'Changes did not run in the installed package.');

const constraints = run(['constraints', start, '--json']);
assert.equal(constraints.status, 0, constraints.stderr);
assert.deepEqual(JSON.parse(constraints.stdout).violations, []);

const render = run(['render', start, '--time', '09:10', '--json']);
assert.equal(render.status, 0, render.stderr);
assert.match(JSON.parse(render.stdout).svg, /^<svg/);

const custom = run(['validate', start, '--custom', path.join(project, 'custom.js'), '--json']);
assert.equal(custom.status, 0, custom.stderr);

process.stdout.write(`✓ Installed workspec ${metadata.version} passed the smoke test\n`);
