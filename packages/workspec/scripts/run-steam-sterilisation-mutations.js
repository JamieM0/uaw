#!/usr/bin/env node
'use strict';

// Runs the adversarial mutations of the steam-sterilisation dogfood project.
//
//   node scripts/run-steam-sterilisation-mutations.js [--json] [--keep]
//
// A mutation is the healthy project in dogfood/steam-sterilisation plus the
// few edits listed for it in adversarial/mutations.json. For each one this
// script writes the mutated project to a temporary folder and runs the three
// CLI commands from adversarial/REVIEW.md (validate, snapshot, constraints),
// once with the Constraints the review ran against
// (adversarial/first-pass-constraints.workspec.js) and once with the project's
// current Constraints. It exits 1 if a mutation no longer applies to the
// healthy project, if a run does not preserve the headline output, or if the
// Constraints that report a violation differ from caught_by in mutations.json.
// Not part of `npm test`. --keep leaves the temporary projects on disk.

// These runs trust their own generated projects. Remembered trust goes to a
// throwaway file so the developer's real trust list is untouched.
process.env.WORKSPEC_TRUST_FILE = process.env.WORKSPEC_TRUST_FILE || require('path').join(require('os').tmpdir(), `workspec-test-trust-${process.pid}.json`);
process.env.WORKSPEC_TRUST = '1';

const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const packageRoot = path.resolve(__dirname, '..');
const cli = path.join(packageRoot, 'bin', 'workspec.js');
const projectDir = path.join(packageRoot, 'dogfood', 'steam-sterilisation');
const adversarialDir = path.join(projectDir, 'adversarial');
const study = JSON.parse(fs.readFileSync(path.join(adversarialDir, 'mutations.json'), 'utf8'));
const read = (...parts) => fs.readFileSync(path.join(...parts), 'utf8');

const healthy = {
    start: read(projectDir, 'start.workspec.json'),
    changes: read(projectDir, 'changes.workspec.js'),
    generator: read(projectDir, 'generator.workspec.js')
};
const constraintSets = {
    first_pass: read(adversarialDir, 'first-pass-constraints.workspec.js'),
    current: read(projectDir, 'constraints.workspec.js')
};

const same = (left, right) => JSON.stringify(left) === JSON.stringify(right);

// Returns the three project files with the mutation's edits applied. Throws
// if an edit does not find exactly what it says it replaces, so a mutation
// cannot silently stop mutating when the healthy project changes.
function mutate(mutation) {
    const start = JSON.parse(healthy.start);
    let changes = healthy.changes;
    mutation.edits.forEach((edit) => {
        const fail = (detail) => { throw new Error(`${mutation.id}: ${detail}`); };
        if (edit.remove_changes_line !== undefined) {
            const lines = changes.split('\n');
            const matches = lines.filter((line) => line.trim() === edit.remove_changes_line);
            if (matches.length !== 1) fail(`changes.workspec.js has ${matches.length} lines '${edit.remove_changes_line}', expected 1.`);
            changes = lines.filter((line) => line.trim() !== edit.remove_changes_line).join('\n');
            return;
        }
        let holder; let key; let label;
        if (edit.object !== undefined) {
            const object = start.simulation.world.objects.find((candidate) => candidate.id === edit.object);
            if (!object) fail(`start.workspec.json has no object '${edit.object}'.`);
            holder = object.properties; key = edit.property; label = `${edit.object}.properties.${key}`;
        } else if (edit.task !== undefined) {
            holder = start.simulation.process.tasks.find((candidate) => candidate.id === edit.task);
            if (!holder) fail(`start.workspec.json has no task '${edit.task}'.`);
            key = edit.field; label = `${edit.task}.${key}`;
        } else {
            fail(`unknown edit ${JSON.stringify(edit)}.`);
        }
        if (!same(holder[key], edit.from)) fail(`${label} is ${JSON.stringify(holder[key])} in the healthy project, expected ${JSON.stringify(edit.from)}.`);
        holder[key] = edit.to;
    });
    return { start: `${JSON.stringify(start, null, 2)}\n`, changes, generator: healthy.generator };
}

function runCli(args) {
    const result = spawnSync(process.execPath, [cli, ...args], { encoding: 'utf8' });
    let json = null;
    try { json = JSON.parse(result.stdout); } catch (_error) { /* reported through the exit status */ }
    return { status: result.status, json, stderr: result.stderr };
}

const temporaryDirs = [];

function execute(project, constraints) {
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'workspec-steam-mutation-'));
    temporaryDirs.push(directory);
    const file = (name, content) => { const target = path.join(directory, name); fs.writeFileSync(target, content, 'utf8'); return target; };
    const startPath = file('start.workspec.json', project.start);
    const changesPath = file('changes.workspec.js', project.changes);
    const generatorPath = file('generator.workspec.js', project.generator);
    const constraintsPath = file('constraints.workspec.js', constraints);
    const at = ['--time', study.time, '--seed', String(study.seed)];
    const validation = runCli(['validate', startPath, '--json']);
    const snapshot = runCli(['snapshot', startPath, '--changes', changesPath, '--generator', generatorPath, ...at, '--json']);
    const constraintRun = runCli(['constraints', startPath, '--constraints', constraintsPath, '--changes', changesPath, '--generator', generatorPath, ...at, '--yes', '--json']);
    const withSeverity = (problems, severity) => (problems || []).filter((problem) => problem.severity === severity);
    return {
        validate: {
            exit: validation.status,
            errors: withSeverity(validation.json?.problems, 'error').length,
            info: withSeverity(validation.json?.problems, 'info').map((problem) => problem.metric_id).sort()
        },
        snapshot: {
            exit: snapshot.status,
            problems: (snapshot.json?.problems || []).length,
            headline: snapshot.json?.state?.objects?.[study.headline.object]?.properties?.[study.headline.property]
        },
        constraints: {
            exit: constraintRun.status,
            problems: (constraintRun.json?.problems || []).length,
            caught_by: (constraintRun.json?.violations || []).map((violation) => violation.constraint_id),
            violations: constraintRun.json?.violations || []
        }
    };
}

const failures = [];
const report = { time: study.time, seed: study.seed, healthy: {}, mutations: [] };

function check(label, outcome, expectedCaughtBy) {
    if (outcome.snapshot.exit !== 0 || outcome.snapshot.problems !== 0) failures.push(`${label}: snapshot exit ${outcome.snapshot.exit} with ${outcome.snapshot.problems} problem(s).`);
    if (outcome.snapshot.headline !== study.headline.value) failures.push(`${label}: ${study.headline.object}.${study.headline.property} is ${outcome.snapshot.headline}, expected ${study.headline.value}.`);
    if (!same(outcome.constraints.caught_by, expectedCaughtBy)) failures.push(`${label}: caught by [${outcome.constraints.caught_by.join(', ')}], expected [${expectedCaughtBy.join(', ')}].`);
}

try {
    Object.entries(constraintSets).forEach(([setName, constraints]) => {
        report.healthy[setName] = execute(healthy, constraints);
        check(`healthy project, ${setName} Constraints`, report.healthy[setName], []);
    });
    study.mutations.forEach((mutation) => {
        const project = mutate(mutation);
        const entry = { id: mutation.id, summary: mutation.summary, outcomes: {} };
        Object.entries(constraintSets).forEach(([setName, constraints]) => {
            entry.outcomes[setName] = execute(project, constraints);
            check(`${mutation.id}, ${setName} Constraints`, entry.outcomes[setName], mutation.caught_by[setName]);
        });
        report.mutations.push(entry);
    });
} finally {
    if (!process.argv.includes('--keep')) temporaryDirs.forEach((directory) => fs.rmSync(directory, { recursive: true, force: true }));
}

if (process.argv.includes('--json')) {
    process.stdout.write(`${JSON.stringify({ ...report, failures }, null, 2)}\n`);
} else {
    const describe = (outcome) => `validate exit ${outcome.validate.exit} (${outcome.validate.errors} errors), snapshot exit ${outcome.snapshot.exit} with headline ${outcome.snapshot.headline}, ${outcome.constraints.caught_by.length ? `CAUGHT by ${outcome.constraints.caught_by.join(', ')}` : 'survived'}`;
    const lines = [`Steam-sterilisation mutations at ${study.time}, seed ${study.seed}`, ''];
    Object.keys(constraintSets).forEach((setName) => lines.push(`healthy project, ${setName} Constraints: ${describe(report.healthy[setName])}`));
    report.mutations.forEach((entry) => {
        lines.push('', `${entry.id}: ${entry.summary}`);
        Object.keys(constraintSets).forEach((setName) => lines.push(`  ${setName.padEnd(10)} ${describe(entry.outcomes[setName])}`));
    });
    Object.keys(constraintSets).forEach((setName) => {
        const caught = report.mutations.filter((entry) => entry.outcomes[setName].constraints.caught_by.length).length;
        lines.push('', `${setName} Constraints catch ${caught} of ${report.mutations.length} mutations.`);
    });
    lines.push('', failures.length ? `FAILED:\n${failures.map((failure) => `  ${failure}`).join('\n')}` : 'Every outcome matches adversarial/mutations.json.');
    process.stdout.write(`${lines.join('\n')}\n`);
}
if (temporaryDirs.length && process.argv.includes('--keep')) process.stderr.write(`Kept: ${temporaryDirs.join('\n      ')}\n`);
process.exitCode = failures.length ? 1 : 0;
