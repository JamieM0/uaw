'use strict';

// CLI runs in these tests trust their own fixture projects. Remembered trust
// goes to a throwaway file so the developer's real trust list is untouched.
process.env.WORKSPEC_TRUST_FILE = process.env.WORKSPEC_TRUST_FILE || require('path').join(require('os').tmpdir(), `workspec-test-trust-${process.pid}.json`);
process.env.WORKSPEC_TRUST = '1';

const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const packageRoot = path.resolve(__dirname, '..');
const repoRoot = path.resolve(packageRoot, '..', '..');
const cliPath = path.join(packageRoot, 'bin', 'workspec.js');

// The schema versions before 2.2. A check that does not need 2.2 project
// sources runs for both: only 2.0 requires simulation.config.
const EARLIER_SCHEMA_VERSIONS = ['2.0', '2.1'];

function baseDoc(schemaVersion = '2.1') {
    return {
        simulation: {
            schema_version: schemaVersion,
            meta: { title: 't', description: 'd', domain: 'x' },
            config: {
                time_unit: 'minutes',
                start_time: '08:00',
                end_time: '18:00',
                currency: 'USD',
                locale: 'en-US',
                timezone: 'UTC'
            },
            world: { objects: [] },
            process: { tasks: [] }
        }
    };
}

function hasMetric(problems, metricId) {
    return problems.some((problem) => problem && problem.metric_id === metricId);
}

function getMetric(problems, metricId) {
    return problems.find((problem) => problem && problem.metric_id === metricId) || null;
}

function createFixtureDir() {
    return fs.mkdtempSync(path.join(os.tmpdir(), 'workspec-test-'));
}

function writeJson(filePath, value) {
    fs.writeFileSync(filePath, JSON.stringify(value, null, 2), 'utf8');
}

function runCli(args, options = {}) {
    return spawnSync(process.execPath, [cliPath, ...args], {
        encoding: 'utf8',
        ...options
    });
}

module.exports = {
    EARLIER_SCHEMA_VERSIONS,
    baseDoc,
    cliPath,
    createFixtureDir,
    getMetric,
    hasMetric,
    packageRoot,
    repoRoot,
    runCli,
    writeJson
};
