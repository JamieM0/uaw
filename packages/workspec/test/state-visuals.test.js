'use strict';

const test = require('node:test');
const assert = require('assert/strict');

const validator = require('../workspec-validator.js');
const stateVisuals = require('../state-visuals.js');
const { baseDoc } = require('./helpers.js');

test('State Libraries validate references and resolve current-state visuals', () => {
    const doc = baseDoc('2.0');
    doc.simulation.state_libraries = {
        actor_basic: {
            states: ['available', 'working', 'break'],
            appearances: {
                female: {
                    available: 'asset_idle',
                    working: 'asset_working'
                }
            }
        }
    };
    const actor = {
        id: 'worker_1',
        type: 'actor',
        name: 'Worker 1',
        state_library: 'actor_basic',
        appearance: 'female',
        properties: { state: 'available' }
    };
    doc.simulation.world.objects = [actor];
    doc.simulation.process.tasks = [{
        id: 'work',
        actor_id: 'worker_1',
        start: '09:00',
        duration: 30,
        interactions: [{
            target_id: 'worker_1',
            temporary: true,
            property_changes: { state: { from: 'available', to: 'working' } }
        }]
    }];

    assert.equal(validator.validate(doc).ok, true);
    assert.equal(stateVisuals.resolveStateVisualAssetId(doc, actor), 'asset_idle');
    assert.equal(stateVisuals.resolveObjectStateAtTime(actor, doc.simulation.process.tasks, 9 * 60 + 10), 'working');
    assert.equal(stateVisuals.resolveObjectStateAtTime(actor, doc.simulation.process.tasks, 9 * 60 + 31), 'available');
    assert.equal(
        stateVisuals.resolveStateVisualAssetId(doc, actor, stateVisuals.resolveObjectStateAtTime(actor, doc.simulation.process.tasks, 9 * 60 + 10)),
        'asset_working'
    );
    assert.equal(stateVisuals.assetIdFromFilename('Baker Working.PNG'), 'baker_working');
});

test('physical visuals receive deterministic, non-overlapping slots inside a location', () => {
    const bounds = { x: 50, y: 50, width: 300, height: 150 };
    const ids = Array.from({ length: 13 }, (_, index) => `object_${index + 1}`);
    const slots = stateVisuals.calculateLocationObjectSlots(bounds, ids.reverse());
    assert.equal(slots.size, 13);
    for (const slot of slots.values()) {
        assert.equal(slot.x >= bounds.x && slot.y >= bounds.y, true);
        assert.equal(slot.x + slot.size <= bounds.x + bounds.width, true);
        assert.equal(slot.y + slot.size <= bounds.y + bounds.height, true);
    }
    const values = [...slots.values()];
    for (let a = 0; a < values.length; a++) {
        for (let b = a + 1; b < values.length; b++) {
            const left = values[a];
            const right = values[b];
            const overlaps = left.x < right.x + right.size
                && left.x + left.size > right.x
                && left.y < right.y + right.size
                && left.y + left.size > right.y;
            assert.equal(overlaps, false);
        }
    }
});
