#!/usr/bin/env node
'use strict';

const assert = require('assert/strict');
const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');
const { validate, runtime } = require('..');

const repoRoot = path.resolve(__dirname, '..', '..', '..');
const library = JSON.parse(fs.readFileSync(path.join(repoRoot, 'web', 'assets', 'static', 'simulation-library.json'), 'utf8'));

function forbiddenKey(value, keys, location = '') {
    if (!value || typeof value !== 'object') return null;
    for (const [key, child] of Object.entries(value)) {
        const next = `${location}/${key}`;
        if (keys.has(key)) return next;
        const nested = forbiddenKey(child, keys, next);
        if (nested) return nested;
    }
    return null;
}

async function run() {
    assert.ok(Array.isArray(library.simulations) && library.simulations.length > 0, 'Built-in template library is empty');
    // Studio's own store, writing to a directory in memory.
    const studioModule = (name) => import(pathToFileURL(path.join(repoRoot, 'web', 'assets', 'js', 'studio', name)));
    const { ProjectStore } = await studioModule('project-store.js');
    const { MemoryDirectory } = await studioModule('directories.js');
    let id = 0;
    const store = new ProjectStore({ env: { crypto: { randomUUID: () => `test-project-${++id}` } } });
    const root = new MemoryDirectory('templates');
    const forbidden = new Set(['config', 'state_libraries', 'recipes', 'methods', 'interactions', 'equipment_interactions']);
    const observableOutcomes = {
        breadmaking: ['baked_bread', 'quantity', 4],
        ecommerce_order: ['packed_order', 'quantity', 1],
        electronics_assembly: ['finished_phones', 'quantity', 12],
        pharmaceutical_production: ['finished_drug_product', 'quantity', 380],
        restaurant_kitchen: ['finished_entrees', 'quantity', 21],
        'coffee-shop-multiperiod': ['latte', 'quantity', 35],
        steam_sterilisation: ['released_sterile_trays', 'quantity', 2]
    };

    for (const template of library.simulations) {
        const documentValue = { simulation: template.simulation };
        assert.equal(template.simulation.schema_version, '2.2', `${template.id} is not WorkSpec 2`);
        assert.equal(forbiddenKey(documentValue, forbidden), null, `${template.id} Starting State contains executable behaviour/configuration`);
        for (const task of template.simulation.process.tasks) {
            assert.match(String(task.duration), /^[0-9]+(?:\.[0-9]+)?[smhdwM]$/, `${template.id}/${task.id} duration is not self-describing`);
            if (task.depends_on !== undefined) assert.ok(Array.isArray(task.depends_on), `${template.id}/${task.id} depends_on is not a plain array`);
            if (task.depends_on?.length) assert.equal(task.start, undefined, `${template.id}/${task.id} has a redundant dependent start`);
        }
        assert.equal(validate(documentValue).ok, true, `${template.id} Starting State is invalid`);
        assert.equal(typeof template.changes, 'string', `${template.id} has no Changes content`);
        assert.equal(typeof template.constraints, 'string', `${template.id} has no Constraints content`);
        assert.doesNotMatch(template.changes, /\(\{\s*(?:set|change|move|create|remove)/, `${template.id} still requires helper destructuring`);
        const taskIds = template.simulation.process.tasks.map(task => task.id);
        const analysis = runtime.analyzeChanges(template.changes, { taskIds });
        assert.equal(analysis.diagnostics.some(diagnostic => diagnostic.severity === 'error'), false, `${template.id} Changes has unresolved task references`);
        assert.ok(analysis.handlers.length > 0, `${template.id} Changes has no indexed handlers`);
        assert.equal(analysis.handlers.every(handler => taskIds.includes(handler.taskId)), true, `${template.id} Changes handler is not linked to Starting State`);
        if (template.id === 'breadmaking') assert.ok(analysis.handlers.some(handler => handler.form === 'grouped'), 'breadmaking does not demonstrate grouped task handlers');
        const runtimeRun = runtime.runProject(documentValue, template.changes, '', { seed: 1 });
        assert.equal(runtimeRun.problems.some(problem => problem.severity === 'error'), false, `${template.id} does not run through WorkSpec 2`);
        assert.ok(runtimeRun.history.length > 0, `${template.id} generated no change history`);
        const [objectId, property, expected] = observableOutcomes[template.id];
        assert.equal(runtime.serialiseState(runtimeRun).objects[objectId].properties[property], expected, `${template.id} did not preserve its observable outcome`);
        const constraintRun = runtime.runConstraints(documentValue, template.changes, template.generator || '', template.constraints, { seed: 1 });
        assert.deepEqual(constraintRun.problems.filter(problem => problem.severity === 'error'), [], `${template.id} Constraints failed to execute`);
        assert.deepEqual(constraintRun.violations, [], `${template.id} healthy model violates its Constraints`);

        const defineText = JSON.stringify(documentValue, null, 2);
        const created = await store.create({ name: template.name, files: { start: defineText, changes: template.changes, generator: template.generator, constraints: template.constraints }, parent: root });
        assert.ok(created, `${template.id} could not be created`);
        const reloaded = await store.read(created.dir, { id: created.id, name: created.name });
        assert.deepEqual(JSON.parse(reloaded.files.start), documentValue, `${template.id} Starting State did not reload intact`);
        assert.equal(reloaded.files.start, defineText, `${template.id} Starting State is not byte for byte the same`);
        assert.equal(reloaded.files.changes, template.changes, `${template.id} Changes did not reload intact`);
        assert.equal(reloaded.files.generator, template.generator || '', `${template.id} Generator did not reload intact`);
        assert.equal(reloaded.files.constraints, template.constraints, `${template.id} Constraints did not reload intact`);
    }
    process.stdout.write(`✓ ${library.simulations.length} WorkSpec 2 Studio templates\n`);
}

run().catch(error => { console.error(error); process.exitCode = 1; });
