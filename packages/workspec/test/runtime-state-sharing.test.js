'use strict';

// Run states share the values that a step did not change (see "Run states
// share what did not change" in workspec-runtime.js). These tests check that
// the sharing cannot be seen from outside: nothing recorded in history or
// handed out in a snapshot changes afterwards.
//
// To compare the runtime with an earlier build of itself, run
// scripts/compare-runtime-with-baseline.js.

const test = require('node:test');
const assert = require('assert/strict');

const runtime = require('../workspec-runtime.js');
const comparison = require('./runtime-comparison.js');

const projects = comparison.comparisonProjects();

test('the comparison covers the templates, the dogfood project, the goldens and the fixtures', () => {
    const count = (prefix) => projects.filter((project) => project.name.startsWith(prefix)).length;
    assert.ok(count('template: ') >= 7);
    assert.equal(count('dogfood: '), 1);
    assert.ok(count('golden: ') >= 6);
    assert.ok(count('fixture: ') >= 9);
    assert.equal(new Set(projects.map((project) => project.name)).size, projects.length);
});

// The checked build deep-freezes every value that more than one state can
// reach. A step that changed such a value in place would throw there, and the
// run would stop with different results.
test('runs are the same when every shared state value is frozen', () => {
    const checked = comparison.loadCheckedRuntime();
    projects.forEach((project) => {
        const expected = comparison.observeProject(runtime, project);
        const frozen = comparison.observeProject(checked, project);
        assert.deepEqual(comparison.differences(expected, frozen), [], project.name);
        Object.values(expected).forEach((observed) => assert.equal(observed.run, undefined, `${project.name}: ${observed.run}`));
    });
});

test('a snapshot can be changed without changing the run it came from', () => {
    const project = projects.find((candidate) => candidate.name === 'dogfood: steam-sterilisation');
    const run = runtime.runProject(project.startingState, project.changes, project.generator, project.options);
    const before = comparison.describeInMemory({ state: run.state, history: run.history, initialState: run.initialState });
    const time = run.history[Math.floor(run.history.length / 2)].time;
    const pristine = JSON.stringify(runtime.snapshotRunAt(run, time));

    const snapshot = runtime.snapshotRunAt(run, time);
    Object.values(snapshot.objects).forEach((object) => { object.properties = { changed: true }; object.location = 'changed'; });
    Object.values(snapshot.locations).forEach((location) => { location.name = 'changed'; });
    Object.values(snapshot.task_runtime).forEach((record) => { record.assignment_history = ['changed']; });
    snapshot.reservations.push({ changed: true });
    const final = runtime.serialiseState(run);
    Object.values(final.objects).forEach((object) => { object.properties = { changed: true }; });

    assert.equal(JSON.stringify(runtime.snapshotRunAt(run, time)), pristine);
    assert.equal(comparison.describeInMemory({ state: run.state, history: run.history, initialState: run.initialState }), before);
});

test('history entries share the objects that did not change between them', () => {
    const project = projects.find((candidate) => candidate.name === 'dogfood: steam-sterilisation');
    const { history } = runtime.runProject(project.startingState, project.changes, project.generator, project.options);
    assert.ok(history.length > 100);
    let shared = 0; let total = 0;
    for (let index = 1; index < history.length; index += 1) {
        history[index].state.objects.forEach((object, id) => {
            total += 1;
            if (history[index - 1].state.objects.get(id) === object) shared += 1;
        });
    }
    // A step changes a few objects at most; before sharing, this was 0.
    assert.ok(shared / total > 0.8, `only ${shared} of ${total} objects were shared between consecutive history entries`);
});
