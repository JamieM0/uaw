#!/usr/bin/env node
'use strict';

const fs = require('fs');
const path = require('path');

const repoRoot = path.resolve(__dirname, '..', '..', '..');

// Check exactly the files the sync script copies, so the two lists can never drift.
const { mappings } = require('./sync-web-assets.js');
const pairs = mappings.map(({ source, destination }) => ({
    a: source,
    b: destination,
    label: path.relative(repoRoot, destination)
}));

function main() {
    const mismatches = [];

    for (const pair of pairs) {
        const aText = fs.readFileSync(pair.a, 'utf8');
        let bText = null;
        try { bText = fs.readFileSync(pair.b, 'utf8'); } catch (_error) { /* A missing copy is a mismatch. */ }
        if (aText !== bText) {
            mismatches.push(pair.label);
        }
    }

    if (mismatches.length > 0) {
        process.stderr.write('WorkSpec web assets are out of sync with packages/workspec.\n');
        for (const label of mismatches) {
            process.stderr.write(`- ${label}\n`);
        }
        process.stderr.write('\nRun: node packages/workspec/scripts/sync-web-assets.js\n');
        process.exitCode = 1;
        return;
    }

    process.stdout.write('✓ WorkSpec web assets are in sync\n');
}

if (require.main === module) main();

module.exports = { pairs, main };
