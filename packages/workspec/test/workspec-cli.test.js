'use strict';

// CLI runs in these tests trust their own fixture projects. Remembered trust
// goes to a throwaway file so the developer's real trust list is untouched.
process.env.WORKSPEC_TRUST_FILE = process.env.WORKSPEC_TRUST_FILE || require('path').join(require('os').tmpdir(), `workspec-test-trust-${process.pid}.json`);
process.env.WORKSPEC_TRUST = '1';

const test = require('node:test');
const assert = require('assert/strict');
const fs = require('fs');
const path = require('path');

const cli = require('../bin/workspec.js');
const { EARLIER_SCHEMA_VERSIONS, baseDoc, createFixtureDir, runCli, writeJson } = require('./helpers.js');

test('CLI exports stay import-safe and parse arguments consistently', () => {
    const parsed = cli.parseArgs(['validate', '--json', '--yes', 'sample.workspec.json']);
    assert.equal(parsed.command, 'validate');
    assert.deepEqual(parsed.positionals, ['sample.workspec.json']);
    assert.equal(parsed.flags.json, true);
    assert.equal(parsed.flags.yes, true);
});

// The custom-validation checks run for 2.0 and for 2.1 documents.
EARLIER_SCHEMA_VERSIONS.forEach((schemaVersion) => test(`CLI custom validation supports explicit metrics catalogs (schema ${schemaVersion})`, () => {
    const fixtureDir = createFixtureDir();
    const docPath = path.join(fixtureDir, 'sample.workspec.json');
    const customPath = path.join(fixtureDir, 'simulation-validator-custom.js');
    const catalogPath = path.join(fixtureDir, 'metrics-catalog-custom.json');

    const doc = baseDoc(schemaVersion);
    doc.simulation.world.objects = [
        { id: 'a', type: 'actor', name: 'A', properties: { state: 'idle' } }
    ];

    writeJson(docPath, doc);
    fs.writeFileSync(customPath, [
        'function validateMinimumTaskCount(metric) {',
        '    const tasks = this.simulation.process?.tasks || [];',
        '    const minCount = metric.params?.min_count ?? 1;',
        '    if (tasks.length < minCount) {',
        '        this.addResult({',
        '            metricId: metric.id,',
        "            status: 'error',",
        "            message: `Expected at least ${minCount} task(s), found ${tasks.length}.`",
        '        });',
        '    }',
        '}',
        ''
    ].join('\n'), 'utf8');
    writeJson(catalogPath, [
        {
            id: 'custom.minimum_task_count',
            function: 'validateMinimumTaskCount',
            params: { min_count: 1 },
            validation_type: 'computational'
        }
    ]);

    const result = runCli([
        'validate',
        '-custom',
        customPath,
        '--custom-catalog',
        catalogPath,
        docPath,
        '--json',
        '-y'
    ]);

    assert.equal(result.status, 1);
    assert.equal(JSON.parse(result.stdout).problems.some((problem) => problem.metric_id === 'custom.minimum_task_count'), true);
}));

EARLIER_SCHEMA_VERSIONS.forEach((schemaVersion) => test(`CLI auto-discovers validate* custom functions without a catalog (schema ${schemaVersion})`, () => {
    const fixtureDir = createFixtureDir();
    const docPath = path.join(fixtureDir, 'sample.workspec.json');
    const customPath = path.join(fixtureDir, 'custom-validator.js');

    const doc = baseDoc(schemaVersion);
    doc.simulation.world.objects = [
        { id: 'a', type: 'actor', name: 'A', properties: { state: 'idle' } }
    ];
    doc.simulation.process.tasks = [
        { id: 't1', actor_id: 'a', start: '09:00', duration: 30 }
    ];

    writeJson(docPath, doc);
    fs.writeFileSync(customPath, [
        'function validateTaskLimit(metric) {',
        '    const tasks = this.simulation.process?.tasks || [];',
        '    if (tasks.length > 0) {',
        '        this.addResult({',
        '            metricId: metric.id,',
        "            status: 'warning',",
        "            message: 'This is an expected custom warning.'",
        '        });',
        '    }',
        '}',
        ''
    ].join('\n'), 'utf8');

    const result = runCli([
        'validate',
        '--custom',
        customPath,
        docPath,
        '--json',
        '-y'
    ]);

    assert.equal(result.status, 0);
    assert.equal(JSON.parse(result.stdout).problems.some((problem) => problem.metric_id === 'custom.task_limit' && problem.severity === 'warning'), true);
}));

EARLIER_SCHEMA_VERSIONS.forEach((schemaVersion) => test(`CLI accepts exported constraint arrays for custom validation (schema ${schemaVersion})`, () => {
    const fixtureDir = createFixtureDir();
    const docPath = path.join(fixtureDir, 'sample.workspec.json');
    const customPath = path.join(fixtureDir, 'constraint-validator.js');

    const doc = baseDoc(schemaVersion);
    doc.simulation.world.objects = [
        { id: 'a', type: 'actor', name: 'A', properties: { state: 'idle' } }
    ];
    doc.simulation.process.tasks = [
        { id: 't1', actor_id: 'a', start: '09:00', duration: 30 }
    ];
    doc.simulation.config.timezone = 'America/New_York';

    writeJson(docPath, doc);
    fs.writeFileSync(customPath, [
        'module.exports = {',
        '  constraints: [',
        '    function requireUtcTimezone(documentValue, helpers) {',
        '      const timezone = helpers.simulation?.config?.timezone;',
        '      if (timezone !== "UTC") {',
        '        return {',
        '          metric_id: "custom.constraint.utc_timezone",',
        '          severity: "error",',
        '          title: "Timezone Constraint",',
        '          detail: `Expected timezone UTC, received ${timezone}.`,',
        '          instance: "/simulation/config/timezone"',
        '        };',
        '      }',
        '      return [];',
        '    }',
        '  ]',
        '};',
        ''
    ].join('\n'), 'utf8');

    const result = runCli([
        'validate',
        '--custom',
        customPath,
        docPath,
        '--json',
        '-y'
    ]);

    assert.equal(result.status, 1);
    assert.equal(JSON.parse(result.stdout).problems.some((problem) => problem.metric_id === 'custom.constraint.utc_timezone' && problem.severity === 'error'), true);
}));

EARLIER_SCHEMA_VERSIONS.forEach((schemaVersion) => test(`CLI isolates malicious validators that call process.exit (schema ${schemaVersion})`, () => {
    const fixtureDir = createFixtureDir();
    const docPath = path.join(fixtureDir, 'sample.workspec.json');
    const customPath = path.join(fixtureDir, 'malicious-exit.js');

    writeJson(docPath, baseDoc(schemaVersion));
    fs.writeFileSync(customPath, [
        'function validateEvil(metric) {',
        '    process.exit(42);',
        '}',
        ''
    ].join('\n'), 'utf8');

    const result = runCli([
        'validate',
        '--custom',
        customPath,
        docPath,
        '--json',
        '-y'
    ]);

    assert.equal(result.status, 2);
    assert.equal(result.stderr.includes('Custom validation failed:'), true);
}));

EARLIER_SCHEMA_VERSIONS.forEach((schemaVersion) => test(`CLI requires explicit confirmation when custom validators run non-interactively (schema ${schemaVersion})`, () => {
    const fixtureDir = createFixtureDir();
    const docPath = path.join(fixtureDir, 'sample.workspec.json');
    const customPath = path.join(fixtureDir, 'safe-custom.js');

    writeJson(docPath, baseDoc(schemaVersion));
    fs.writeFileSync(customPath, 'function validateOk(metric) { return []; }\n', 'utf8');

    const untrustedEnv = { ...process.env, WORKSPEC_TRUST: '' };
    const result = runCli([
        'validate',
        '--custom',
        customPath,
        docPath,
        '--json'
    ], { env: untrustedEnv });

    assert.equal(result.status, 2);
    assert.equal(result.stderr.includes('add --trust to this command'), true);
}));

test('CLI asks for project trust before running Changes, and accepts --trust or WORKSPEC_TRUST', () => {
    const fixtureDir = createFixtureDir();
    const docPath = path.join(fixtureDir, 'start.workspec.json');
    const trustFile = path.join(fixtureDir, 'trust.json');
    const doc = baseDoc();
    doc.simulation.schema_version = '2.2';
    writeJson(docPath, doc);
    fs.writeFileSync(path.join(fixtureDir, 'changes.workspec.js'), '// no handlers\n', 'utf8');
    const env = { ...process.env, WORKSPEC_TRUST: '', WORKSPEC_TRUST_FILE: trustFile };

    const refused = runCli(['snapshot', docPath, '--time', '08:00', '--json'], { env });
    assert.equal(refused.status, 2);
    assert.match(refused.stderr, /is not trusted yet/);
    assert.equal(refused.stdout, '');

    const flagged = runCli(['snapshot', docPath, '--time', '08:00', '--json', '--trust'], { env });
    assert.equal(flagged.status, 0, flagged.stderr);
    assert.doesNotThrow(() => JSON.parse(flagged.stdout));

    const variable = runCli(['snapshot', docPath, '--time', '08:00', '--json'], { env: { ...env, WORKSPEC_TRUST: '1' } });
    assert.equal(variable.status, 0, variable.stderr);

    // A remembered folder runs without asking again.
    fs.writeFileSync(trustFile, JSON.stringify({ version: 1, projects: [fs.realpathSync(fixtureDir)] }), 'utf8');
    const remembered = runCli(['snapshot', docPath, '--time', '08:00', '--json'], { env });
    assert.equal(remembered.status, 0, remembered.stderr);

    // A document with no executable sources needs no trust.
    const plainDir = createFixtureDir();
    const plainPath = path.join(plainDir, 'start.workspec.json');
    writeJson(plainPath, doc);
    const plain = runCli(['snapshot', plainPath, '--time', '08:00', '--json'], { env });
    assert.equal(plain.status, 0, plain.stderr);
});

test('CLI constraints command fails when no Constraints source exists', () => {
    const fixtureDir = createFixtureDir();
    const docPath = path.join(fixtureDir, 'start.workspec.json');
    const doc = baseDoc();
    doc.simulation.schema_version = '2.2';
    writeJson(docPath, doc);
    const result = runCli(['constraints', docPath, '--json']);
    assert.equal(result.status, 2);
    assert.match(result.stderr, /No Constraints source found/);
});

EARLIER_SCHEMA_VERSIONS.forEach((schemaVersion) => test(`CLI rejects custom catalogs that name non-validate functions (schema ${schemaVersion})`, () => {
    const fixtureDir = createFixtureDir();
    const docPath = path.join(fixtureDir, 'sample.workspec.json');
    const customPath = path.join(fixtureDir, 'catalog-function-name.js');
    const catalogPath = path.join(fixtureDir, 'metrics-catalog-custom.json');

    writeJson(docPath, baseDoc(schemaVersion));
    fs.writeFileSync(customPath, [
        'function anythingGoes(metric) {',
        '    return [];',
        '}',
        ''
    ].join('\n'), 'utf8');
    writeJson(catalogPath, [
        {
            id: 'custom.bad_function_name',
            function: 'anythingGoes',
            params: {}
        }
    ]);

    const result = runCli([
        'validate',
        '--custom',
        customPath,
        '--custom-catalog',
        catalogPath,
        docPath,
        '--json',
        '-y'
    ]);

    assert.equal(result.status, 1);
    assert.equal(JSON.parse(result.stdout).problems.some((problem) => {
        return problem.metric_id === 'custom.bad_function_name'
            && problem.detail.includes('Invalid custom validation function name');
    }), true);
}));

EARLIER_SCHEMA_VERSIONS.forEach((schemaVersion) => test(`CLI blocks relative path traversal for custom validator inputs (schema ${schemaVersion})`, () => {
    const fixtureDir = createFixtureDir();
    const subdir = path.join(fixtureDir, 'sandbox');
    const docPath = path.join(subdir, 'sample.workspec.json');
    const customPath = path.join(fixtureDir, 'outside-custom.js');
    const catalogPath = path.join(fixtureDir, 'outside-catalog.json');

    fs.mkdirSync(subdir);
    writeJson(docPath, baseDoc(schemaVersion));
    fs.writeFileSync(customPath, 'function validateAllowed() { return []; }\n', 'utf8');
    fs.writeFileSync(catalogPath, '[]\n', 'utf8');

    const customResult = runCli([
        'validate',
        '--custom',
        '../outside-custom.js',
        'sample.workspec.json',
        '--json',
        '-y'
    ], {
        cwd: subdir
    });
    assert.equal(customResult.status, 2);
    assert.equal(customResult.stderr.includes('path traversal segments'), true);

    const catalogResult = runCli([
        'validate',
        '--custom',
        customPath,
        '--custom-catalog',
        '../outside-catalog.json',
        docPath,
        '--json',
        '-y'
    ], {
        cwd: subdir
    });
    assert.equal(catalogResult.status, 2);
    assert.equal(catalogResult.stderr.includes('path traversal segments'), true);
}));

test('CLI keeps --json stdout parseable when project code logs, and reports malformed projects without crashing', () => {
    const fixtureDir = createFixtureDir();
    const docPath = path.join(fixtureDir, 'start.workspec.json');
    const doc = baseDoc();
    doc.simulation.schema_version = '2.2';
    doc.simulation.world = { layout: { locations: [{ id: 'room', name: 'Room' }] }, objects: [{ id: 'worker', type: 'actor', name: 'Worker', location: 'room', properties: { state: 'available' } }] };
    doc.simulation.process = { tasks: [{ id: 'work', actor_id: 'worker', start: '08:00', duration: 5 }] };
    writeJson(docPath, doc);
    fs.writeFileSync(path.join(fixtureDir, 'changes.workspec.js'), "console.log('noisy');\nWorkSpec.task('work').onComplete(() => {});\n", 'utf8');

    const logged = runCli(['snapshot', docPath, '--time', '08:05', '--json']);
    assert.equal(logged.status, 0, logged.stderr);
    assert.doesNotThrow(() => JSON.parse(logged.stdout));
    assert.match(logged.stderr, /noisy/);

    const malformed = baseDoc();
    malformed.simulation.schema_version = '2.2';
    malformed.simulation.process = { tasks: 'x' };
    writeJson(docPath, malformed);
    for (const args of [['snapshot', docPath, '--time', '08:00', '--json'], ['validate', docPath, '--time', '08:00', '--json']]) {
        const result = runCli(args);
        assert.equal(result.status, 1, `${args[0]}: ${result.stderr}`);
        const output = JSON.parse(result.stdout);
        assert.ok(output.problems.some((problem) => problem.metric_id === 'schema.integrity.invalid_process_tasks'), args[0]);
    }

    fs.writeFileSync(path.join(fixtureDir, 'changes.workspec.js'), 'WorkSpec.task(', 'utf8');
    writeJson(docPath, doc);
    const broken = runCli(['snapshot', docPath, '--time', '08:05', '--json']);
    assert.equal(broken.status, 1);
    assert.ok(JSON.parse(broken.stdout).problems.some((problem) => problem.metric_id === 'changes.compile.failed'));
});
