// The WorkSpec Studio Agent bridge. It needs Node and an installed Codex, and nothing from npm.
// It runs from the repository, or as this one file on its own.
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { existsSync, rmSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const bridgeDirectory = path.dirname(fileURLToPath(import.meta.url));
const SITE = (process.env.UAW_AGENT_SITE || 'https://universalautomation.wiki').replace(/\/$/, '');
const workspecPackagePath = await locateWorkSpecPackage();
const workspecPackage = require(path.join(workspecPackagePath, 'workspec-validator.js'));

const PORT = Number(process.env.UAW_AGENT_PORT || 4317);
const HOST = process.env.UAW_AGENT_HOST || '127.0.0.1';
const MAX_BODY_BYTES = 8 * 1024 * 1024;
// Codex has no "latest Sol" alias, so agentModel() looks for the newest one in Codex's own list.
// This one is used when that list cannot be read. Bump it when a newer Sol ships.
const FALLBACK_MODEL = 'gpt-6.2-sol';
const EFFORT = process.env.UAW_AGENT_EFFORT || 'medium';
const agentWorkspaceRoot = process.env.UAW_AGENT_WORKDIR
    ? path.resolve(process.env.UAW_AGENT_WORKDIR)
    : path.join(os.tmpdir(), 'uaw-playground-agent');
const allowedOriginList = (process.env.UAW_AGENT_ALLOWED_ORIGINS || '')
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);

const running = new Set();
let newestModel = null;

// In the repository, the package is the one beside this folder. A copy of this file on its own
// gets the same files from the site that serves Studio, and keeps them only while it runs.
async function locateWorkSpecPackage() {
    const inRepository = path.resolve(bridgeDirectory, '..', '..', 'packages', 'workspec');
    if (existsSync(path.join(inRepository, 'workspec-validator.js'))) return inRepository;

    const directory = await mkdtemp(path.join(os.tmpdir(), 'uaw-workspec-'));
    process.on('exit', () => rmSync(directory, { recursive: true, force: true }));
    const files = {
        'workspec-validator.js': 'packages/workspec/workspec-validator.js',
        'workspec-runtime.js': 'packages/workspec/workspec-runtime.js',
        'v2.2.schema.json': 'packages/workspec/v2.2.schema.json',
        'README.md': 'docs-md/workspec/overview.md'
    };
    try {
        await Promise.all(Object.entries(files).map(async ([name, address]) => {
            const response = await fetch(`${SITE}/${address}`);
            if (!response.ok) throw new Error(`${response.status} for ${address}`);
            await writeFile(path.join(directory, name), await response.text(), 'utf8');
        }));
    } catch (error) {
        console.error(`The bridge could not get the WorkSpec validator from ${SITE}. ${error.cause?.message || error.message}`);
        process.exit(1);
    }
    return directory;
}

// The person's own Codex. Windows cannot start npm's codex.cmd without a shell, so the script
// that it points to is started instead.
function codexCommand() {
    if (process.platform === 'win32') {
        for (const directory of (process.env.PATH || '').split(path.delimiter).filter(Boolean)) {
            const program = path.join(directory, 'codex.exe');
            if (existsSync(program)) return [program];
            const script = path.join(directory, 'node_modules', '@openai', 'codex', 'bin', 'codex.js');
            if (existsSync(script)) return [process.execPath, script];
        }
    }
    return ['codex'];
}

// Arguments are always a list and there is never a shell. Text from a request goes in through stdin.
function codex(args, { input = '', signal, timeout } = {}) {
    const [command, ...first] = codexCommand();
    return new Promise((resolve, reject) => {
        const child = spawn(command, [...first, ...args], { signal, timeout, windowsHide: true });
        let stdout = '';
        let stderr = '';
        running.add(child);
        child.stdout.setEncoding('utf8').on('data', (text) => { stdout += text; });
        child.stderr.setEncoding('utf8').on('data', (text) => { stderr += text; });
        child.stdin.on('error', () => { /* It ended before it read everything. */ });
        child.stdin.end(input);
        child.on('error', (error) => {
            running.delete(child);
            reject(error.code === 'ENOENT'
                ? new Error('Codex is not installed on this computer, or it is not on the PATH of the bridge.')
                : error);
        });
        child.on('close', (code) => {
            running.delete(child);
            resolve({ code, stdout, stderr });
        });
    });
}

// "login status" is quick, but it says no to a Codex that uses an API key from the environment or
// another provider. The slower "doctor" knows about those, so it has the last word on a no.
async function codexState() {
    try {
        if ((await codex(['login', 'status'], { timeout: 10000 })).code === 0) return { installed: true, signedIn: true };
    } catch {
        return { installed: false, signedIn: false };
    }
    try {
        const report = JSON.parse((await codex(['doctor', '--json'], { timeout: 10000 })).stdout);
        return { installed: true, signedIn: report.checks['auth.credentials'].status === 'ok' };
    } catch {
        return { installed: true, signedIn: false };
    }
}

// The newest Sol that the installed Codex offers to this person.
async function agentModel() {
    if (process.env.UAW_AGENT_MODEL) return process.env.UAW_AGENT_MODEL;
    if (newestModel) return newestModel;
    try {
        const { models } = JSON.parse((await codex(['debug', 'models'], { timeout: 20000 })).stdout);
        const version = (slug) => slug.match(/-(\d+(?:\.\d+)*)-sol$/)?.[1];
        newestModel = models
            .filter((model) => model.visibility === 'list' && version(model.slug))
            .map((model) => model.slug)
            .sort((a, b) => version(b).localeCompare(version(a), 'en', { numeric: true }))[0];
    } catch {
        /* This Codex cannot list its models. */
    }
    return newestModel || FALLBACK_MODEL;
}

// One turn of a conversation. The sandbox and the approval policy are given every time, because an
// earlier conversation does not bring them back.
async function runCodex({ directory, threadId, prompt, signal }) {
    const { code, stdout, stderr } = await codex([
        'exec',
        '--json',
        '--skip-git-repo-check',
        '--sandbox', 'workspace-write',
        '--cd', directory,
        '--model', await agentModel(),
        '--effort', EFFORT,
        // "codex --ask-for-approval never exec" does not reach exec, and exec has no such flag.
        '--config', 'approval_policy="never"',
        ...(threadId ? ['resume', threadId] : []),
        '-'
    ], { input: prompt, signal });

    const events = stdout.split('\n').flatMap((line) => {
        try {
            return [JSON.parse(line)];
        } catch {
            return [];
        }
    });
    const last = (test) => events.filter(test).at(-1);
    const started = last((event) => event.type === 'thread.started');
    const failed = last((event) => event.type === 'turn.failed');
    if (code !== 0 || failed) {
        // Codex forgets conversations: they can be deleted, or belong to another computer.
        if (threadId && !started && stderr.includes('no rollout found')) {
            return runCodex({ directory, prompt, signal });
        }
        throw new Error(
            failed?.error?.message ||
            last((event) => event.type === 'error')?.message ||
            stderr.trim().split('\n').at(-1).replace(/^Error: /, '') ||
            `Codex stopped with code ${code}.`
        );
    }
    return {
        finalResponse: last((event) => event.type === 'item.completed' && event.item?.type === 'agent_message')?.item.text || '',
        threadId: started?.thread_id || threadId || null
    };
}

function isAllowedOrigin(origin) {
    if (!origin) return true;
    if (allowedOriginList.includes(origin)) return true;
    if (origin === SITE) return true;
    return /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin);
}

function applyCors(request, response) {
    const origin = request.headers.origin;
    if (!isAllowedOrigin(origin)) return false;
    if (origin) response.setHeader('Access-Control-Allow-Origin', origin);
    response.setHeader('Vary', 'Origin');
    response.setHeader('Access-Control-Allow-Headers', 'Content-Type, Accept');
    response.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    response.setHeader('Cache-Control', 'no-store');
    return true;
}

function json(response, status, payload) {
    const body = JSON.stringify(payload);
    response.writeHead(status, {
        'Content-Type': 'application/json; charset=utf-8',
        'Content-Length': Buffer.byteLength(body)
    });
    response.end(body);
}

async function readJsonBody(request) {
    return new Promise((resolve, reject) => {
        let size = 0;
        const chunks = [];
        request.on('data', (chunk) => {
            size += chunk.length;
            if (size > MAX_BODY_BYTES) {
                reject(new Error('Request body exceeds the 8 MB limit.'));
                request.destroy();
                return;
            }
            chunks.push(chunk);
        });
        request.on('end', () => {
            try {
                resolve(JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}'));
            } catch (error) {
                reject(new Error(`Invalid JSON request: ${error.message}`));
            }
        });
        request.on('error', reject);
    });
}

function safeProjectId(value) {
    const safe = String(value || 'project').replace(/[^a-zA-Z0-9_-]/g, '-').slice(0, 80);
    return safe || 'project';
}

function validateWorkSpecText(text) {
    try {
        const documentValue = JSON.parse(text);
        const result = workspecPackage.validate(documentValue);
        return {
            validJson: true,
            valid: Boolean(result?.ok),
            problems: Array.isArray(result?.problems) ? result.problems : []
        };
    } catch (error) {
        return {
            validJson: false,
            valid: false,
            problems: [{
                metric_id: 'json.syntax',
                severity: 'error',
                title: 'Invalid JSON',
                detail: error.message,
                instance: '/'
            }]
        };
    }
}

async function prepareProjectWorkspace(payload) {
    const directory = path.join(agentWorkspaceRoot, safeProjectId(payload.projectId));
    await mkdir(directory, { recursive: true });

    const schema = await readFile(path.join(workspecPackagePath, 'v2.2.schema.json'), 'utf8');
    const readme = await readFile(path.join(workspecPackagePath, 'README.md'), 'utf8');
    const currentPath = path.join(directory, 'current.workspec.json');
    const proposalPath = path.join(directory, 'proposal.workspec.json');
    await writeFile(currentPath, payload.workSpec, 'utf8');
    await writeFile(proposalPath, payload.workSpec, 'utf8');
    await writeFile(path.join(directory, 'v2.2.schema.json'), schema, 'utf8');
    await writeFile(path.join(directory, 'WORKSPEC_REFERENCE.md'), [
        '# WorkSpec reference for the WorkSpec Studio Agent',
        '',
        'The JSON Schema in `v2.2.schema.json` and the canonical validator are authoritative.',
        'Never invent aliases or fields that conflict with those files.',
        '',
        readme
    ].join('\n'), 'utf8');

    const packageLiteral = JSON.stringify(path.join(workspecPackagePath, 'workspec-validator.js'));
    await writeFile(path.join(directory, 'validate-workspec.cjs'), `
'use strict';
const fs = require('node:fs');
const WorkSpec = require(${packageLiteral});
const target = process.argv[2] || 'proposal.workspec.json';
try {
    const value = JSON.parse(fs.readFileSync(target, 'utf8'));
    const result = WorkSpec.validate(value);
    process.stdout.write(JSON.stringify(result, null, 2) + '\\n');
    process.exit(result.ok ? 0 : 1);
} catch (error) {
    process.stderr.write(error.message + '\\n');
    process.exit(2);
}
`.trimStart(), 'utf8');

    await writeFile(path.join(directory, 'AGENTS.md'), `
# WorkSpec Studio Agent

You are operating on one browser-provided WorkSpec Studio project snapshot.

- Read \`WORKSPEC_REFERENCE.md\`, \`v2.2.schema.json\`, and \`current.workspec.json\` before proposing changes.
- The canonical validation command is: \`node validate-workspec.cjs proposal.workspec.json\`.
- Never modify \`current.workspec.json\`.
- Put the complete proposed document in \`proposal.workspec.json\`.
- Validate after every substantive edit and report remaining problems honestly.
- Preserve valid WorkSpec syntax and IDs unless the user's request requires a change.
- Do not access files outside this project workspace.
- Do not use the network.
`.trimStart(), 'utf8');

    return { directory, currentPath, proposalPath };
}

function buildPrompt(payload, validation) {
    const diagnosticSummary = validation.problems.length
        ? validation.problems.slice(0, 30).map((problem) => `- ${problem.severity || 'error'} ${problem.metric_id || ''}: ${problem.detail || problem.title}`).join('\n')
        : '- No canonical validation problems.';

    return `
Work on the WorkSpec Studio project named "${String(payload.projectName || 'Untitled project').replace(/"/g, '\\"')}".

User request:
${payload.message}

Current canonical diagnostics:
${diagnosticSummary}

Use the project files and validation command described in AGENTS.md. If the user only asks a question, explain the answer and leave proposal.workspec.json unchanged. If the user requests a project change, update proposal.workspec.json, run the canonical validator, and summarize exactly what changed and any remaining problems. Do not return the entire JSON document in your final response; the bridge reads it from disk for review.
`.trim();
}

async function runAgent(payload, signal) {
    if (!payload.message || typeof payload.message !== 'string') {
        throw new Error('A non-empty message is required.');
    }
    if (!payload.workSpec || typeof payload.workSpec !== 'string') {
        throw new Error('A WorkSpec project snapshot is required.');
    }

    const currentValidation = validateWorkSpecText(payload.workSpec);
    const workspace = await prepareProjectWorkspace(payload);
    const activities = [
        { tool: 'read_project', label: 'Read project snapshot', status: 'completed', detail: workspace.currentPath },
        { tool: 'validate_workspec', label: 'Validate current WorkSpec', status: 'completed', detail: `${currentValidation.problems.length} problem(s)` }
    ];

    // An id is only ever an id: anything else could be read as an option of the command.
    const threadId = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(payload.threadId) ? payload.threadId : null;
    activities.push({ tool: 'codex_thread', label: 'Run Codex thread', status: 'running', detail: threadId ? 'Continue project thread' : 'Start project thread' });
    const result = await runCodex({
        directory: workspace.directory,
        threadId,
        prompt: buildPrompt(payload, currentValidation),
        signal
    });
    activities[activities.length - 1].status = 'completed';

    const proposedWorkSpec = await readFile(workspace.proposalPath, 'utf8');
    const proposalChanged = proposedWorkSpec.trim() !== payload.workSpec.trim();
    const proposalValidation = validateWorkSpecText(proposedWorkSpec);
    activities.push({
        tool: 'validate_workspec',
        label: proposalChanged ? 'Validate proposed WorkSpec' : 'Confirm no document changes',
        status: proposalValidation.valid ? 'completed' : 'failed',
        detail: `${proposalValidation.problems.length} problem(s)`
    });

    return {
        finalResponse: result.finalResponse,
        threadId: result.threadId,
        proposedWorkSpec: proposalChanged && proposalValidation.validJson ? proposedWorkSpec : null,
        validation: proposalValidation,
        activities
    };
}

const server = http.createServer(async (request, response) => {
    if (!applyCors(request, response)) {
        json(response, 403, { error: 'Origin is not allowed by the UAW Agent bridge.' });
        return;
    }

    if (request.method === 'OPTIONS') {
        response.writeHead(204);
        response.end();
        return;
    }

    const url = new URL(request.url, `http://${request.headers.host || `${HOST}:${PORT}`}`);
    if (request.method === 'GET' && url.pathname === '/health') {
        const codexNow = await codexState();
        json(response, 200, {
            ok: true,
            service: 'uaw-playground-agent-bridge',
            codexAvailable: codexNow.installed,
            codexSignedIn: codexNow.signedIn,
            validator: 'packages/workspec/workspec-validator.js'
        });
        return;
    }

    if (request.method === 'POST' && url.pathname === '/v1/agent/run') {
        // Stop in Studio closes the request, and that stops Codex.
        const stopped = new AbortController();
        response.on('close', () => stopped.abort());
        try {
            const payload = await readJsonBody(request);
            const result = await runAgent(payload, stopped.signal);
            json(response, 200, result);
        } catch (error) {
            if (stopped.signal.aborted) return;
            console.error(error);
            json(response, 500, { error: error.message || 'Codex run failed.' });
        }
        return;
    }

    json(response, 404, { error: 'Not found' });
});

server.on('error', (error) => {
    console.error(error.code === 'EADDRINUSE'
        ? `Port ${PORT} is in use. The bridge may be running already. UAW_AGENT_PORT sets another port.`
        : error.message);
    process.exit(1);
});
process.on('exit', () => running.forEach((child) => child.kill()));
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => process.exit(0));

server.listen(PORT, HOST, async () => {
    console.log(`WorkSpec Studio Agent bridge: http://${HOST}:${PORT}`);
    console.log(`Project workspaces: ${agentWorkspaceRoot}`);
    const { installed, signedIn } = await codexState();
    if (!installed) console.log('Codex was not found. Install it, sign in, then start the bridge again.');
    else if (!signedIn) console.log('Codex is not signed in. Run: codex login');
    else console.log(`Codex: ${await agentModel()}, ${EFFORT} reasoning effort`);
    console.log('Press Ctrl+C to stop.');
});
