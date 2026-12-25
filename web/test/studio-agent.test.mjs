/* The Agent bridge, with a stand-in for Codex on the PATH: no account, no model, no network. */
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { createServer } from 'node:http';
import { copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { delimiter, dirname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';

const WEB = fileURLToPath(new URL('..', import.meta.url));
const BRIDGE = join(WEB, 'agent-bridge/server.mjs');
const KNOWN = '01a2aab9-d3ac-7771-a0d6-b2dca056218d';
const NEW = '01a2aab9-0000-7771-a0d6-b2dca056218d';
/* It answers like Codex 0.180, and writes down how it was called. */
const FAKE = `#!${process.execPath}
const fs = require('node:fs');
const args = process.argv.slice(2);
const say = (event) => console.log(JSON.stringify(event));
if (args[0] === 'login') process.exit(process.env.FAKE_LOGIN === 'no' ? 1 : 0);
if (args[0] === 'doctor') {
  say({ checks: { 'auth.credentials': { status: process.env.FAKE_DOCTOR || 'fail' } } });
  process.exit(0);
}
if (args[0] === 'debug') {
  if (process.env.FAKE_MODELS === 'no') process.exit(2);
  say({ models: [
    { slug: 'gpt-9.9-astra', visibility: 'list' }, { slug: 'gpt-9.2-sol', visibility: 'list' },
    { slug: 'gpt-9.10-sol', visibility: 'list' }, { slug: 'gpt-10-sol', visibility: 'hide' }
  ] });
  process.exit(0);
}
const prompt = fs.readFileSync(0, 'utf8');
fs.appendFileSync(process.env.FAKE_LOG, JSON.stringify({ args, prompt, pid: process.pid }) + '\\n');
const thread = args.includes('resume') ? args[args.indexOf('resume') + 1] : '${NEW}';
if (thread !== '${NEW}' && thread !== '${KNOWN}') {
  console.error('Error: thread/resume: thread/resume failed: no rollout found for thread id ' + thread + ' (code -32600)');
  process.exit(1);
}
say({ type: 'thread.started', thread_id: thread });
if (prompt.includes('BROKE')) {
  say({ type: 'turn.failed', error: { message: 'Your workspace is out of credits.' } });
  process.exit(1);
}
if (prompt.includes('WAIT')) setInterval(() => {}, 1000);
else {
  if (prompt.includes('RENAME')) {
    const file = require('node:path').join(args[args.indexOf('--cd') + 1], 'proposal.workspec.json');
    fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace('Before', 'After'));
  }
  say({ type: 'item.completed', item: { type: 'agent_message', text: 'First words.' } });
  say({ type: 'item.completed', item: { type: 'agent_message', text: 'The answer.' } });
  say({ type: 'turn.completed', usage: {} });
}
`;
const START = JSON.stringify({ simulation: { meta: { article_title: 'Before' } } }, null, 2);
let folder;
let bin;
let site;
before(async () => {
  folder = await mkdtemp(join(tmpdir(), 'studio-agent-'));
  bin = join(folder, 'bin');
  await mkdir(bin);
  await writeFile(join(bin, 'codex'), FAKE, { mode: 0o755 });
  /* The site, and a copy of the bridge away from the repository. */
  await copyFile(BRIDGE, join(folder, 'studio-agent.mjs'));
  site = createServer(async (request, response) => {
    /* Only files of the site. */
    const path = normalize(join(WEB, decodeURIComponent(new URL(request.url, 'http://x').pathname)));
    const body = path.startsWith(WEB) ? await readFile(path).catch(() => null) : null;
    response.writeHead(body ? 200 : 404);
    response.end(body);
  });
  await new Promise((done) => site.listen(0, '127.0.0.1', done));
});
after(async () => {
  site.closeAllConnections();
  site.close();
  await rm(folder, { recursive: true, force: true });
});

const freePort = async () => {
  const server = createServer();
  await new Promise((done) => server.listen(0, '127.0.0.1', done));
  const { port } = server.address();
  await new Promise((done) => server.close(done));
  return port;
};
/* A running bridge, how to ask it, and what the stand-in was given. */
const bridge = (name, env, run, file = () => BRIDGE) =>
  test(name, { timeout: 30000, skip: process.platform === 'win32' }, async () => {
    const port = await freePort();
    const log = join(folder, `${port}.log`);
    await writeFile(log, '');
    const { UAW_AGENT_MODEL: _model, UAW_AGENT_EFFORT: _effort, ...rest } = process.env;
    const child = spawn(process.execPath, [file()], {
      env: {
        ...rest,
        PATH: [bin, dirname(process.execPath)].join(delimiter),
        UAW_AGENT_PORT: port,
        UAW_AGENT_WORKDIR: join(folder, 'work'),
        FAKE_LOG: log,
        ...(typeof env === 'function' ? env() : env)
      }
    });
    let output = '';
    try {
      await new Promise((done, fail) => {
        const hear = (text) => (output += text).includes('Press Ctrl+C') && done();
        child.stdout.on('data', hear);
        child.stderr.on('data', hear);
        child.on('exit', () => fail(new Error(`The bridge stopped. ${output}`)));
      });
      const ask = async (path, body, options = {}) => {
        const response = await fetch(`http://127.0.0.1:${port}${path}`, {
          headers: { Origin: 'http://localhost:8000' },
          ...(body
            ? { method: 'POST', body: JSON.stringify({ projectId: 'p', workSpec: START, ...body }) }
            : {}),
          ...options
        });
        return { status: response.status, body: await response.json() };
      };
      const calls = async () => (await readFile(log, 'utf8')).split('\n').filter(Boolean).map(JSON.parse);
      await run({ ask, calls, output });
    } finally {
      child.removeAllListeners('exit');
      child.kill();
      await new Promise((done) =>
        child.exitCode != null || child.signalCode ? done() : child.on('exit', done)
      );
    }
  });
const RUN = '/v1/agent/run';

bridge(
  'the bridge runs the installed Codex in its sandbox, on the newest Sol',
  {},
  async ({ ask, calls }) => {
    const message = 'RENAME it; $(touch x) "quoted" --yolo';
    const { status, body } = await ask(RUN, { message });
    assert.equal(status, 200);
    assert.equal(body.finalResponse, 'The answer.');
    assert.equal(body.threadId, NEW);
    assert.match(body.proposedWorkSpec, /After/);
    const [{ args, prompt }] = await calls();
    assert.deepEqual(args, [
      ...['exec', '--json', '--skip-git-repo-check', '--sandbox', 'workspace-write'],
      ...['--cd', join(folder, 'work', 'p'), '--model', 'gpt-9.10-sol', '--effort', 'medium'],
      ...['--config', 'approval_policy="never"', '-']
    ]);
    assert.ok(prompt.includes(message));
  }
);
bridge('a conversation continues by its id, and only by an id', {}, async ({ ask, calls }) => {
  const known = await ask(RUN, { message: 'Again', threadId: KNOWN });
  assert.equal(known.body.threadId, KNOWN);
  assert.equal(known.body.proposedWorkSpec, null);
  const option = await ask(RUN, { message: 'Again', threadId: '--dangerously-bypass-approvals-and-sandbox' });
  assert.equal(option.body.threadId, NEW);
  const forgotten = await ask(RUN, { message: 'Again', threadId: KNOWN.replaceAll('a', 'b') });
  assert.equal(forgotten.body.threadId, NEW);
  const ends = (await calls()).map(({ args }) => args.slice(args.indexOf('--config') + 2));
  assert.deepEqual(ends, [['resume', KNOWN, '-'], ['-'], ['resume', KNOWN.replaceAll('a', 'b'), '-'], ['-']]);
  for (const { args } of await calls()) assert.equal(args[args.indexOf('--sandbox') + 1], 'workspace-write');
});
bridge(
  'a valid project is called valid, by the bridge and by the tool Codex is given',
  {},
  async ({ ask }) => {
    const library = JSON.parse(await readFile(join(WEB, 'assets/static/simulation-library.json'), 'utf8'));
    const [sample] = library.simulations;
    const workSpec = JSON.stringify({ simulation: sample.simulation });
    const { body } = await ask(RUN, { projectId: 'valid', message: 'Hello', workSpec });
    assert.equal(body.validation.valid, true);
    assert.equal(body.activities.at(-1).status, 'completed');
    const check = () =>
      spawnSync(process.execPath, ['validate-workspec.cjs'], { cwd: join(folder, 'work/valid') }).status;
    assert.equal(check(), 0);
    await writeFile(join(folder, 'work/valid/proposal.workspec.json'), START);
    assert.equal(check(), 1);
  }
);
bridge('it says what went wrong, refuses other sites, and stops when asked', {}, async ({ ask, calls }) => {
  const broke = await ask(RUN, { message: 'BROKE' });
  assert.deepEqual([broke.status, broke.body.error], [500, 'Your workspace is out of credits.']);
  const other = await ask('/health', null, { headers: { Origin: 'https://example.com' } });
  assert.equal(other.status, 403);
  await assert.rejects(ask(RUN, { message: 'WAIT' }, { signal: AbortSignal.timeout(500) }), /Timeout|abort/i);
  /* A request that is stopped stops Codex too. */
  const { pid } = (await calls()).at(-1);
  await new Promise((done) => setTimeout(done, 300));
  assert.throws(() => process.kill(pid, 0), { code: 'ESRCH' });
  assert.equal((await ask(RUN, { message: 'Hello' })).status, 200);
});
bridge(
  'the model and the effort can be chosen',
  { UAW_AGENT_MODEL: 'some-model', UAW_AGENT_EFFORT: 'low' },
  async ({ ask, calls }) => {
    await ask(RUN, { message: 'Hello' });
    const [{ args }] = await calls();
    assert.deepEqual(args.slice(args.indexOf('--model'), args.indexOf('--config')), [
      ...['--model', 'some-model', '--effort', 'low']
    ]);
  }
);
bridge(
  'a Codex that cannot list its models gets the pinned one',
  { FAKE_MODELS: 'no' },
  async ({ output }) => {
    const pinned = (await readFile(BRIDGE, 'utf8')).match(/FALLBACK_MODEL = '(.+)'/)[1];
    assert.ok(output.includes(`Codex: ${pinned}, medium`), output);
  }
);
const health = async ({ ask }) => {
  const { body } = await ask('/health');
  return [body.codexAvailable, body.codexSignedIn];
};
bridge('health: ready', {}, async (it) => assert.deepEqual(await health(it), [true, true]));
bridge('health: not signed in', { FAKE_LOGIN: 'no' }, async (it) =>
  assert.deepEqual(await health(it), [true, false])
);
bridge('health: a key or another provider', { FAKE_LOGIN: 'no', FAKE_DOCTOR: 'ok' }, async (it) =>
  assert.deepEqual(await health(it), [true, true])
);
bridge('health: no Codex', { PATH: '/nowhere' }, async (it) => {
  assert.deepEqual(await health(it), [false, false]);
  assert.match((await it.ask(RUN, { message: 'Hello' })).body.error, /not installed/);
});
bridge(
  'one downloaded file is a whole bridge',
  () => ({ UAW_AGENT_SITE: `http://127.0.0.1:${site.address().port}` }),
  async ({ ask }) => {
    const { status, body } = await ask(RUN, { message: 'RENAME' });
    assert.equal(status, 200);
    assert.match(body.proposedWorkSpec, /After/);
    assert.ok(
      body.validation.problems.some((problem) => problem.metric_id),
      'The validator did not run'
    );
  },
  () => join(folder, 'studio-agent.mjs')
);
