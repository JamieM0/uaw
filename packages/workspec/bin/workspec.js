#!/usr/bin/env node
'use strict';

const fs = require('fs');
const os = require('os');
const util = require('util');
const path = require('path');
const readline = require('readline');

const validator = require(path.join(__dirname, '..', 'workspec-validator.js'));
const projectValidator = require(path.join(__dirname, '..', 'workspec-project-validator.js'));
const migrator = require(path.join(__dirname, '..', 'workspec-migrate-v1-to-v2.js'));
const customValidationRunner = require(path.join(__dirname, '..', 'custom-validation-runner.js'));
const runtime = require(path.join(__dirname, '..', 'workspec-runtime.js'));
const stateVisuals = require(path.join(__dirname, '..', 'state-visuals.js'));
const packageMetadata = require(path.join(__dirname, '..', 'package.json'));

function printHelp(exitCode = 0) {
    const lines = [
        'workspec - WorkSpec 2 CLI',
        '',
        'Usage:',
        '  workspec validate <start.workspec.json> [--changes <path> | --no-changes] [--generator <path> | --no-generator] [--constraints <path> | --no-constraints] [--time <time>] [--seed <seed>] [--max-events <count>] [-custom <validator.js>] [--custom-catalog <catalog.json>] [--json] [--fail-on-warning] [-y]',
        '  workspec snapshot <start.workspec.json> [--changes <path> | --no-changes] [--generator <path> | --no-generator] --time <time> [--seed <seed>] [--max-events <count>] [--json]',
        '  workspec render <start.workspec.json> [--changes <path> | --no-changes] [--generator <path> | --no-generator] --time <time> [--assets <directory> | --no-assets] [--seed <seed>] [--max-events <count>] [--out <world.svg>] [--json]',
        '  workspec constraints <start.workspec.json> [--constraints <path> | --no-constraints] [--changes <path> | --no-changes] [--generator <path> | --no-generator] [--time <time>] [--seed <seed>] [--max-events <count>] [--json] [-y]',
        '  workspec migrate <file.json> --out <output.json> [--schema]',
        '  workspec format <file.json> [--write] [--out <output.json>]',
        '',
        'Commands:',
        '  validate   Validate a Starting State document or its discovered project sources.',
        '  snapshot   Run a project and resolve its observable world state at a time.',
        '  render     Run a project and render its observable world state as SVG.',
        '  constraints Run a project and execute runtime constraints over resolved state.',
        '  migrate    Previous UAW Syntax -> WorkSpec 2.1.',
        '  format     Pretty-print JSON (2-space).',
        '',
        'Flags:',
        '  -custom <path>  Run custom validator code (Metrics Editor compatible).',
        '  --custom <path> Same as -custom.',
        '  --custom-catalog <path> Optional metrics-catalog JSON for custom metrics.',
        '  --trust, -y, --yes Trust this project for this run without asking.',
        '  --json          Print machine-readable JSON (validate/snapshot/render/constraints).',
        '  --changes <path> Override the discovered WorkSpec Changes source.',
        '  --no-changes    Do not load changes.workspec.js.',
        '  --generator <path> Override the discovered WorkSpec Generator source.',
        '  --no-generator  Do not load generator.workspec.js.',
        '  --constraints <path> Override the discovered Constraints source.',
        '  --no-constraints Do not load constraints.workspec.js.',
        '  --time <time>   Runtime time as minutes, HH:MM, day/time JSON, or ISO date-time.',
        '  --assets <path>  Override the discovered asset directory used by render.',
        '  --no-assets     Do not load the sibling assets directory.',
        '  --seed <seed>   Deterministic integer Generator seed (default: 1).',
        '  --max-events <count> Maximum runtime work units (default: 10000; maximum: 1000000).',
        '  --fail-on-warning Exit with status 1 when validation returns a warning.',
        '  --out <path>    Output path (render/migrate/format).',
        '  --write         Write output (format only; defaults to stdout).',
        '  --schema        Add top-level $schema on migrate (default: off).',
        '  -h, --help      Show help.',
        '  -v, --version   Show the installed WorkSpec version.',
        '',
        'Project trust:',
        '  Changes, Generator, Constraints and custom validators are JavaScript that runs on',
        '  this computer. The first time a command would run a project\'s JavaScript, workspec',
        '  asks "Trust this project?" and remembers the answer for that folder.',
        '  Non-interactive runs (scripts, CI) must pass --trust or set WORKSPEC_TRUST=1.',
        '  WORKSPEC_TRUST_FILE=<path> changes where remembered trust is stored.',
        ''
    ];
    process.stdout.write(lines.join('\n') + '\n');
    process.exitCode = exitCode;
}

function readStdin() {
    return new Promise((resolve, reject) => {
        let data = '';
        process.stdin.setEncoding('utf8');
        process.stdin.on('data', (chunk) => { data += chunk; });
        process.stdin.on('end', () => resolve(data));
        process.stdin.on('error', reject);
    });
}

function parseArgs(argv) {
    const result = {
        command: null,
        positionals: [],
        flags: {}
    };

    const args = [...argv];
    result.command = args.shift() || null;

    while (args.length > 0) {
        const arg = args.shift();
        if (arg === '--') {
            result.positionals.push(...args);
            break;
        }
        if (arg === '--help' || arg === '-h') {
            result.flags.help = true;
            continue;
        }
        if (arg === '--version' || arg === '-v') {
            result.flags.version = true;
            continue;
        }
        if (arg === '--json') {
            result.flags.json = true;
            continue;
        }
        if (arg === '--fail-on-warning') {
            result.flags.failOnWarning = true;
            continue;
        }
        if (arg === '--yes' || arg === '-y' || arg === '--trust') {
            result.flags.yes = true;
            continue;
        }
        if (arg === '--custom' || arg === '-custom') {
            result.flags.custom = args.shift() || '';
            continue;
        }
        if (arg === '--custom-catalog') {
            result.flags.customCatalog = args.shift() || '';
            continue;
        }
        if (arg === '--changes') {
            result.flags.changes = args.shift() || '';
            continue;
        }
        if (arg === '--no-changes') {
            result.flags.noChanges = true;
            continue;
        }
        if (arg === '--generator') {
            result.flags.generator = args.shift() || '';
            continue;
        }
        if (arg === '--no-generator') {
            result.flags.noGenerator = true;
            continue;
        }
        if (arg === '--constraints') {
            result.flags.constraints = args.shift() || '';
            continue;
        }
        if (arg === '--no-constraints') {
            result.flags.noConstraints = true;
            continue;
        }
        if (arg === '--time') {
            result.flags.time = args.shift() || '';
            continue;
        }
        if (arg === '--assets') {
            result.flags.assets = args.shift() || '';
            continue;
        }
        if (arg === '--no-assets') {
            result.flags.noAssets = true;
            continue;
        }
        if (arg === '--seed') {
            result.flags.seed = args.shift() || '';
            continue;
        }
        if (arg === '--max-events') {
            result.flags.maxEvents = args.shift() || '';
            continue;
        }
        if (arg === '--write') {
            result.flags.write = true;
            continue;
        }
        if (arg === '--schema') {
            result.flags.schema = true;
            continue;
        }
        if (arg === '--out') {
            result.flags.out = args.shift() || '';
            continue;
        }
        if (arg === '-') {
            result.positionals.push(arg);
            continue;
        }
        if (arg.startsWith('-')) {
            result.flags.unknown = (result.flags.unknown || []).concat([arg]);
            continue;
        }
        result.positionals.push(arg);
    }

    return result;
}

function resolvePath(inputPath) {
    if (!inputPath) return '';
    if (path.isAbsolute(inputPath)) return inputPath;
    return path.resolve(process.cwd(), inputPath);
}

const CONVENTIONAL_PROJECT_INPUTS = Object.freeze({
    changes: { filename: 'changes.workspec.js', exclusion: 'noChanges' },
    generator: { filename: 'generator.workspec.js', exclusion: 'noGenerator' },
    constraints: { filename: 'constraints.workspec.js', exclusion: 'noConstraints' },
    assets: { filename: 'assets', exclusion: 'noAssets' }
});

function projectDirectory(startPath) {
    return startPath && startPath !== '-' ? path.dirname(resolvePath(startPath)) : process.cwd();
}

function resolveProjectInput(startPath, flags, inputName) {
    const input = CONVENTIONAL_PROJECT_INPUTS[inputName];
    if (!input) throw new Error(`Unknown project input: ${inputName}`);
    if (flags[input.exclusion]) return '';
    if (Object.prototype.hasOwnProperty.call(flags, inputName)) return resolvePath(flags[inputName]);
    const conventionalPath = path.join(projectDirectory(startPath), input.filename);
    return fs.existsSync(conventionalPath) ? conventionalPath : '';
}

function conflictingProjectInput(flags) {
    for (const [inputName, input] of Object.entries(CONVENTIONAL_PROJECT_INPUTS)) {
        if (Object.prototype.hasOwnProperty.call(flags, inputName) && flags[input.exclusion]) {
            return `Cannot combine --${inputName} with --no-${inputName}.`;
        }
    }
    return '';
}

function toPrettyJson(value) {
    return JSON.stringify(value, null, 2) + '\n';
}

// Describe a project that crashed the runtime: include the document
// validator's errors, which usually explain the malformed value.
function projectFailureProblems(error, documentValue) {
    const documentProblems = (() => {
        try { return (validator.validate(documentValue).problems || []).filter((entry) => entry.severity === 'error'); }
        catch (_error) { return []; }
    })();
    return [
        ...documentProblems.map((entry) => ({ ...entry, scope: entry.scope || 'document', provenance: { layer: 'document', source: 'start.workspec.json', ...(entry.provenance || {}) } })),
        {
            type: 'https://universalautomation.wiki/workspec/errors/runtime.execution.failed',
            title: 'runtime execution failed',
            severity: 'error',
            detail: `The project could not run: ${error && error.message ? error.message : String(error)}`,
            instance: '/simulation',
            metric_id: 'runtime.execution.failed',
            scope: 'runtime',
            provenance: { layer: 'runtime', source: 'resolved-history' },
            context: {},
            suggestions: documentProblems.length
                ? ['Fix the document errors listed above, then run the command again.']
                : ['Run `workspec validate` on the Starting State to find the malformed value.']
        }
    ];
}

function hasErrors(problems) {
    return problems.some((p) => p && p.severity === 'error');
}

function hasWarnings(problems) {
    return problems.some((p) => p && p.severity === 'warning');
}

function parseMaxEvents(flags) {
    if (!Object.prototype.hasOwnProperty.call(flags, 'maxEvents')) return { ok: true, value: undefined };
    const value = Number(flags.maxEvents);
    return { ok: Number.isSafeInteger(value), value };
}

function runMetadata(run, fallback = {}) {
    if (!run) {
        return {
            executed: false,
            seed: fallback.seed ?? 1,
            requested_horizon: fallback.requestedHorizon ?? null,
            resolved_through: null,
            complete: false,
            max_events: fallback.maxEvents ?? 10000,
            processed_work_units: 0
        };
    }
    return {
        executed: true,
        seed: run.seed ?? fallback.seed ?? 1,
        requested_horizon: run.requestedHorizon ?? fallback.requestedHorizon ?? null,
        resolved_through: Number.isFinite(run.resolvedThrough) ? run.resolvedThrough : null,
        complete: run.complete !== false,
        max_events: run.maxEvents ?? fallback.maxEvents ?? 10000,
        processed_work_units: run.processedWorkUnits ?? 0
    };
}

function promptConfirm(message) {
    return new Promise((resolve) => {
        // Prompt on stderr so --json output on stdout stays machine-readable.
        const rl = readline.createInterface({
            input: process.stdin,
            output: process.stderr
        });
        rl.question(message, (answer) => {
            rl.close();
            resolve(String(answer || '').trim());
        });
    });
}

// Project trust.
// A project's Changes, Generator, Constraints and custom validators run as
// JavaScript on this computer. The first run asks once per project folder and
// remembers the answer. --trust (or -y/--yes) and WORKSPEC_TRUST=1 trust a
// project for one run without asking, for scripts and CI.
function trustStorePath() {
    if (process.env.WORKSPEC_TRUST_FILE) return path.resolve(process.env.WORKSPEC_TRUST_FILE);
    const base = process.platform === 'win32'
        ? (process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming'))
        : (process.env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config'));
    return path.join(base, 'workspec', 'trusted-projects.json');
}

function readTrustedProjects() {
    try {
        const parsed = JSON.parse(fs.readFileSync(trustStorePath(), 'utf8'));
        return Array.isArray(parsed?.projects) ? parsed.projects.filter((entry) => typeof entry === 'string') : [];
    } catch (_error) {
        return [];
    }
}

function rememberTrustedProject(projectKey) {
    const file = trustStorePath();
    const projects = [...new Set([...readTrustedProjects(), projectKey])].sort();
    try {
        fs.mkdirSync(path.dirname(file), { recursive: true });
        fs.writeFileSync(file, toPrettyJson({ version: 1, projects }), 'utf8');
        return true;
    } catch (error) {
        process.stderr.write(`Could not remember project trust in ${file}: ${error.message}\n`);
        return false;
    }
}

function projectTrustKey(startPath) {
    const directory = projectDirectory(startPath);
    try { return fs.realpathSync(directory); } catch (_error) { return path.resolve(directory); }
}

function envTrustsProject() {
    return ['1', 'true', 'yes'].includes(String(process.env.WORKSPEC_TRUST || '').trim().toLowerCase());
}

function executableSourceLabels(paths) {
    return Object.entries(paths)
        .filter(([, sourcePath]) => Boolean(sourcePath))
        .map(([label, sourcePath]) => `  ${label}: ${sourcePath}`);
}

async function ensureProjectTrusted(startPath, flags, executablePaths) {
    const labels = executableSourceLabels(executablePaths);
    if (labels.length === 0) return true;
    if (flags.yes || envTrustsProject()) return true;
    const projectKey = projectTrustKey(startPath);
    if (readTrustedProjects().includes(projectKey)) return true;

    if (!process.stdin.isTTY || !process.stderr.isTTY) {
        process.stderr.write([
            `This project runs JavaScript, and ${projectKey} is not trusted yet.`,
            ...labels,
            'To trust it, do one of these:',
            '  - run the command once in a terminal and answer "y" (workspec remembers the folder),',
            '  - add --trust to this command, or',
            '  - set WORKSPEC_TRUST=1 for this run.',
            'Only trust projects you wrote or that come from someone you trust.',
            ''
        ].join('\n'));
        process.exitCode = 2;
        return false;
    }

    const response = await promptConfirm([
        'This project runs JavaScript on this computer:',
        ...labels,
        `Project folder: ${projectKey}`,
        'Only trust projects you wrote or that come from someone you trust.',
        'Trust this project? workspec will remember this folder. [y/N] '
    ].join('\n'));
    if (!['Y', 'YES'].includes(response.toUpperCase())) {
        process.stderr.write('Project not trusted. Nothing was run.\n');
        process.exitCode = 2;
        return false;
    }
    rememberTrustedProject(projectKey);
    return true;
}

async function readInput(filePath) {
    if (!filePath || filePath === '-') {
        return readStdin();
    }
    return fs.readFileSync(resolvePath(filePath), 'utf8');
}

async function handleValidate(filePath, flags) {
    const conflict = conflictingProjectInput(flags);
    if (conflict) {
        process.stderr.write(conflict + '\n');
        process.exitCode = 2;
        return;
    }

    if (Object.prototype.hasOwnProperty.call(flags, 'custom') && !flags.custom) {
        process.stderr.write('Missing custom validator path after -custom/--custom.\n');
        printHelp(2);
        return;
    }

    if (Object.prototype.hasOwnProperty.call(flags, 'customCatalog') && !flags.customCatalog) {
        process.stderr.write('Missing path after --custom-catalog.\n');
        printHelp(2);
        return;
    }

    for (const [flag, label] of [['changes', '--changes'], ['generator', '--generator'], ['constraints', '--constraints']]) {
        if (Object.prototype.hasOwnProperty.call(flags, flag) && !flags[flag]) {
            process.stderr.write(`Missing path after ${label}.\n`);
            printHelp(2);
            return;
        }
    }

    if (Object.prototype.hasOwnProperty.call(flags, 'time') && !flags.time) {
        process.stderr.write('Missing value after --time.\n');
        process.exitCode = 2;
        return;
    }

    if (!filePath) {
        process.stderr.write('Missing file path.\n');
        printHelp(2);
        return;
    }

    const changesPath = resolveProjectInput(filePath, flags, 'changes');
    const generatorPath = resolveProjectInput(filePath, flags, 'generator');
    const constraintsPath = resolveProjectInput(filePath, flags, 'constraints');
    if (!(await ensureProjectTrusted(filePath, flags, {
        Changes: changesPath,
        Generator: generatorPath,
        Constraints: constraintsPath,
        'Custom validator': flags.custom ? resolvePath(flags.custom) : ''
    }))) {
        return;
    }

    let raw;
    try {
        raw = await readInput(filePath);
    } catch (error) {
        process.stderr.write(`Failed to read input: ${error.message}\n`);
        process.exitCode = 2;
        return;
    }

    let parsed;
    try {
        parsed = JSON.parse(raw);
    } catch (error) {
        process.stderr.write(`Invalid JSON: ${error.message}\n`);
        process.exitCode = 2;
        return;
    }

    const projectMode = Boolean(changesPath || generatorPath || constraintsPath)
        || ['time', 'seed', 'maxEvents'].some((flag) => Object.prototype.hasOwnProperty.call(flags, flag));
    const time = flags.time === undefined ? null : parseSnapshotTime(flags.time);
    if (time && !time.ok) {
        process.stderr.write(`Invalid validation time: ${flags.time}\n`);
        process.exitCode = 2;
        return;
    }
    const seed = flags.seed === undefined ? 1 : Number(flags.seed);
    if (!Number.isSafeInteger(seed)) {
        process.stderr.write(`Invalid seed: ${flags.seed}. Expected a safe integer.\n`);
        process.exitCode = 2;
        return;
    }
    const maxEvents = parseMaxEvents(flags);
    if (!maxEvents.ok) {
        process.stderr.write(`Invalid --max-events value: ${flags.maxEvents}. Expected an integer.\n`);
        process.exitCode = 2;
        return;
    }

    let result;
    try {
        result = projectMode
            ? projectValidator.validateProject(parsed, {
                changesSource: readOptionalSource(changesPath, 'Changes source'),
                generatorSource: readOptionalSource(generatorPath, 'Generator source'),
                constraintsSource: readOptionalSource(constraintsPath, 'constraint source'),
                seed,
                ...(maxEvents.value === undefined ? {} : { maxEvents: maxEvents.value }),
                ...(time ? { until: time.minutes } : {})
            })
            : validator.validate(parsed);
    } catch (error) {
        const problems = projectFailureProblems(error, parsed);
        if (flags.json) {
            process.stdout.write(toPrettyJson({ validation: { mode: projectMode ? 'project' : 'document', source: filePath, custom: Boolean(flags.custom) }, run: projectMode ? runMetadata(null, { seed, requestedHorizon: time?.minutes, maxEvents: maxEvents.value }) : null, problems }));
        } else {
            for (const entry of problems) process.stdout.write(`${filePath}:${entry.instance} - error: ${entry.detail} (${entry.metric_id})\n`);
        }
        process.exitCode = 1;
        return;
    }
    const builtinProblems = Array.isArray(result?.problems)
        ? result.problems.map((problem) => projectMode ? problem : ({
            ...problem,
            scope: problem.scope || 'document',
            provenance: { layer: 'document', source: 'start.workspec.json', ...(problem.provenance || {}), validation_mode: 'document' }
        }))
        : [];

    let customProblems = [];
    if (flags.custom) {
        try {
            customProblems = await customValidationRunner.runCustomValidation(parsed, {
                customValidatorPath: flags.custom,
                customCatalogPath: flags.customCatalog
            });
        } catch (error) {
            process.stderr.write(`Custom validation failed: ${error.message}\n`);
            process.exitCode = 2;
            return;
        }
    }

    const problems = [...builtinProblems, ...customProblems];

    if (flags.json) {
        process.stdout.write(toPrettyJson({
            validation: {
                mode: projectMode ? 'project' : 'document',
                source: filePath,
                custom: Boolean(flags.custom)
            },
            run: projectMode ? runMetadata(result.run, { seed, requestedHorizon: time?.minutes, maxEvents: maxEvents.value }) : null,
            problems
        }));
    } else {
        const horizonLabel = projectMode
            ? (Number.isFinite(result?.horizon?.until)
                ? `requested through ${result.horizon.until} minutes; resolved through ${result.run?.resolvedThrough}`
                : `through natural end; resolved through ${result.run?.resolvedThrough}`)
            : 'not applicable';
        process.stdout.write(`Validation mode: ${projectMode ? 'project' : 'document'}${projectMode ? ` | seed: ${seed} | horizon: ${horizonLabel}` : ''}\n`);
        for (const problem of problems) {
            const severity = problem.severity || 'error';
            const metricId = problem.metric_id || 'system.error';
            const instance = problem.instance || '/';
            const detail = problem.detail || problem.title || metricId;
            const provenance = problem.scope || problem.provenance?.layer;
            const source = problem.provenance?.source;
            const provenanceLabel = provenance ? ` [${provenance}${source ? `:${source}` : ''}]` : '';
            process.stdout.write(`${filePath}:${instance} - ${severity}: ${detail} (${metricId})${provenanceLabel}\n`);
            if (Array.isArray(problem.suggestions) && problem.suggestions.length > 0) {
                for (const suggestion of problem.suggestions) {
                    process.stdout.write(`  - ${suggestion}\n`);
                }
            }
        }
        const counts = problems.reduce((acc, p) => {
            const s = p && p.severity ? p.severity : 'error';
            acc[s] = (acc[s] || 0) + 1;
            return acc;
        }, {});

        const total = problems.length;
        if (total === 0) {
            process.stdout.write('✓ No problems found\n');
        } else {
            const e = counts.error || 0;
            const w = counts.warning || 0;
            const i = counts.info || 0;
            process.stdout.write(`\n✖ ${total} problems (${e} errors, ${w} warnings, ${i} info)\n`);
        }
    }

    process.exitCode = hasErrors(problems) || (flags.failOnWarning && hasWarnings(problems)) ? 1 : 0;
}

function parseSnapshotTime(value) {
    if (typeof value !== 'string' || !value) return { ok: false };
    if (/^-?(?:\d+\.?\d*|\.\d+)$/.test(value)) {
        const minutes = Number(value);
        return { ok: Number.isFinite(minutes), value: minutes, minutes };
    }
    if (value.startsWith('{')) {
        try {
            const parsed = JSON.parse(value);
            const result = runtime.parseTaskStart(parsed);
            return result.ok ? { ok: true, value: parsed, minutes: result.startMinutes } : { ok: false };
        } catch (_error) {
            return { ok: false };
        }
    }
    const result = runtime.parseTaskStart(value);
    return result.ok ? { ok: true, value, minutes: result.startMinutes } : { ok: false };
}

function readOptionalSource(sourcePath, label) {
    if (!sourcePath) return '';
    try {
        return fs.readFileSync(resolvePath(sourcePath), 'utf8');
    } catch (error) {
        throw new Error(`Failed to read ${label}: ${error.message}`);
    }
}

function assetResolverFromDirectory(directoryPath) {
    if (!directoryPath) return undefined;
    const resolvedDirectory = resolvePath(directoryPath);
    const stat = fs.statSync(resolvedDirectory);
    if (!stat.isDirectory()) throw new Error(`Asset path is not a directory: ${resolvedDirectory}`);
    const mimeTypes = {
        '.gif': 'image/gif',
        '.jpeg': 'image/jpeg',
        '.jpg': 'image/jpeg',
        '.png': 'image/png',
        '.svg': 'image/svg+xml',
        '.webp': 'image/webp'
    };
    const assets = new Map();
    const filenames = fs.readdirSync(resolvedDirectory).sort();
    for (const filename of filenames) {
        const extension = path.extname(filename).toLowerCase();
        if (!mimeTypes[extension]) continue;
        const assetId = stateVisuals.assetIdFromFilename(filename);
        if (!assetId) continue;
        if (assets.has(assetId)) throw new Error(`Multiple asset files resolve to '${assetId}' in ${resolvedDirectory}.`);
        const filePath = path.join(resolvedDirectory, filename);
        if (!fs.statSync(filePath).isFile()) continue;
        const encoded = fs.readFileSync(filePath).toString('base64');
        assets.set(assetId, `data:${mimeTypes[extension]};base64,${encoded}`);
    }
    return (assetId) => {
        const normalizedAssetId = typeof assetId === 'string' ? assetId.replace(/^asset:/, '') : '';
        return assets.get(normalizedAssetId) || null;
    };
}

async function handleSnapshot(filePath, flags) {
    const conflict = conflictingProjectInput(flags);
    if (conflict) {
        process.stderr.write(conflict + '\n');
        process.exitCode = 2;
        return;
    }

    if (!filePath) {
        process.stderr.write('Missing Starting State file path.\n');
        printHelp(2);
        return;
    }
    if (!flags.time) {
        process.stderr.write('Missing --time <time>.\n');
        printHelp(2);
        return;
    }
    if (Object.prototype.hasOwnProperty.call(flags, 'changes') && !flags.changes) {
        process.stderr.write('Missing path after --changes.\n');
        printHelp(2);
        return;
    }
    if (Object.prototype.hasOwnProperty.call(flags, 'generator') && !flags.generator) {
        process.stderr.write('Missing path after --generator.\n');
        printHelp(2);
        return;
    }
    if (Object.prototype.hasOwnProperty.call(flags, 'seed') && !flags.seed) {
        process.stderr.write('Missing value after --seed.\n');
        printHelp(2);
        return;
    }

    const time = parseSnapshotTime(flags.time);
    if (!time.ok) {
        process.stderr.write(`Invalid snapshot time: ${flags.time}\n`);
        process.exitCode = 2;
        return;
    }
    const seed = flags.seed === undefined ? 1 : Number(flags.seed);
    if (!Number.isSafeInteger(seed)) {
        process.stderr.write(`Invalid seed: ${flags.seed}. Expected a safe integer.\n`);
        process.exitCode = 2;
        return;
    }
    const maxEvents = parseMaxEvents(flags);
    if (!maxEvents.ok) {
        process.stderr.write(`Invalid --max-events value: ${flags.maxEvents}. Expected an integer.\n`);
        process.exitCode = 2;
        return;
    }

    let documentValue;
    let changesSource;
    let generatorSource;
    const snapshotChangesPath = resolveProjectInput(filePath, flags, 'changes');
    const snapshotGeneratorPath = resolveProjectInput(filePath, flags, 'generator');
    if (!(await ensureProjectTrusted(filePath, flags, { Changes: snapshotChangesPath, Generator: snapshotGeneratorPath }))) return;
    try {
        const changesPath = snapshotChangesPath;
        const generatorPath = snapshotGeneratorPath;
        documentValue = JSON.parse(await readInput(filePath));
        changesSource = readOptionalSource(changesPath, 'Changes source');
        generatorSource = readOptionalSource(generatorPath, 'Generator source');
    } catch (error) {
        process.stderr.write(`Failed to read project: ${error.message}\n`);
        process.exitCode = 2;
        return;
    }

    let run;
    try {
        run = runtime.runProject(documentValue, changesSource, generatorSource, {
            seed,
            until: time.minutes,
            ...(maxEvents.value === undefined ? {} : { maxEvents: maxEvents.value })
        });
    } catch (error) {
        const problems = projectFailureProblems(error, documentValue);
        if (flags.json) {
            process.stdout.write(toPrettyJson({ time: flags.time, time_minutes: time.minutes, seed, run: runMetadata(null, { seed, requestedHorizon: time.minutes, maxEvents: maxEvents.value }), state: null, problems }));
        } else {
            for (const entry of problems) process.stderr.write(`${filePath}:${entry.instance} - error: ${entry.detail} (${entry.metric_id})\n`);
        }
        process.exitCode = 1;
        return;
    }
    let state = null;
    let problems = [...run.problems];
    try {
        const snapshot = runtime.snapshotRunAt(run, time.value);
        ({ problems = [], ...state } = snapshot);
    } catch (error) {
        problems.push({
            type: 'https://universalautomation.wiki/workspec/errors/snapshot.time.unresolved',
            title: 'snapshot time unresolved',
            severity: 'error',
            detail: error.message,
            instance: '/snapshot/time',
            metric_id: 'snapshot.time.unresolved',
            scope: 'runtime',
            provenance: { layer: 'runtime', source: 'resolved-history' },
            context: { requested_time: time.minutes, resolved_through: run.resolvedThrough },
            suggestions: ['Use a time at or before resolved_through, or raise --max-events for a trusted project.']
        });
    }
    const output = {
        time: flags.time,
        time_minutes: time.minutes,
        seed,
        run: runMetadata(run, { seed, requestedHorizon: time.minutes, maxEvents: maxEvents.value }),
        state,
        problems
    };

    if (flags.json) {
        process.stdout.write(toPrettyJson(output));
    } else {
        const objectCount = Object.keys(state?.objects || {}).length;
        const errorCount = problems.filter((entry) => entry?.severity === 'error').length;
        process.stdout.write(`Snapshot ${flags.time} (seed ${seed}, resolved through ${run.resolvedThrough}): ${objectCount} objects, ${problems.length} problems (${errorCount} errors)\n`);
    }
    process.exitCode = hasErrors(problems) ? 1 : 0;
}

async function handleRender(filePath, flags) {
    const conflict = conflictingProjectInput(flags);
    if (conflict) {
        process.stderr.write(conflict + '\n');
        process.exitCode = 2;
        return;
    }

    if (!filePath) {
        process.stderr.write('Missing Starting State file path.\n');
        printHelp(2);
        return;
    }
    if (!flags.time) {
        process.stderr.write('Missing --time <time>.\n');
        printHelp(2);
        return;
    }
    for (const [flag, label] of [['changes', '--changes'], ['generator', '--generator'], ['assets', '--assets'], ['out', '--out']]) {
        if (Object.prototype.hasOwnProperty.call(flags, flag) && !flags[flag]) {
            process.stderr.write(`Missing value after ${label}.\n`);
            printHelp(2);
            return;
        }
    }
    const time = parseSnapshotTime(flags.time);
    if (!time.ok) {
        process.stderr.write(`Invalid render time: ${flags.time}\n`);
        process.exitCode = 2;
        return;
    }
    const seed = flags.seed === undefined ? 1 : Number(flags.seed);
    if (!Number.isSafeInteger(seed)) {
        process.stderr.write(`Invalid seed: ${flags.seed}. Expected a safe integer.\n`);
        process.exitCode = 2;
        return;
    }
    const maxEvents = parseMaxEvents(flags);
    if (!maxEvents.ok) {
        process.stderr.write(`Invalid --max-events value: ${flags.maxEvents}. Expected an integer.\n`);
        process.exitCode = 2;
        return;
    }

    let result;
    const renderChangesPath = resolveProjectInput(filePath, flags, 'changes');
    const renderGeneratorPath = resolveProjectInput(filePath, flags, 'generator');
    if (!(await ensureProjectTrusted(filePath, flags, { Changes: renderChangesPath, Generator: renderGeneratorPath }))) return;
    try {
        const changesPath = renderChangesPath;
        const generatorPath = renderGeneratorPath;
        const assetsPath = resolveProjectInput(filePath, flags, 'assets');
        const documentValue = JSON.parse(await readInput(filePath));
        result = stateVisuals.renderProjectToSvg(documentValue, time.value, {
            changesSource: readOptionalSource(changesPath, 'Changes source'),
            generatorSource: readOptionalSource(generatorPath, 'Generator source'),
            assetResolver: assetResolverFromDirectory(assetsPath),
            seed,
            ...(maxEvents.value === undefined ? {} : { maxEvents: maxEvents.value }),
            timeLabel: flags.time
        });
    } catch (error) {
        const problems = [{
            type: 'https://universalautomation.wiki/workspec/errors/render.failed',
            title: 'render failed',
            severity: 'error',
            detail: error.message,
            instance: '/render',
            metric_id: 'render.failed',
            scope: 'runtime',
            provenance: { layer: 'runtime', source: 'render' },
            context: { requested_time: time.minutes },
            suggestions: ['Check the project sources, render time, work budget, and asset directory.']
        }];
        if (flags.json) {
            process.stdout.write(toPrettyJson({
                time: flags.time,
                time_minutes: time.minutes,
                seed,
                output: flags.out || null,
                svg: null,
                run: null,
                problems
            }));
        } else {
            process.stderr.write(`Failed to render project: ${error.message}\n`);
        }
        process.exitCode = 2;
        return;
    }

    const problems = Array.isArray(result.run?.problems) ? result.run.problems : [];
    if (flags.out) {
        try {
            fs.writeFileSync(resolvePath(flags.out), result.svg + '\n', 'utf8');
        } catch (error) {
            if (flags.json) {
                process.stdout.write(toPrettyJson({
                    time: flags.time,
                    time_minutes: result.time,
                    seed,
                    output: flags.out,
                    svg: null,
                    run: runMetadata(result.run, { seed, requestedHorizon: result.time, maxEvents: maxEvents.value }),
                    problems: [{
                        severity: 'error',
                        detail: error.message,
                        instance: '/render/output',
                        metric_id: 'render.output.failed',
                        scope: 'runtime',
                        provenance: { layer: 'runtime', source: 'render' },
                        context: { output: flags.out },
                        suggestions: ['Choose a writable --out path.']
                    }]
                }));
            } else {
                process.stderr.write(`Failed to write rendered SVG: ${error.message}\n`);
            }
            process.exitCode = 2;
            return;
        }
    }
    if (flags.json) {
        process.stdout.write(toPrettyJson({
            time: flags.time,
            time_minutes: result.time,
            seed,
            output: flags.out || null,
            svg: flags.out ? null : result.svg,
            run: runMetadata(result.run, { seed, requestedHorizon: result.time, maxEvents: maxEvents.value }),
            problems
        }));
    } else if (flags.out) {
        process.stdout.write(`✓ Rendered ${flags.time} to ${resolvePath(flags.out)}\n`);
    } else {
        process.stdout.write(result.svg + '\n');
    }
    process.exitCode = hasErrors(problems) ? 1 : 0;
}

async function handleConstraints(filePath, flags) {
    const conflict = conflictingProjectInput(flags);
    if (conflict) {
        process.stderr.write(conflict + '\n');
        process.exitCode = 2;
        return;
    }

    if (!filePath) {
        process.stderr.write('Missing Starting State file path.\n');
        printHelp(2);
        return;
    }
    for (const [flag, label] of [['changes', '--changes'], ['generator', '--generator'], ['constraints', '--constraints']]) {
        if (Object.prototype.hasOwnProperty.call(flags, flag) && !flags[flag]) {
            process.stderr.write(`Missing path after ${label}.\n`);
            printHelp(2);
            return;
        }
    }

    const changesPath = resolveProjectInput(filePath, flags, 'changes');
    const generatorPath = resolveProjectInput(filePath, flags, 'generator');
    const constraintsPath = resolveProjectInput(filePath, flags, 'constraints');
    if (!constraintsPath) {
        // A missing or misnamed Constraints file must not look like a pass.
        process.stderr.write(flags.noConstraints
            ? 'Nothing to check: --no-constraints was given to the constraints command.\n'
            : `No Constraints source found. Expected ${path.join(projectDirectory(filePath), 'constraints.workspec.js')}, or pass --constraints <path>.\n`);
        process.exitCode = 2;
        return;
    }
    if (!(await ensureProjectTrusted(filePath, flags, { Changes: changesPath, Generator: generatorPath, Constraints: constraintsPath }))) {
        return;
    }
    if (Object.prototype.hasOwnProperty.call(flags, 'time') && !flags.time) {
        process.stderr.write('Missing value after --time.\n');
        process.exitCode = 2;
        return;
    }
    const time = flags.time === undefined ? null : parseSnapshotTime(flags.time);
    if (time && !time.ok) {
        process.stderr.write(`Invalid constraint time: ${flags.time}\n`);
        process.exitCode = 2;
        return;
    }
    const seed = flags.seed === undefined ? 1 : Number(flags.seed);
    if (!Number.isSafeInteger(seed)) {
        process.stderr.write(`Invalid seed: ${flags.seed}. Expected a safe integer.\n`);
        process.exitCode = 2;
        return;
    }
    const maxEvents = parseMaxEvents(flags);
    if (!maxEvents.ok) {
        process.stderr.write(`Invalid --max-events value: ${flags.maxEvents}. Expected an integer.\n`);
        process.exitCode = 2;
        return;
    }

    let documentValue;
    let changesSource;
    let generatorSource;
    let constraintSource;
    try {
        documentValue = JSON.parse(await readInput(filePath));
        changesSource = readOptionalSource(changesPath, 'Changes source');
        generatorSource = readOptionalSource(generatorPath, 'Generator source');
        constraintSource = readOptionalSource(constraintsPath, 'constraint source');
    } catch (error) {
        process.stderr.write(`Failed to read project: ${error.message}\n`);
        process.exitCode = 2;
        return;
    }

    let result;
    try {
        result = projectValidator.validateProject(documentValue, {
            changesSource,
            generatorSource,
            constraintsSource: constraintSource,
            seed,
            ...(maxEvents.value === undefined ? {} : { maxEvents: maxEvents.value }),
            ...(time ? { until: time.minutes } : {})
        });
    } catch (error) {
        const problems = projectFailureProblems(error, documentValue);
        if (flags.json) process.stdout.write(toPrettyJson({ time: null, seed, run: runMetadata(null, { seed, requestedHorizon: time?.minutes, maxEvents: maxEvents.value }), violations: [], problems }));
        else for (const entry of problems) process.stderr.write(`${filePath}:${entry.instance} - error: ${entry.detail} (${entry.metric_id})\n`);
        process.exitCode = 1;
        return;
    }
    const constraintProblems = result.problems.filter((problem) => !problem.violation);
    const output = {
        time: result.time,
        seed,
        run: runMetadata(result.run, { seed, requestedHorizon: time?.minutes, maxEvents: maxEvents.value }),
        violations: result.violations,
        problems: constraintProblems
    };
    if (flags.json) process.stdout.write(toPrettyJson(output));
    else {
        const errors = result.violations.filter((entry) => entry.severity === 'error').length;
        process.stdout.write(`Runtime constraints at ${output.time} (resolved through ${result.run?.resolvedThrough}): ${result.violations.length} violations (${errors} errors), ${constraintProblems.length} validation problems\n`);
    }
    process.exitCode = hasErrors(constraintProblems) || result.violations.some((entry) => entry.severity === 'error') ? 1 : 0;
}

async function handleMigrate(filePath, flags) {
    if (!filePath) {
        process.stderr.write('Missing file path.\n');
        printHelp(2);
        return;
    }

    if (!flags.out) {
        process.stderr.write('Missing --out <path>.\n');
        printHelp(2);
        return;
    }

    const inputPath = resolvePath(filePath);
    const outPath = resolvePath(flags.out);

    let parsed;
    try {
        parsed = JSON.parse(fs.readFileSync(inputPath, 'utf8'));
    } catch (error) {
        process.stderr.write(`Failed to read/parse JSON: ${error.message}\n`);
        process.exitCode = 2;
        return;
    }

    let migrated;
    try {
        migrated = migrator.migrate(parsed, {
            addSchema: Boolean(flags.schema),
            defaultCurrency: 'USD',
            defaultLocale: 'en-US',
            defaultTimezone: 'UTC'
        });
    } catch (error) {
        process.stderr.write(`Migration failed: ${error.message}\n`);
        process.exitCode = 1;
        return;
    }

    fs.writeFileSync(outPath, toPrettyJson(migrated), 'utf8');
    process.stdout.write(`✓ Migrated to ${outPath}\n`);
    process.exitCode = 0;
}

async function handleFormat(filePath, flags) {
    if (!filePath) {
        process.stderr.write('Missing file path.\n');
        printHelp(2);
        return;
    }

    const inputPath = resolvePath(filePath);
    const outPath = flags.out ? resolvePath(flags.out) : inputPath;

    let parsed;
    try {
        parsed = JSON.parse(fs.readFileSync(inputPath, 'utf8'));
    } catch (error) {
        process.stderr.write(`Failed to read/parse JSON: ${error.message}\n`);
        process.exitCode = 2;
        return;
    }

    const formatted = toPrettyJson(parsed);

    if (flags.write || flags.out) {
        fs.writeFileSync(outPath, formatted, 'utf8');
        process.stdout.write(`✓ Wrote ${outPath}\n`);
    } else {
        process.stdout.write(formatted);
    }

    process.exitCode = 0;
}

async function main() {
    const { command, positionals, flags } = parseArgs(process.argv.slice(2));

    if (command === '--version' || command === '-v' || command === 'version' || flags.version) {
        process.stdout.write(`${packageMetadata.version}\n`);
        process.exitCode = 0;
        return;
    }

    if (command === '--help' || command === '-h') {
        printHelp(0);
        return;
    }

    if (flags.help || !command) {
        printHelp(flags.help ? 0 : 2);
        return;
    }

    // In --json mode stdout carries only the JSON envelope. Project code that
    // logs (Changes, Generator, Constraints) writes to stderr instead.
    if (flags.json) {
        const toStderr = (...args) => process.stderr.write(`${util.format(...args)}\n`);
        for (const method of ['log', 'info', 'debug', 'dir', 'table']) console[method] = toStderr;
    }

    if (Array.isArray(flags.unknown) && flags.unknown.length > 0) {
        process.stderr.write(`Unknown flags: ${flags.unknown.join(', ')}\n`);
        process.exitCode = 2;
        return;
    }

    switch (command) {
        case 'validate':
            await handleValidate(positionals[0], flags);
            return;
        case 'snapshot':
            await handleSnapshot(positionals[0], flags);
            return;
        case 'render':
            await handleRender(positionals[0], flags);
            return;
        case 'constraints':
            await handleConstraints(positionals[0], flags);
            return;
        case 'migrate':
            await handleMigrate(positionals[0], flags);
            return;
        case 'format':
            await handleFormat(positionals[0], flags);
            return;
        default:
            process.stderr.write(`Unknown command: ${command}\n`);
            printHelp(2);
    }
}

if (require.main === module) {
    main().catch((error) => {
        process.stderr.write(`Unexpected error: ${error && error.message ? error.message : String(error)}\n`);
        process.exitCode = 1;
    });
}

module.exports = { trustStorePath, ensureProjectTrusted, parseArgs, printHelp, handleValidate, handleSnapshot, handleRender, handleConstraints, handleMigrate, handleFormat, main, hasErrors, hasWarnings };
