'use strict';

const test = require('node:test');
const assert = require('assert/strict');

const validator = require('../workspec-validator.js');
const schema = require('../v2.0.schema.json');
const { EARLIER_SCHEMA_VERSIONS, baseDoc, getMetric, hasMetric } = require('./helpers.js');

EARLIER_SCHEMA_VERSIONS.forEach((schemaVersion) => test(`validator reports dependency violations for v2 world/process docs (schema ${schemaVersion})`, () => {
    const doc = baseDoc(schemaVersion);
    doc.simulation.world.objects = [
        { id: 'a', type: 'actor', name: 'A', properties: { state: 'idle' } },
        { id: 'b', type: 'actor', name: 'B', properties: { state: 'idle' } }
    ];
    doc.simulation.process.tasks = [
        { id: 't1', actor_id: 'a', start: '09:00', duration: 60 },
        { id: 't2', actor_id: 'b', start: '09:30', duration: 30, depends_on: ['t1'] }
    ];

    const result = validator.validate(doc);
    assert.equal(result.ok, false);
    assert.equal(hasMetric(result.problems, 'temporal.scheduling.dependency_violation'), true);
    assert.equal(getMetric(result.problems, 'temporal.scheduling.dependency_violation').instance, '/simulation/process/tasks/1/start');
}));

EARLIER_SCHEMA_VERSIONS.forEach((schemaVersion) => test(`validator ignores stale legacy aliases when canonical v2 arrays are present (schema ${schemaVersion})`, () => {
    const doc = baseDoc(schemaVersion);
    doc.simulation.objects = [
        { id: 'a', type: 'actor', name: 'A', properties: { state: 'idle' } },
        { id: 'b', type: 'actor', name: 'B', properties: { state: 'idle' } }
    ];
    doc.simulation.tasks = [
        { id: 't1', actor_id: 'a', start: '09:00', duration: 60 },
        { id: 't2', actor_id: 'b', start: '09:30', duration: 30, depends_on: ['t1'] }
    ];

    const result = validator.validate(doc);
    assert.equal(result.ok, true);
    assert.equal(hasMetric(result.problems, 'temporal.scheduling.dependency_violation'), false);
}));

EARLIER_SCHEMA_VERSIONS.forEach((schemaVersion) => test(`validator accepts tasks that start when their dependency ends (schema ${schemaVersion})`, () => {
    const doc = baseDoc(schemaVersion);
    doc.simulation.world.objects = [
        { id: 'a', type: 'actor', name: 'A', properties: { state: 'idle' } },
        { id: 'b', type: 'actor', name: 'B', properties: { state: 'idle' } }
    ];
    doc.simulation.process.tasks = [
        { id: 't1', actor_id: 'a', start: '09:00', duration: 30 },
        { id: 't2', actor_id: 'b', start: '09:30', duration: 30, depends_on: ['t1'] }
    ];

    const result = validator.validate(doc);
    assert.equal(hasMetric(result.problems, 'temporal.scheduling.dependency_violation'), false);
}));

test('canonical schema exposes every first-class WorkSpec v2 subsystem and has no broken internal refs', () => {
    const simulationProperties = schema.definitions?.Simulation?.properties || {};
    for (const property of [
        'schema_version', 'meta', 'config', 'world', 'process',
        'type_definitions', 'type_traits', 'state_libraries',
        'simulation_config', 'calendar', 'day_types', 'digital_space', 'displays'
    ]) {
        assert.ok(simulationProperties[property], `Canonical schema is missing simulation.${property}`);
    }

    for (const definition of [
        'Object', 'Task', 'Interaction', 'StateLibrary', 'TypeDefinition', 'TypeTrait',
        'Calendar', 'DayType', 'DigitalSpace', 'DigitalLocation', 'DigitalObject',
        'DigitalConnection', 'DataFlow', 'Display', 'DisplayElement'
    ]) {
        assert.ok(schema.definitions?.[definition], `Canonical schema is missing ${definition}`);
    }

    const refs = [];
    const visit = (value) => {
        if (!value || typeof value !== 'object') return;
        if (typeof value.$ref === 'string' && value.$ref.startsWith('#/')) refs.push(value.$ref);
        Object.values(value).forEach(visit);
    };
    visit(schema);
    for (const ref of refs) {
        const target = ref.slice(2).split('/').reduce((value, segment) => value?.[segment.replace(/~1/g, '/').replace(/~0/g, '~')], schema);
        assert.ok(target, `Canonical schema has unresolved reference ${ref}`);
    }
});

test('validator parses durations and rejects empty or zero ones', () => {
    assert.equal(validator.parseDurationToMinutes('PT', 'minutes').ok, false);
    assert.equal(validator.parseDurationToMinutes('P0D', 'minutes').ok, false);
    assert.equal(validator.parseDurationToMinutes('1.5h', 'minutes').minutes, 90);
});

test('validator rejects assets embedded in the document', () => {
    const doc = baseDoc('2.0');
    doc.assets = { sprite: 'data:image/png;base64,AAAA' };
    const result = validator.validate(doc);
    assert.equal(result.ok, false);
    assert.equal(hasMetric(result.problems, 'schema.integrity.embedded_assets'), true);
});

test('validator rejects initial and interaction states that a referenced State Library does not declare', () => {
    const doc = baseDoc('2.0');
    doc.simulation.state_libraries = {
        actor_basic: { states: ['available'], appearances: { main: { available: 'asset_idle' } } }
    };
    doc.simulation.world.objects = [{
        id: 'worker_1', type: 'actor', name: 'Worker 1', state_library: 'actor_basic', appearance: 'missing', properties: { state: 'unknown' }
    }];
    doc.simulation.process.tasks = [{
        id: 'work', actor_id: 'worker_1', start: '09:00', duration: 30,
        interactions: [{ target_id: 'worker_1', property_changes: { state: { set: 'working' } } }]
    }];
    const result = validator.validate(doc);
    assert.equal(result.ok, false);
    assert.equal(hasMetric(result.problems, 'state_visuals.reference.invalid_state'), true);
    assert.equal(hasMetric(result.problems, 'state_visuals.reference.unknown_appearance'), true);
    assert.equal(hasMetric(result.problems, 'state_visuals.reference.invalid_interaction_state'), true);
});

// Effects live in project sources and actual usage is a bounded runtime fact,
// so document validation alone cannot claim a resource is unused.
test('WorkSpec 2.2 document validation does not report unused resources', () => {
    const doc = baseDoc('2.2');
    doc.simulation.world.objects = [
        { id: 'consumable', type: 'resource', name: 'Consumable', properties: { quantity: 1 } }
    ];
    const result = validator.validate(doc);
    assert.equal(hasMetric(result.problems, 'object.optimization.unused_resource'), false);
});
