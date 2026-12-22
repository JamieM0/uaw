#!/usr/bin/env node
'use strict';

// Compares workspec-runtime.js in the working tree with an earlier build of
// it: are the results the same, and how long does each take?
//
//   node scripts/compare-runtime-with-baseline.js [baseline] [--no-timings]
//
// `baseline` is a git revision (default HEAD) or the path of a runtime file.
// Both builds run every built-in template, the steam-sterilisation dogfood
// project, the authoritative-run goldens and the fixtures in
// test/runtime-state-fixtures.js. For each project the script compares the
// Problems, resolvedThrough, processedWorkUnits, the timings map, a snapshot
// at every history time, the Constraint results and the run state as held in
// memory. It exits 1 if anything differs. Not part of `npm test`; use it when
// changing how the runtime stores or copies run state.

const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const comparison = require('../test/runtime-comparison.js');

const args = process.argv.slice(2);
const withTimings = !args.includes('--no-timings');
const baselineArgument = args.find((argument) => !argument.startsWith('--')) || 'HEAD';

function baselineSource(argument) {
    if (fs.existsSync(argument) && fs.statSync(argument).isFile()) return fs.readFileSync(argument, 'utf8');
    try {
        return execFileSync('git', ['show', `${argument}:packages/workspec/workspec-runtime.js`], { cwd: comparison.repoRoot, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'] });
    } catch (error) {
        throw new Error(`'${argument}' is neither a file nor a git revision that contains packages/workspec/workspec-runtime.js.`);
    }
}

function median(values) {
    const sorted = [...values].sort((left, right) => left - right);
    return sorted[Math.floor(sorted.length / 2)];
}

function milliseconds(action) {
    const started = process.hrtime.bigint();
    action();
    return Number(process.hrtime.bigint() - started) / 1e6;
}

// Alternates the two builds so that machine load affects both alike.
function timePair(baselineAction, currentAction) {
    baselineAction(); currentAction();
    const first = milliseconds(baselineAction);
    const rounds = Math.max(5, Math.min(25, Math.round(1500 / Math.max(first, 1))));
    const baselineTimes = []; const currentTimes = [];
    for (let round = 0; round < rounds; round += 1) {
        baselineTimes.push(milliseconds(baselineAction));
        currentTimes.push(milliseconds(currentAction));
    }
    return { baseline: median(baselineTimes), current: median(currentTimes) };
}

const baseline = comparison.loadRuntimeFromSource(baselineSource(baselineArgument));
const current = comparison.loadRuntimeFromSource(comparison.currentRuntimeSource());
const validateWithBaseline = comparison.projectValidatorFor(baseline);
const validateWithCurrent = comparison.projectValidatorFor(current);
const projects = comparison.comparisonProjects();

let differing = 0;
process.stdout.write(`Baseline: ${baselineArgument}\n\nResults\n`);
projects.forEach((project) => {
    const found = comparison.differences(comparison.observeProject(baseline, project), comparison.observeProject(current, project));
    if (found.length) differing += 1;
    process.stdout.write(`  ${found.length ? 'DIFFERENT' : 'identical'}  ${project.name}${found.length ? `  (${found.join(', ')})` : ''}\n`);
});
process.stdout.write(`\n${projects.length - differing} of ${projects.length} projects identical.\n`);

if (withTimings) {
    const format = (value) => value.toFixed(1).padStart(8);
    process.stdout.write('\nTimings (median milliseconds)\n');
    process.stdout.write(`  ${'project'.padEnd(46)} history | runProject: baseline  current  speed-up | validateProject: baseline  current  speed-up\n`);
    projects.filter((project) => project.timed).forEach((project) => {
        const runArguments = [project.startingState, project.changes, project.generator, project.options];
        const validateOptions = { changesSource: project.changes, generatorSource: project.generator, constraintsSource: project.constraints, ...project.options };
        const history = current.runProject(...runArguments).history.length;
        const run = timePair(() => baseline.runProject(...runArguments), () => current.runProject(...runArguments));
        const validate = timePair(() => validateWithBaseline(project.startingState, validateOptions), () => validateWithCurrent(project.startingState, validateOptions));
        process.stdout.write(`  ${project.name.padEnd(46)} ${String(history).padStart(7)} |            ${format(run.baseline)} ${format(run.current)} ${(run.baseline / run.current).toFixed(1).padStart(8)}x |                 ${format(validate.baseline)} ${format(validate.current)} ${(validate.baseline / validate.current).toFixed(1).padStart(8)}x\n`);
    });
}

process.exitCode = differing ? 1 : 0;
