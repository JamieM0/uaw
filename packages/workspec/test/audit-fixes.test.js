'use strict';

// Regression tests for the defects fixed in WorkSpec 1.3.0.

const test = require('node:test');
const assert = require('assert/strict');

const runtime = require('../workspec-runtime.js');
const validator = require('../workspec-validator.js');
const projectValidator = require('../workspec-project-validator.js');

function project(config = {}, tasks = [], objects = []) {
    return {
        simulation: {
            schema_version: '2.2',
            meta: { title: 'Fixes', description: 'Regression fixtures', domain: 'qa' },
            config: { start_time: '09:00', end_time: '11:00', ...config },
            world: {
                layout: { locations: [{ id: 'room', name: 'Room' }] },
                objects: [
                    { id: 'w', type: 'actor', name: 'W', location: 'room', properties: { state: 'available' } },
                    { id: 'v', type: 'actor', name: 'V', location: 'room', properties: { state: 'available' } },
                    { id: 'r', type: 'resource', name: 'R', location: 'room', properties: { quantity: 10, label: 'x' } },
                    ...objects
                ]
            },
            process: { tasks }
        }
    };
}

const statuses = (run) => runtime.serialiseState(run).task_statuses;
const hasMetric = (problems, metricId) => problems.some((problem) => problem.metric_id === metricId);

test('R1: an omitted, upper-case or padded time unit defaults to minutes and tasks run', () => {
    for (const config of [{}, { time_unit: 'MINUTES' }, { time_unit: ' Minutes ' }]) {
        const run = runtime.runProject(project(config, [{ id: 'a', actor_id: 'w', start: ' 09:00 ', duration: ' 10m ' }]), '', '', {});
        assert.equal(statuses(run).a, 'completed', JSON.stringify(config));
    }
});

test('R1: an invalid duration is reported instead of leaving the task silently pending', () => {
    const run = runtime.runProject(project({}, [{ id: 'a', actor_id: 'w', start: '09:00', duration: 'soon' }]), '', '', {});
    assert.ok(hasMetric(run.problems, 'task.integrity.invalid_duration'));
});

test('R2: tasks anchored to a start, or before an end, start on time', () => {
    const anchored = (relativeTo, minOffset, event = 'start') => project({ start_time: '08:00' }, [
        { id: 'a', actor_id: 'w', start: '09:00', duration: 10 },
        { id: 'z', actor_id: 'w', start: '08:00', duration: 1 },
        { id: 'b', actor_id: 'v', duration: 5, depends_on: ['z'], timing: [{ relation: 'offset', relative_to: relativeTo, min_offset: minOffset, event }] }
    ]);
    for (const [relativeTo, offset, event, expectedStart] of [['@a.start', '2m', 'start', 542], ['@a.end', '-3m', 'start', 547], ['@a.end', '0m', 'completion', 545], ['@a.end', '2m', 'start', 552]]) {
        const run = runtime.runProject(anchored(relativeTo, offset, event), '', '', {});
        assert.equal(statuses(run).b, 'completed', `${relativeTo} ${offset} ${event}`);
        assert.equal(run.timings.get('b').start, expectedStart, `${relativeTo} ${offset} ${event}`);
    }
    const missed = runtime.runProject(anchored('@a.start', '-5m'), '', '', {});
    assert.equal(statuses(missed).b, 'pending');
    assert.ok(hasMetric(missed.problems, 'timing.resolution.start_in_past'));
});

test('R3: restoring a temporary change keeps other tasks\' permanent changes', () => {
    const doc = project({}, [
        { id: 'a', actor_id: 'w', start: '09:00', duration: 30 },
        { id: 'c', actor_id: 'v', start: '09:10', duration: 5 }
    ]);
    const final = (changes) => runtime.serialiseState(runtime.runProject(doc, changes, '', {})).objects.r.properties;
    assert.equal(final(`WorkSpec.task('a').onStart(() => change('r', 'quantity', -3, { temporary: true }));
        WorkSpec.task('c').onStart(() => change('r', 'quantity', 5));`).quantity, 15);
    assert.equal(final(`WorkSpec.task('a').onStart(() => set('r', 'label', 'busy', { temporary: true }));
        WorkSpec.task('c').onStart(() => set('r', 'label', 'painted'));`).label, 'painted');
    assert.equal(final(`WorkSpec.task('a').onStart(() => change('r', 'quantity', -3, { temporary: true }));`).quantity, 10);
});

test('R8: a snapshot before the first event shows the pristine Starting State', () => {
    const run = runtime.runProject(project({}, [{ id: 'a', actor_id: 'w', start: '09:00', duration: 30 }]),
        "WorkSpec.task('a').onStart(() => change('r', 'quantity', -3, { temporary: true }));", '', {});
    const before = runtime.snapshotRunAt(run, 500);
    assert.equal(before.task_statuses.a, 'pending');
    assert.equal(before.objects.r.properties.quantity, 10);
    assert.equal(runtime.snapshotRunAt(run, 540).task_statuses.a, 'active');
});

test('R9: a Changes syntax error is a Problem, not an exception', () => {
    const run = runtime.runProject(project(), 'WorkSpec.task(', '', {});
    assert.ok(hasMetric(run.problems, 'changes.compile.failed'));
});

test('V2: an error is never dropped in favour of a same-message warning', () => {
    const constraints = `WorkSpec.constraint('same.message', () => [
        { severity: 'warning', message: 'Check this', objects: ['r'] },
        { severity: 'error', message: 'Check this', objects: ['w'] }
    ]);`;
    const result = projectValidator.validateProject(project({}, [{ id: 'a', actor_id: 'w', start: '09:00', duration: 5 }]), { constraintsSource: constraints });
    assert.equal(result.ok, false);
    assert.equal(result.problems.filter((problem) => problem.metric_id === 'same.message').length, 2);
});

test('V3: an any-group with a derived-start member is not a false dependency violation', () => {
    const result = validator.validate(project({}, [
        { id: 'p', actor_id: 'w', start: '09:00', duration: 30 },
        { id: 'q', actor_id: 'w', duration: 10, depends_on: ['p'] },
        { id: 'z', actor_id: 'v', start: '09:00', duration: 5, depends_on: { any: ['q', 'p'] } }
    ]));
    assert.equal(hasMetric(result.problems, 'temporal.scheduling.dependency_violation'), false);
});

test('V6: ISO durations with zero leading parts are valid; a dangling T is a warning', () => {
    for (const duration of ['PT0H30M', 'P0DT5M']) {
        assert.deepEqual(validator.validate(project({}, [{ id: 'a', actor_id: 'w', start: '09:00', duration }])).problems, [], duration);
    }
    const dangling = validator.validate(project({}, [{ id: 'a', actor_id: 'w', start: '09:00', duration: 'P1DT' }]));
    assert.equal(dangling.ok, true);
    assert.ok(dangling.problems.some((problem) => problem.severity === 'warning' && problem.metric_id === 'task.integrity.invalid_duration'));
});

test('V7: suggested starts satisfy the dependency and keep a day wrap', () => {
    const result = validator.validate(project({}, [
        { id: 'p', actor_id: 'w', start: '23:00', duration: 120 },
        { id: 'z', actor_id: 'v', start: '09:00', duration: 5, depends_on: ['p'] }
    ]));
    const violation = result.problems.find((problem) => problem.metric_id === 'temporal.scheduling.dependency_violation');
    assert.deepEqual(violation.context.suggested_start, { day: 2, time: '01:00' });
});

test('V8, V9, V10: advisory checks are warnings that say how to fix them', () => {
    const doc = project({}, [
        { id: ' a ', actor_id: 'w', start: '09:00', duration: 5 },
        { id: 'b', actor_id: 'w', start: '09:10', duration: 5, depends_on: { all: [] } }
    ]);
    doc.simulation.type_definitions = { loop_a: { extends: 'loop_b' }, loop_b: { extends: 'loop_a' }, odd: 5, unknown_parent: { extends: 'nothing' } };
    const result = validator.validate(doc);
    const advisory = result.problems.filter((problem) => ['schema.integrity.identifier_whitespace', 'object.integrity.invalid_type_definition', 'dependency.group.empty'].includes(problem.metric_id));
    assert.ok(advisory.length >= 5);
    for (const problem of advisory) {
        assert.equal(problem.severity, 'warning', problem.detail);
        assert.ok(problem.suggestions.length > 0, problem.detail);
    }
    // Project validation still treats the runtime shape check as an error.
    assert.ok(projectValidator.validateProject(doc).problems.some((problem) => problem.metric_id === 'dependency.group.empty' && problem.severity === 'error'));
});

test('V4, V5, V12: malformed or extreme input returns Problems instead of throwing', () => {
    const odd = project({}, [{ id: 'a', actor_id: 'w', start: '09:00', duration: { toString: 0 } }]);
    assert.ok(hasMetric(validator.validate(odd).problems, 'task.integrity.invalid_duration'));

    const chain = project({}, Array.from({ length: 5000 }, (_, index) => ({ id: `t${index}`, actor_id: 'w', duration: 1, ...(index ? { depends_on: [`t${index - 1}`] } : { start: '09:00' }) })));
    assert.doesNotThrow(() => validator.validate(chain));

    const dense = project({}, Array.from({ length: 120 }, (_, index) => ({ id: `t${index}`, actor_id: 'w', start: '09:00', duration: 1, depends_on: Array.from({ length: 120 }, (__, other) => `t${other}`).filter((id) => id !== `t${index}`) })));
    assert.equal(validator.validate(dense).problems.filter((problem) => problem.metric_id === 'temporal.scheduling.circular_dependency').length, 1);

    for (const bad of [{ simulation: { schema_version: '2.2', process: { tasks: 'abc' } } }, { simulation: { schema_version: '2.2', world: { objects: [null] }, process: { tasks: [null] } } }]) {
        assert.doesNotThrow(() => projectValidator.validateProject(bad));
    }
});

test('snapshots share earlier history without letting callers change the run', () => {
    const doc = project({}, [{ id: 'a', actor_id: 'w', start: '09:00', duration: 5 }]);
    const run = runtime.runProject(doc, '', '');
    const before = JSON.stringify(run.history.map((entry) => [entry.time, [...entry.state.objects]]));
    const snapshot = runtime.snapshotRunAt(run, run.resolvedThrough);
    Object.values(snapshot.objects).forEach((object) => { object.properties = { changed: true }; });
    assert.equal(JSON.stringify(run.history.map((entry) => [entry.time, [...entry.state.objects]])), before);

    // Copying is bounded by the selected state, not by the length of the run.
    const states = run.history.slice(0, -1).map((entry) => entry.state.objects);
    states.forEach((objects) => { objects[Symbol.iterator] = () => { throw new Error('an earlier state was copied'); }; });
    assert.doesNotThrow(() => runtime.snapshotRunAt(run, run.resolvedThrough));
});
