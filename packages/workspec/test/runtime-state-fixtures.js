'use strict';

// Small projects for test/runtime-comparison.js. Each one takes a path through
// the runtime that changes run state in place and that the built-in templates
// do not all reach: temporary changes and their restore, permanent changes
// made during a temporary hold, interrupted tasks, objects created and
// deleted, runtime task instances, write conflicts, capacity reservations and
// held_for conditions that read recorded history.

function project(objects, tasks, extra = {}) {
    const { collections, work_definitions: workDefinitions, config, state_libraries: stateLibraries } = extra;
    return {
        simulation: {
            schema_version: '2.2',
            meta: { title: 'Run state fixture', description: 'Exercises in-place run state changes', domain: 'qa' },
            config: { time_unit: 'minutes', start_time: '09:00', end_time: '12:00', currency: 'GBP', locale: 'en-GB', timezone: 'UTC', ...(config || {}) },
            world: { layout: { locations: [{ id: 'room', name: 'Room' }, { id: 'store', name: 'Store' }] }, objects },
            ...(stateLibraries ? { state_libraries: stateLibraries } : {}),
            ...(collections ? { collections } : {}),
            process: { tasks, ...(workDefinitions ? { work_definitions: workDefinitions } : {}) }
        }
    };
}

const actor = (id) => ({ id, type: 'actor', name: id, location: 'room', properties: { state: 'idle' } });
const stock = (id, quantity, more = {}) => ({ id, type: 'resource', name: id, location: 'room', properties: { quantity, ...more } });
const task = (id, actorId, start, duration, more = {}) => ({ id, actor_id: actorId, start, duration, ...more });
const change = (target, property, operator, more = {}) => ({ target_id: target, property_changes: { [property]: operator }, ...more });

module.exports = [
    {
        name: 'temporary changes with permanent changes during the hold',
        startingState: project(
            // read_at_start and read_at_completion are read only while a task's
            // changes are worked out, which does not count as use.
            [actor('a'), actor('b'), actor('c'), actor('d'), stock('r', 10, { label: 'free', tags: ['x'], factor: 2, level: 4 }), stock('read_at_start', 3), stock('read_at_completion', 4)],
            [
                task('hold_set', 'a', '09:00', '10m', {
                    interactions: [
                        change('r', 'label', { set: 'busy' }, { temporary: true }), change('r', 'tags', { set: ['held'] }, { temporary: true }),
                        change('r', 'level', { set: 7 }, { temporary: true }), change('r', 'fresh', { set: 1 }, { temporary: true }),
                        change('r', 'emoji', { set: '🔒' }, { temporary: true }), change('r', 'location', { set: 'store' }, { temporary: true })
                    ]
                }),
                task('hold_delta', 'b', '09:01', '10m', { interactions: [change('r', 'quantity', { delta: -3 }, { temporary: true }), change('r', 'factor', { delta: 1 }, { temporary: true })] }),
                task('permanent_delta', 'c', '09:02', '1m', { interactions: [change('r', 'quantity', { delta: -2 }, { at: 'start' }), change('r', 'label', { set: 'renamed' }), change('r', 'level', { delta: 10 })] }),
                task('permanent_multiply', 'c', '09:04', '1m', { interactions: [change('r', 'factor', { multiply: 3 }), change('r', 'tags', { append: 'late' }), change('r', 'level', { multiply: 2 })] }),
                task('permanent_remove', 'd', '09:06', '1m', {
                    interactions: [
                        change('r', 'tags', { remove: 'x' }, { at: 'start' }), change('r', 'quantity', { set: 50 }),
                        change('r', 'copied_at_start', { set: '@read_at_start.quantity' }, { at: 'start' }), change('r', 'copied_at_completion', { set: '@read_at_completion.quantity' })
                    ]
                }),
                task('overlapping_hold', 'd', '09:08', '1m', { interactions: [change('r', 'label', { set: 'second' }, { temporary: true })] })
            ]
        )
    },
    {
        name: 'interrupted task restores its temporary changes and a continuation runs',
        startingState: project(
            [
                actor('a'), actor('b'), actor('c'), actor('d'), actor('e'), actor('f'), stock('r', 5, { label: 'free', spare: 9 }), stock('power', 1),
                { id: 'bench', type: 'equipment', name: 'Bench', location: 'room', properties: { state: 'idle', capacity: 2 } }
            ],
            [
                task('long_job', 'a', '09:00', '30m', {
                    while: { '>': ['@power.quantity', 0] },
                    progress: '@r.quantity',
                    interactions: [change('r', 'label', { set: 'in use' }, { temporary: true }), change('r', 'quantity', { delta: -1 }, { temporary: true }), change('r', 'quantity', { delta: 100 })]
                }),
                task('cut_power', 'b', '09:05', '1m', { interactions: [change('power', 'quantity', { set: 0 }, { at: 'start' })] }),
                task('restore_power', 'b', '09:10', '1m', { interactions: [change('power', 'quantity', { set: 1 })] }),
                task('resume_job', 'c', '09:12', '5m', { continues: { task: 'long_job' }, interactions: [change('r', 'quantity', { delta: 100 })] }),
                task('never_resumes', 'c', '09:20', '5m', { continues: { task: 'cut_power' } }),
                // Interrupted in a second pass, once long_job's restore has made its own rule false.
                task('dependent_job', 'd', '09:01', '30m', {
                    while: { '==': ['@r.label', 'in use'] },
                    progress: '@r.quantity',
                    interactions: [change('r', 'spare', { delta: -2 }, { temporary: true }), change('r', 'note', { set: 'dependent' }, { temporary: true })]
                }),
                // Interrupted in the same pass as long_job. Its progress is read before long_job is closed.
                task('second_long_job', 'f', '09:00', '30m', { while: { '>': ['@power.quantity', 0] }, progress: '@long_job.actual_end' }),
                // Interrupted at the minute it starts, by a change another task makes at that minute.
                task('cuts_again', 'e', '09:15', '3m', { reservations: [{ resource: 'bench' }], interactions: [change('power', 'quantity', { set: 0 }, { at: 'start' })] }),
                task('starts_and_stops', 'd', '09:15', '3m', { while: { '>': ['@power.quantity', 0] }, interactions: [change('r', 'note', { set: 'brief' }, { temporary: true })] })
            ]
        )
    },
    {
        name: 'objects created and deleted, with lifecycle and write conflicts',
        startingState: project(
            [actor('a'), actor('b'), actor('c'), stock('r', 5), stock('scrap', 1)],
            [
                task('make', 'a', '09:00', '2m', { interactions: [{ action: 'create', object: { id: 'made', type: 'resource', name: 'Made', location: 'store', properties: { quantity: '@r.quantity' } } }] }),
                task('use_made', 'b', '09:03', '2m', { interactions: [change('made', 'quantity', { delta: 1 }), change('made', 'location', { set: 'room' })] }),
                task('discard', 'a', '09:06', '1m', { interactions: [{ action: 'delete', target_id: 'scrap' }, { action: 'delete', target_id: 'made' }] }),
                task('make_again', 'a', '09:08', '1m', { interactions: [{ action: 'create', object: { id: 'made', type: 'resource', name: 'Made again', location: 'room', properties: { quantity: 1 } } }] }),
                task('bad_create', 'b', '09:10', '1m', { interactions: [{ action: 'create', object: { id: 'bad', type: 'nothing', name: 'Bad', properties: {} } }, change('r', 'quantity', { delta: 7 })] }),
                task('conflict_one', 'a', '09:12', '1m', { interactions: [change('r', 'quantity', { set: 1 })] }),
                task('conflict_two', 'b', '09:12', '1m', { interactions: [change('r', 'quantity', { set: 2 })] }),
                task('beside_conflict', 'c', '09:12', '1m', { interactions: [change('made', 'quantity', { delta: 1 }), change('r', 'name_tag', { set: 'kept' })] }),
                task('wrong_from', 'c', '09:15', '1m', { interactions: [change('r', 'name_tag', { from: 'other', to: 'changed' }), change('r', 'quantity', { delta: 1 })] }),
                task('moves_nowhere', 'a', '09:17', '1m', { interactions: [change('r', 'location', { set: 'nowhere' })] }),
                task('deletes_and_writes', 'b', '09:19', '1m', { interactions: [{ action: 'delete', target_id: 'made' }, change('made', 'quantity', { delta: 1 })] }),
                task('lamp_on', 'a', '09:21', '1m', { interactions: [change('lamp', 'state', { set: 'on' })] }),
                task('lamp_broken', 'a', '09:23', '1m', { interactions: [change('lamp', 'state', { set: 'broken' }), change('r', 'quantity', { delta: 1 })] })
            ],
            { state_libraries: { lamp_states: { states: ['off', 'on'] } } }
        ),
        generator: [
            'WorkSpec.onUpdate(({ time, set, create }) => {',
            '    if (time === 558) create({ id: "lamp", type: "equipment", name: "Lamp", location: "room", state_library: "lamp_states", properties: { state: "off" } });',
            '    if (time === 561) create({ id: "lamp", type: "equipment", name: "Second lamp", location: "room", properties: { state: "off" } });',
            '    if (time === 562) set("missing", "quantity", 1);',
            '});'
        ].join('\n')
    },
    {
        name: 'the work budget runs out while the first task instances are made',
        options: { maxEvents: 1 },
        startingState: project(
            [actor('a'), stock('r', 1)],
            [task('only', 'a', '09:00', '1m')],
            {
                collections: { stocks: { from: 'objects', as: 'entry', where: { '==': ['@entry.type', 'resource'] } } },
                work_definitions: [
                    { id: 'one', instantiate: { for_each: 'stocks', as: 'item' }, task: { actor_id: 'a', duration: '1m' } },
                    { id: 'two', instantiate: { for_each: 'stocks', as: 'item' }, task: { actor_id: 'a', duration: '1m' } }
                ]
            }
        )
    },
    {
        name: 'runtime task instances from a generated, open collection',
        startingState: project(
            [actor('a'), actor('b'), stock('done', 0)],
            [task('tick', 'b', '09:00', '12m')],
            {
                collections: { orders: { from: 'objects', as: 'entry', where: { '==': ['@entry.type', 'product'] }, open: true, closes_at: '09:07' } },
                work_definitions: [{
                    id: 'fulfil',
                    instantiate: { for_each: 'orders', as: 'order', offset: '2m', cancel_pending_on_exit: true },
                    task: { actor_id: 'a', duration: '1m', when: { '>': ['@order.quantity', 0] }, interactions: [change('@order.id', 'quantity', { delta: -1 }), change('done', 'quantity', { delta: 1 })] }
                }]
            }
        ),
        generator: [
            'WorkSpec.onUpdate(({ time, create, remove, get, change }) => {',
            '    const minute = time - 540;',
            '    if (minute === 1 || minute === 3 || minute === 5 || minute === 9) create({ id: `product:o${minute}`, type: "product", name: `Order ${minute}`, location: "room", properties: { quantity: minute } });',
            '    if (minute === 4) remove("product:o3");',
            '    if (minute > 5) change("done", "quantity", 0);',
            '});'
        ].join('\n')
    },
    {
        name: 'a generator that reads, keeps and changes its copy of the world',
        startingState: project(
            [actor('a'), actor('b'), stock('r', 1, { label: 'free' }), stock('idle_stock', 2)],
            [
                // Its hold ends between the minute the Generator keeps its copy and the minute it reads it.
                task('hold', 'a', '09:00', '2m', { interactions: [change('r', 'label', { set: 'held' }, { temporary: true })] }),
                task('bump', 'b', '09:02', '1m', { interactions: [change('r', 'quantity', { delta: 10 })] }),
                task('wait', 'a', '09:03', '4m')
            ],
            // Evaluated only when a snapshot is taken, never during the run.
            { collections: { all_stock: { from: 'objects', as: 'entry', where: { '==': ['@entry.type', 'resource'] } } } }
        ),
        generator: [
            'let kept = null;',
            'WorkSpec.onUpdate((context) => {',
            '    const { state, time, set } = context;',
            '    if (time === 541) kept = state;',
            '    if (time === 543) set("r", "note", `kept ${kept.objects.r.properties.label} ${kept.objects.r.properties.quantity} now ${state.objects.r.properties.label} ${state.objects.r.properties.quantity}`);',
            '    if (time === 544) { state.objects.r.properties.quantity = 999; state.locations.room.name = "changed"; set("r", "keys", Object.keys(state).join()); }',
            '    if (time === 545) set("r", "seen", `${state.objects.r.properties.quantity} ${state.locations.room.name} ${state.objects === state.objects}`);',
            '});',
            'WorkSpec.onUpdate(({ state, time, set }) => {',
            '    if (time === 544) set("r", "second_callback", `${state.objects.r.properties.quantity} ${state.locations.room.name}`);',
            '});'
        ].join('\n')
    },
    {
        name: 'progress is read from the state before any finishing task is closed',
        startingState: project(
            [actor('a'), actor('b'), actor('c'), stock('read_by_progress', 6)],
            [
                task('first', 'a', '09:00', '2m', { progress: '@read_by_progress.quantity' }),
                task('second', 'b', '09:00', '2m', { progress: '@first.status' }),
                task('third', 'c', '09:00', '2m', { progress: '@first.actual_end' })
            ]
        )
    },
    {
        name: 'capacity and exclusive reservations',
        startingState: project(
            [actor('a'), actor('b'), actor('c'), { id: 'bench', type: 'equipment', name: 'Bench', location: 'room', properties: { state: 'idle', capacity: 2 } }, stock('r', 0)],
            [
                task('first', 'a', '09:00', '5m', { reservations: [{ resource: 'bench', mode: 'capacity', amount: 1 }], interactions: [change('r', 'quantity', { delta: 1 })] }),
                task('second', 'b', '09:01', '5m', { reservations: [{ resource: 'bench', mode: 'capacity', amount: 1 }], interactions: [change('r', 'quantity', { delta: 1 })] }),
                task('too_many', 'c', '09:02', '5m', { reservations: [{ resource: 'bench', mode: 'capacity', amount: 1 }] }),
                task('after', 'c', '09:08', '2m', { reservations: [{ resource: 'bench', mode: 'exclusive' }, { resource: 'room', mode: 'exclusive' }] }),
                task('same_actor', 'c', '09:09', '2m')
            ]
        )
    },
    {
        name: 'held_for reads recorded history',
        startingState: project(
            [actor('a'), actor('b'), stock('r', 0, { label: 'cold' })],
            [
                task('warm', 'a', '09:00', '1m', { interactions: [change('r', 'label', { set: 'warm' })] }),
                task('bump_one', 'a', '09:02', '1m', { interactions: [change('r', 'quantity', { delta: 1 })] }),
                task('bump_two', 'a', '09:04', '1m', { interactions: [change('r', 'quantity', { delta: 1 })] }),
                task('too_soon', 'b', '09:03', '1m', { when: { held_for: { condition: { '==': ['@r.label', 'warm'] }, duration: '5m' } }, interactions: [change('r', 'label', { set: 'early' })] }),
                task('long_enough', 'b', '09:07', '1m', { when: { held_for: { condition: { '==': ['@r.label', 'warm'] }, duration: '5m' } }, interactions: [change('r', 'label', { set: 'done' })] })
            ]
        ),
        constraints: 'module.exports = { "fixture.warm": ({ times, getAt, stateAt }) => times().filter((t) => getAt(t, "r", "label") === "cold" && stateAt(t).task_statuses.warm === "completed").map((t) => ({ time: t, objects: ["r"] })) };'
    },
    {
        name: 'a value restored as undefined while a task is interrupted',
        startingState: project(
            [actor('a'), actor('b'), actor('c'), stock('r', 5, { label: 'free' }), stock('power', 1)],
            [
                task('holder', 'a', '09:00', '30m', { while: { '>': ['@power.quantity', 0] }, interactions: [change('r', 'label', { set: 'held' }, { temporary: true })] }),
                task('reader', 'b', '09:05', '2m', { when: { '==': ['@r.label', 'free'] } }),
                task('later_reader', 'c', '09:08', '2m', { when: { '==': ['@r.label', 'free'] } })
            ]
        ),
        generator: [
            'WorkSpec.onUpdate(({ time, set }) => {',
            '    if (time === 543) set("r", "label", undefined);',
            '    if (time === 545) set("power", "quantity", 0);',
            '});'
        ].join('\n')
    }
];
