'use strict';

// Shared by test/runtime-state-sharing.test.js and
// scripts/compare-runtime-with-baseline.js. Runs one runtime build over a set
// of projects and reduces everything a caller can see to strings, so two
// builds can be compared with a plain equality check.

const fs = require('fs');
const path = require('path');

const packageRoot = path.resolve(__dirname, '..');
const repoRoot = path.resolve(packageRoot, '..', '..');
const runtimePath = path.join(packageRoot, 'workspec-runtime.js');
const projectValidatorPath = path.join(packageRoot, 'workspec-project-validator.js');
const SHARED_STATE_CHECKS_OFF = 'const SHARED_STATE_CHECKS = false;';

// Evaluates runtime source without replacing the module that require() gives
// everyone else, and without leaving a different build on globalThis.
function loadRuntimeFromSource(source) {
    const hadGlobal = Object.prototype.hasOwnProperty.call(globalThis, 'WorkSpecRuntime');
    const previousGlobal = globalThis.WorkSpecRuntime;
    const moduleValue = { exports: {} };
    try {
        new Function('module', 'exports', source)(moduleValue, moduleValue.exports); // eslint-disable-line no-new-func
    } finally {
        if (hadGlobal) globalThis.WorkSpecRuntime = previousGlobal;
        else delete globalThis.WorkSpecRuntime;
    }
    return moduleValue.exports;
}

function currentRuntimeSource() {
    return fs.readFileSync(runtimePath, 'utf8');
}

// The current runtime with every shared state value deep-frozen, so that a
// change to a value that recorded history also holds throws a TypeError.
function loadCheckedRuntime() {
    const source = currentRuntimeSource();
    if (source.split(SHARED_STATE_CHECKS_OFF).length !== 2) {
        throw new Error(`workspec-runtime.js must contain '${SHARED_STATE_CHECKS_OFF}' exactly once.`);
    }
    return loadRuntimeFromSource(source.replace(SHARED_STATE_CHECKS_OFF, 'const SHARED_STATE_CHECKS = true;'));
}

// validateProject bound to the given runtime build.
function projectValidatorFor(runtime) {
    const root = { WorkSpecValidator: require(path.join(packageRoot, 'workspec-validator.js')), WorkSpecRuntime: runtime };
    new Function('globalThis', 'module', fs.readFileSync(projectValidatorPath, 'utf8'))(root, undefined); // eslint-disable-line no-new-func
    return root.WorkSpecProjectValidator.validateProject;
}

function comparisonProjects() {
    const projects = [];
    const library = JSON.parse(fs.readFileSync(path.join(repoRoot, 'web', 'assets', 'static', 'simulation-library.json'), 'utf8')).simulations;
    library.forEach((entry) => projects.push({
        name: `template: ${entry.name}`,
        timed: true,
        startingState: { simulation: entry.simulation },
        changes: entry.changes || '',
        generator: entry.generator || '',
        constraints: entry.constraints || '',
        options: { seed: 1 }
    }));
    const dogfood = path.join(packageRoot, 'dogfood', 'steam-sterilisation');
    const read = (name) => fs.readFileSync(path.join(dogfood, name), 'utf8');
    projects.push({
        name: 'dogfood: steam-sterilisation',
        timed: true,
        startingState: JSON.parse(read('start.workspec.json')),
        changes: read('changes.workspec.js'),
        generator: read('generator.workspec.js'),
        constraints: read('constraints.workspec.js'),
        options: { seed: 1 }
    });
    require(path.join(packageRoot, 'reliability', '2.2', 'authoritative-run-goldens.js')).forEach((golden) => projects.push({
        name: `golden: ${golden.id}`,
        startingState: golden.startingState,
        changes: golden.changes || '',
        generator: golden.generator || '',
        constraints: golden.constraints || '',
        options: golden.options || {}
    }));
    require('./runtime-state-fixtures.js').forEach((fixture) => projects.push({
        changes: '', generator: '', constraints: '', options: {}, ...fixture, name: `fixture: ${fixture.name}`
    }));
    return projects;
}

// A string form of a run state as it is held in memory. Unlike JSON it keeps
// Map and Set entries in order, keys whose value is undefined, and non-finite
// numbers, so two states print the same only if they are built the same.
function describeInMemory(value) {
    if (value === undefined) return 'undefined';
    if (typeof value === 'number') return Object.is(value, -0) ? '-0' : String(value);
    if (value === null || typeof value !== 'object') return JSON.stringify(value);
    if (value instanceof Map) return `Map{${[...value].map(([key, entry]) => `${describeInMemory(key)}=>${describeInMemory(entry)}`).join(',')}}`;
    if (value instanceof Set) return `Set{${[...value].map(describeInMemory).join(',')}}`;
    if (Array.isArray(value)) return `[${value.map(describeInMemory).join(',')}]`;
    return `{${Object.keys(value).map((key) => `${JSON.stringify(key)}:${describeInMemory(value[key])}`).join(',')}}`;
}

function attempt(action) {
    try { return action(); } catch (error) { return `threw ${error && error.name}: ${error && error.message}`; }
}

function observeRun(runtime, project, options) {
    const observed = {};
    let run;
    try {
        run = runtime.runProject(JSON.parse(JSON.stringify(project.startingState)), project.changes, project.generator, options);
    } catch (error) {
        return { observed: { run: `threw ${error && error.name}: ${error && error.message}` }, run: null };
    }
    observed.problems = JSON.stringify(run.problems);
    observed.resolvedThrough = String(run.resolvedThrough);
    observed.processedWorkUnits = String(run.processedWorkUnits);
    observed.complete = String(run.complete);
    observed.timings = JSON.stringify([...run.timings]);
    observed.historyTimes = JSON.stringify(run.history.map((entry) => String(entry.time)));
    const times = [...new Set(run.history.map((entry) => entry.time))];
    if (run.history.length && Number.isFinite(run.history[0].time)) times.unshift(run.history[0].time - 1);
    observed.snapshots = times.map((time) => attempt(() => JSON.stringify(runtime.snapshotRunAt(run, time)))).join('\n');
    observed.finalState = attempt(() => JSON.stringify(runtime.serialiseState(run)));
    observed.constraints = project.constraints
        ? attempt(() => JSON.stringify(runtime.runConstraintsOnResult(run, project.constraints)))
        : '';
    // Last, so it also shows anything the calls above changed in the run.
    observed.inMemory = describeInMemory({ state: run.state, history: run.history, initialState: run.initialState });
    return { observed, run };
}

// Everything observable about one project: the run to its natural end, a run
// stopped part of the way through, and a run that exhausts its work budget
// (which takes the path that rolls a step back).
function observeProject(runtime, project) {
    const base = project.options || {};
    const full = observeRun(runtime, project, base);
    const result = { full: full.observed };
    if (!full.run) return result;
    const finiteTimes = full.run.history.map((entry) => entry.time).filter(Number.isFinite);
    if (base.until === undefined && finiteTimes.length > 2) {
        result.bounded = observeRun(runtime, project, { ...base, until: finiteTimes[Math.floor(finiteTimes.length / 2)] }).observed;
    }
    if (base.maxEvents === undefined && full.run.processedWorkUnits > 3) {
        result.budget = observeRun(runtime, project, { ...base, maxEvents: Math.floor(full.run.processedWorkUnits * 0.6) }).observed;
    }
    return result;
}

// Returns a list of 'run/aspect' names in which the two observations differ.
function differences(left, right) {
    const found = [];
    new Set([...Object.keys(left), ...Object.keys(right)]).forEach((runName) => {
        const a = left[runName] || {}; const b = right[runName] || {};
        new Set([...Object.keys(a), ...Object.keys(b)]).forEach((aspect) => {
            if (a[aspect] !== b[aspect]) found.push(`${runName}/${aspect}`);
        });
    });
    return found;
}

module.exports = {
    comparisonProjects,
    currentRuntimeSource,
    describeInMemory,
    differences,
    loadCheckedRuntime,
    loadRuntimeFromSource,
    observeProject,
    packageRoot,
    projectValidatorFor,
    repoRoot,
    runtimePath
};
