'use strict';

const test = require('node:test');
const assert = require('assert/strict');

const migrator = require('../workspec-migrate-v1-to-v2.js');
const validator = require('../workspec-validator.js');

test('migrator converts legacy flat v1 structures into canonical v2 layout', () => {
    const legacyDoc = {
        name: 'Legacy Bakery',
        description: 'Legacy simulation',
        domain: 'food-production',
        time_unit: 'mins',
        start_time: '07:30',
        end_time: '11:00',
        actors: [
            { id: 'Lead Baker', type: 'human', properties: { emoji: 'baker' } }
        ],
        equipment: [
            { id: 'Deck Oven', type: 'machine' }
        ],
        layout: {
            locations: [
                { id: 'Mix Station' }
            ]
        },
        tasks: [
            {
                id: 'Mix Dough',
                actor_id: 'Lead Baker',
                start: '08:00',
                duration: 30,
                interactions: [
                    {
                        target_id: 'Deck Oven',
                        state: 'preheating'
                    }
                ]
            }
        ]
    };

    const migrated = migrator.migrate(legacyDoc, {
        fallbackMetaDomain: 'fallback-domain'
    });

    assert.equal(migrated.$schema, migrator.WORKSPEC_V2_SCHEMA_URL);
    assert.equal(migrated.simulation.schema_version, '2.1');
    assert.equal(migrated.simulation.meta.title, 'Legacy Bakery');
    assert.equal(migrated.simulation.config.time_unit, 'minutes');
    assert.equal(Array.isArray(migrated.simulation.world.objects), true);
    assert.equal(Array.isArray(migrated.simulation.process.tasks), true);
    assert.equal(migrated.simulation.world.objects.some((obj) => obj.type === 'actor' && obj.id === 'lead_baker'), true);
    assert.equal(migrated.simulation.world.objects.some((obj) => obj.type === 'equipment' && obj.id === 'deck_oven'), true);
    assert.equal(migrated.simulation.world.layout.locations[0].id, 'mix_station');
    assert.equal(migrated.simulation.process.tasks[0].actor_id, 'lead_baker');
    assert.equal(migrated.simulation.process.tasks[0].interactions[0].target_id, 'deck_oven');
});

test('migrated legacy fixture passes the validator', () => {
    const migrated = migrator.migrate({
        name: 'Legacy Bakery',
        time_unit: 'mins',
        actors: [{ id: 'Lead Baker', type: 'human', properties: { emoji: 'baker', skill: 'senior' }, location: 'Mix Station' }],
        equipment: [{ id: 'Deck Oven', type: 'machine' }],
        layout: { locations: [{ id: 'Mix Station' }] },
        tasks: [
            { id: 'Mix Dough', actor_id: 'Lead Baker', start: '08:00', duration: 30, interactions: [{ target_id: 'Deck Oven', state: 'preheating' }] },
            { id: 'Bake', actor_id: 'Lead Baker', start: '08:30', duration: 20, depends_on: 'Mix Dough' }
        ]
    });
    const result = validator.validate(migrated);
    assert.deepEqual(result.problems.filter((problem) => problem.severity === 'error'), []);
    const actor = migrated.simulation.world.objects.find((object) => object.id === 'lead_baker');
    assert.equal(actor.properties.state, 'available');
    assert.equal(actor.properties.skill, 'senior');
    assert.equal(actor.properties.properties, undefined);
    assert.equal(actor.location, 'mix_station');
    assert.deepEqual(migrated.simulation.process.tasks[1].depends_on, ['mix_dough']);
});

test('migrator keeps references on the first of duplicated ids', () => {
    const migrated = migrator.migrate({
        actors: [{ id: 'Baker' }, { id: 'Baker' }],
        tasks: [{ id: 'Mix', actor_id: 'Baker', start: '08:00', duration: 5 }]
    });
    assert.deepEqual(migrated.simulation.world.objects.map((object) => object.id), ['baker', 'baker_2']);
    assert.equal(migrated.simulation.process.tasks[0].actor_id, 'baker');
});

test('migrator keeps an unrecognised time unit so validation reports it', () => {
    const migrated = migrator.migrate({ time_unit: 'fortnights', tasks: [] });
    assert.equal(migrated.simulation.config.time_unit, 'fortnights');
    assert.ok(validator.validate(migrated).problems.some((problem) => problem.metric_id === 'schema.integrity.invalid_time_unit'));
});

test('migrator refuses WorkSpec 2 documents and non-object input', () => {
    assert.throws(() => migrator.migrate({ simulation: { schema_version: '2.2', world: {}, process: {} } }), /already WorkSpec 2\.2/);
    for (const input of [42, null, [], 'text']) assert.throws(() => migrator.migrate(input), /must be a JSON object/);
});

test('migrator carries simulation.article_title into meta.title', () => {
    const migrated = migrator.migrate({ article_title: 'Bakery morning', tasks: [] });
    assert.equal(migrated.simulation.meta.title, 'Bakery morning');
    assert.equal(migrated.simulation.article_title, undefined);
});
