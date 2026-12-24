'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const runtime = require('../workspec-runtime.js');
const { validateProject } = require('../workspec-project-validator.js');

const project = (tasks, objects = []) => ({
    simulation: {
        schema_version: '2.2',
        meta: { title: 'Effects', description: 'A project for tests of effects.', domain: 'Test' },
        world: {
            layout: { locations: [{ id: 'store', name: 'Store', shape: { type: 'rect', x: 0, y: 0, width: 5, height: 5 } }] },
            objects: [
                { id: 'baker', type: 'actor', name: 'Baker', properties: { state: 'idle' } },
                { id: 'helper', type: 'actor', name: 'Helper', properties: { state: 'idle' } },
                { id: 'flour', type: 'resource', name: 'Flour', properties: { quantity: 10, state: 'dry' } },
                { id: 'bench', type: 'equipment', name: 'Bench', properties: { state: 'clean', capacity: 2 } },
                ...objects
            ]
        },
        process: { tasks }
    }
});
const task = (id, actor, start, duration = '30m', more = {}) => ({ id, actor_id: actor, start, duration, ...more });
const run = (tasks, changes, generator = '', options = {}) => runtime.runProject(project(tasks), changes, generator, options);
const brief = ({ time, task_id, source, phase, object_id, property, operation, value }) =>
    [time, task_id || source, phase || '', object_id, property || '', operation, value].join(' ').trim();

test('a run lists every effect that was kept, in order, with its task', () => {
    const result = run([task('mix', 'baker', '08:00'), task('wash', 'helper', '08:30')], `
        WorkSpec.task('mix')
            .onStart(() => set('baker', 'state', 'busy', { temporary: true }))
            .onComplete(() => { change('flour', 'quantity', -3); move('flour', 'store'); });
        WorkSpec.task('wash').onStart(() => { create({ id: 'foam', type: 'resource', name: 'Foam', properties: { quantity: 1 } }); })
            .onComplete(() => remove('foam'));`);
    assert.deepEqual(result.problems.filter((entry) => entry.severity === 'error'), []);
    assert.deepEqual(result.effects.map(brief), [
        '480 mix start baker state set busy',
        '510 mix completion baker state restore',
        '510 mix completion flour quantity delta -3',
        '510 mix completion flour location set store',
        '510 wash start foam  create',
        '540 wash completion foam  delete'
    ]);
    assert.equal(result.effects[0].temporary, true);
});

test('the Generator is named for what it changes, and wins over a task', () => {
    const result = run([task('mix', 'baker', '08:00', '2m')], `WorkSpec.task('mix').onComplete(() => set('flour', 'state', 'wet'));`,
        `WorkSpec.onUpdate((ctx) => { if (ctx.time === 482) ctx.set('flour', 'state', 'lost'); });`);
    assert.deepEqual(result.effects.map(brief), ['482 mix completion flour state set wet', '482 generator  flour state set lost']);
    assert.equal(runtime.causesOf(result, 'flour', 'state', 482)[0].source, 'generator');
    assert.equal('task_id' in runtime.causesOf(result, 'flour', 'state', 482)[0], false);
});

test('an effect that failed, or that the work limit undid, is not listed', () => {
    const tasks = [task('one', 'baker', '08:00'), task('two', 'helper', '08:00')];
    const failed = run(tasks, `
        WorkSpec.task('one').onComplete(() => { set('flour', 'state', 'wet'); set('bench', 'state', 'floury'); });
        WorkSpec.task('two').onComplete(() => set('flour', 'state', 'damp'));`);
    assert.equal(failed.problems.some((entry) => entry.metric_id === 'interaction.write.conflict'), true);
    assert.deepEqual(failed.effects, []);
    const full = run(tasks, `WorkSpec.task('one').onComplete(() => change('flour', 'quantity', -1));`);
    for (let maxEvents = 1; maxEvents <= full.processedWorkUnits; maxEvents += 1) {
        const limited = run(tasks, `WorkSpec.task('one').onComplete(() => change('flour', 'quantity', -1));`, '', { maxEvents });
        assert.equal(limited.effects.length, limited.state.objects.get('flour').properties.quantity === 9 ? 1 : 0);
        assert.ok(limited.effects.every((effect) => effect.time <= limited.resolvedThrough));
    }
});

test('causesOf gives what made a value what it is at a time', () => {
    const result = run([task('one', 'baker', '08:00'), task('two', 'helper', '08:00'), task('three', 'baker', '09:00')], `
        WorkSpec.task('one').onComplete(() => change('flour', 'quantity', -1));
        WorkSpec.task('two').onComplete(() => change('flour', 'quantity', -2));
        WorkSpec.task('three').onStart(() => set('baker', 'state', 'busy', { temporary: true })).onComplete(() => set('flour', 'quantity', 0));`);
    const who = (...query) => runtime.causesOf(result, ...query).map((effect) => effect.task_id);
    assert.deepEqual(who('flour', 'quantity', '08:29'), []);
    assert.deepEqual(who('flour', 'quantity', '08:30'), ['one', 'two']);
    assert.deepEqual(who('flour', 'quantity', 569), ['one', 'two']);
    assert.deepEqual(who('flour', 'quantity', 570), ['three']);
    assert.deepEqual(runtime.causesOf(result, 'baker', 'state', 570).map((effect) => effect.operation), ['restore']);
    assert.deepEqual(who('flour', undefined, 570), ['three']);
    assert.deepEqual(who('flour', undefined, 560), []);
    /* With no time, the end of the run, with a property or without one. */
    assert.deepEqual(who('flour', 'quantity'), ['three']);
    assert.deepEqual(who('flour'), ['three']);
    assert.deepEqual(who('bench'), []);
    /* A copy: a caller cannot change what the run recorded. */
    runtime.causesOf(result, 'flour', 'quantity', 570)[0].task_id = 'nobody';
    assert.deepEqual(who('flour', 'quantity', 570), ['three']);
});

test('a broken Constraint names the tasks behind the value', () => {
    const result = validateProject(project([task('mix', 'baker', '08:00')]), {
        changesSource: `WorkSpec.task('mix').onComplete(() => change('flour', 'quantity', -11));`,
        constraintsSource: `WorkSpec.constraint('flour.min', (ctx) => {
            for (const time of ctx.times()) if (ctx.getAt(time, 'flour', 'quantity') < 0) return { time, objects: ['flour'], property: 'quantity', message: 'Too little.' };
            return null;
        });
        WorkSpec.constraint('no.cause', () => ({ time: 480, objects: ['flour'], property: 'state', message: 'Never changed.' }));`
    });
    const found = result.problems.find((entry) => entry.metric_id === 'flour.min');
    assert.deepEqual(found.context.causes, [{ time: 510, source: 'task', task_id: 'mix', phase: 'completion', object_id: 'flour', property: 'quantity', operation: 'delta', value: -11 }]);
    /* The violation itself is what the Constraint returned, and nothing more. */
    assert.equal('causes' in found.violation, false);
    assert.equal('causes' in result.problems.find((entry) => entry.metric_id === 'no.cause').context, false);
});

test('a clash names both tasks and the time they overlap', () => {
    const clash = run([task('mix', 'baker', '08:00'), task('phone', 'baker', '08:10')], '');
    const [found, ...others] = clash.problems.filter((entry) => entry.metric_id === 'reservation.exclusive.conflict');
    assert.equal(others.length, 0);
    assert.deepEqual(found.context, { resource: 'baker', task_id: 'phone', conflicting_tasks: ['mix'], time: 490, overlap: { start: 490, end: 510 } });

    const together = run([task('mix', 'baker', '08:00'), task('phone', 'baker', '08:00', '10m')], '');
    const both = together.problems.filter((entry) => entry.metric_id === 'reservation.exclusive.conflict');
    assert.equal(both.length, 1);
    assert.deepEqual(both[0].context.clashes, [
        { task_id: 'mix', conflicting_tasks: ['phone'], time: 480, overlap: { start: 480, end: 490 } },
        { task_id: 'phone', conflicting_tasks: ['mix'], time: 480, overlap: { start: 480, end: 490 } }
    ]);

    /* Two clashes over one person read the same, so they are one Problem that lists both. */
    const later = run([task('mix', 'baker', '08:00', '2h'), task('phone', 'baker', '08:10'), task('sweep', 'baker', '09:00')], '');
    const one = later.problems.filter((entry) => entry.metric_id === 'reservation.exclusive.conflict');
    assert.equal(one.length, 1);
    assert.deepEqual(one[0].context.clashes.map((clash) => [clash.task_id, clash.time]), [['phone', 490], ['sweep', 540]]);

    const reserve = (amount) => ({ reservations: [{ resource: 'bench', mode: 'capacity', amount }] });
    const full = run([task('mix', 'baker', '08:00', '30m', reserve(2)), task('phone', 'helper', '08:10', '5m', reserve(1))], '');
    assert.deepEqual(full.problems.find((entry) => entry.metric_id === 'reservation.capacity.exceeded').context, {
        resource: 'bench', capacity: 2, used: 3, task_id: 'phone', conflicting_tasks: ['mix'], time: 490, overlap: { start: 490, end: 495 }
    });

    const apart = run([task('mix', 'baker', '08:00', '30m', { timing: [{ relation: 'not_overlap', with: { task: 'phone' } }] }), task('phone', 'helper', '08:10')], '');
    assert.deepEqual(apart.problems.find((entry) => entry.metric_id === 'timing.not_overlap.violation').context, {
        task_id: 'mix', conflicting_tasks: ['phone'], time: 490, overlap: { start: 490, end: 510 }
    });
});

test('every change in the history of each template has a cause at that time', () => {
    const library = JSON.parse(fs.readFileSync(path.join(__dirname, '../../../web/assets/static/simulation-library.json'), 'utf8'));
    const valueOf = (object, property) => JSON.stringify(property === 'location' ? object.location : object.properties?.[property]);
    let checked = 0;
    for (const entry of library.simulations || library) {
        const result = runtime.runProject({ simulation: entry.simulation }, entry.changes || '', entry.generator || '', { seed: 1 });
        const states = [result.initialState, ...result.history];
        states.slice(1).forEach((after, index) => {
            const before = states[index].state.objects;
            after.state.objects.forEach((object, id) => {
                const old = before.get(id);
                if (!old || old === object) return;
                for (const property of new Set(['location', ...Object.keys(object.properties || {}), ...Object.keys(old.properties || {})])) {
                    if (valueOf(old, property) === valueOf(object, property)) continue;
                    const causes = runtime.causesOf(result, id, property, after.time);
                    assert.ok(causes.length && causes.every((cause) => cause.time === after.time), `${entry.id}: ${id}.${property} at ${after.time}`);
                    checked += 1;
                }
            });
        });
    }
    assert.ok(checked > 400, `only ${checked} changes were checked`);
});
