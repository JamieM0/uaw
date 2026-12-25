/* The Agent: a conversation about the open project with Codex, through a small program on this computer.
   It never edits. It proposes a new Starting State, which is checked and shown as a diff first. */
import { btn, icon, field, input } from '../ui.js';
import { studio, store, change, recompute, render, undo } from '../session.js';
import { isValid } from '../run.js';
import { parse } from '../source-tools.js';
import { commitAll } from '../source.js';
import { plural } from '../format.js';
import { html, $ } from '../html.js';
import { dialog, toast } from '../layers.js';
import { diff } from '../source-diff.js';

const ENDPOINT = 'http://127.0.0.1:4317';
const CODEX = 'https://github.com/openai/codex#installing-and-running-codex-cli';
/* The bridge is one file. A copy of the source has it, and the site serves it to everyone else. */
const START = /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname)
  ? 'node web/agent-bridge/server.mjs'
  : 'curl -fsSL https://universalautomation.wiki/agent-bridge/server.mjs -o studio-agent.mjs && node studio-agent.mjs';
const PROMPTS = [
  [
    'Explain this project',
    'Explain the current WorkSpec and identify the most important missing information.'
  ],
  ['Fix its problems', 'Validate the current WorkSpec and propose fixes for every error.'],
  [
    'Look for waiting and clashes',
    'Inspect the schedule for conflicts, unnecessary waiting and resource bottlenecks.'
  ]
];
/* unknown, checking, off (nothing answered), no-codex, signed-out, or on. */
let link = 'unknown';
let busy = null;
let draft = '';
const endpoint = () => studio.project?.settings?.agentEndpoint || ENDPOINT;
const talk = () => studio.project.settings.agentConversation || { threadId: null, messages: [] };
/* Kept with the project, but not a change to it: talking about a sample does not make a copy of it. */
const keep = (settings) => {
  studio.project.settings = { ...studio.project.settings, ...settings };
  store.touch({ quiet: true });
};
const say = (message) => {
  const conversation = talk();
  keep({
    agentConversation: {
      ...conversation,
      messages: [
        ...conversation.messages,
        { id: store.id(), createdAt: new Date().toISOString(), ...message }
      ].slice(-60)
    }
  });
  render();
  requestAnimationFrame(() => {
    const n = $('.said');
    if (n) n.scrollTop = n.scrollHeight;
  });
};

export function agent() {
  const { messages } = talk();
  const on = link === 'on';
  if (link === 'unknown' && messages.length) connect();
  return html`<div class="talk">
    ${on ? '' : html`<div class="sec">${link === 'checking' ? html`<p>Looking for the bridge.</p>` : setup()}</div>`}
    <ul class="said" aria-live="polite">
      ${
        messages.length
          ? messages.map((message, index) => line(message, index))
          : html`<li>
              <p>
                Ask about this project, or ask for a change. The Agent gets a copy of the Starting State. You
                see every change it proposes before anything is replaced.
              </p>
              <div class="asks">
                ${PROMPTS.map(([conversation], index) =>
                  btn('agent-prompt', conversation, { cls: 'line', arg: index, disabled: !on })
                )}
              </div>
            </li>`
      }${busy ? html`<li><p class="soft">Working on it</p></li>` : ''}
    </ul>
    <form class="ask-box" data-ask>
      <textarea
        class="input"
        rows="3"
        data-live="agent-draft"
        aria-label="Message to the Agent"
        placeholder="${on ? 'Ask, or describe a change' : 'Connect first'}"
        ${on ? '' : html`disabled`}
      >
${draft}</textarea>
      <div class="acts">
        <span class="soft">Nothing changes until you accept it</span
        >${busy ? btn('agent-stop', 'Stop', { cls: 'line' }) : btn('agent-send', 'Send', { cls: 'main', disabled: !on })}
      </div>
    </form>
  </div>`;
}
const command = (text) =>
  html`<div class="command">
    <code>${text}</code>${btn('agent-copy', '', { icon: 'copy', label: 'Copy the command', arg: text })}
  </div>`;
const codexPage = (text) => html`<a href="${CODEX}" target="_blank" rel="noopener">${text}</a>`;
/* What is missing, and the one thing to do about it. */
const setup = () =>
  html`${
      link === 'no-codex'
        ? html`<p>
            The bridge is running, but it cannot find Codex. ${codexPage('Install Codex')} and sign in, then
            start the bridge again from a new terminal.
          </p>`
        : link === 'signed-out'
          ? html`<p>
                The bridge is running, but Codex is not signed in. Run this in a terminal, then connect.
              </p>
              ${command('codex login')}`
          : html`<p>
                The Agent is your own Codex. A small program, the bridge, connects Studio to it. The bridge
                runs on this computer and uses your Codex account.
              </p>
              <p>
                ${link === 'off' ? html`<b>Nothing answered at ${endpoint()}.</b> ` : ''}${
                  START.startsWith('node')
                    ? 'Run this from the top folder of the source code, then connect.'
                    : 'Run this in a terminal, then connect.'
                }
              </p>
              ${command(START)}
              <p class="soft">
                No Codex yet? ${codexPage('Install it')} and sign in first. The bridge also needs Node.js.
              </p>`
    }
    <div class="acts">
      ${btn('agent-connect', 'Connect', { cls: 'main' })}${btn('agent-address', 'Change the address', { cls: 'line' })}
    </div>`;
/* Text from the Agent is text. Only \`code\` is given a style. */
const words = (text) =>
  String(text || '')
    .split(/(`[^`\n]+`)/)
    .map((conversation) =>
      /^`.+`$/.test(conversation) ? html`<code>${conversation.slice(1, -1)}</code>` : conversation
    );
const line = (message, index) =>
  message.role === 'user'
    ? html`<li class="me"><p>${message.content}</p></li>`
    : html`<li>
        <p>${words(message.content)}</p>
        ${
          message.activities?.length
            ? html`<details class="work-log">
                <summary>${plural(message.activities.length, 'step')}</summary>
                <ul>
                  ${message.activities.map(
                    (a) =>
                      html`<li>
                        ${a.label || a.tool}${a.status === 'failed' ? ', failed' : ''}${a.detail ? html`<pre>${a.detail}</pre>` : ''}
                      </li>`
                  )}
                </ul>
              </details>`
            : ''
        }${
          message.proposedWorkSpec
            ? html`<div class="offer">
                <p>${message.proposalSummary || 'It proposes changes to the Starting State.'}</p>
                <div class="acts">
                  ${btn('agent-review', 'Review changes', {
                    cls: 'main',
                    arg: index
                  })}${btn('agent-reject', 'Dismiss', { cls: 'line', arg: index })}
                </div>
              </div>`
            : message.outcome
              ? html`<p class="soft">${message.outcome}</p>`
              : ''
        }
      </li>`;

async function connect() {
  link = 'checking';
  let found = 'off';
  try {
    /* A computer that does not run it says so at once. The time is for a browser that asks permission. */
    const response = await fetch(`${endpoint()}/health`, {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(20000)
    });
    const health = response.ok && (await response.json());
    if (health)
      found =
        health.codexAvailable === false ? 'no-codex' : health.codexSignedIn === false ? 'signed-out' : 'on';
  } catch {
    /* Not running. */
  }
  link = found;
  render();
}
const summary = (was, next) => {
  const before = was.split('\n');
  const b = new Set(next.split('\n'));
  const had = new Set(before);
  const n = [...b].filter((l) => !had.has(l)).length + before.filter((l) => !b.has(l)).length;
  return n
    ? `It proposes changes to about ${plural(n, 'line')} of the Starting State.`
    : 'It proposes the same Starting State.';
};
async function send(text = draft) {
  const message = text.trim();
  if (!message || busy) return;
  commitAll();
  draft = '';
  const { threadId } = talk();
  const workSpec = studio.project.files.start;
  const project = studio.project;
  busy = new AbortController();
  say({ role: 'user', content: message });
  let reply;
  try {
    const response = await fetch(`${endpoint()}/v1/agent/run`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({
        projectId: project.id,
        projectName: project.name,
        threadId,
        message,
        workSpec,
        workspace: studio.screen
      }),
      signal: busy.signal
    });
    const got = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(got.error || `The Agent answered with an error (${response.status}).`);
    reply = {
      role: 'assistant',
      content: got.finalResponse || 'Done.',
      activities: got.activities || [],
      proposedWorkSpec: got.proposedWorkSpec || null,
      ...(got.proposedWorkSpec ? { proposalSummary: summary(workSpec, got.proposedWorkSpec) } : {})
    };
    if (project === studio.project)
      keep({ agentConversation: { ...talk(), threadId: got.threadId || threadId } });
  } catch (error) {
    if (error.name === 'TypeError') link = 'off';
    reply = {
      role: 'assistant',
      content:
        error.name === 'AbortError'
          ? 'Stopped.'
          : error.name === 'TypeError'
            ? 'The bridge stopped answering. Start it again, then connect.'
            : `That did not work. ${error.message}`
    };
  }
  busy = null;
  if (project === studio.project) say(reply);
  else render();
}
const settle = (at, outcome) => {
  const conversation = talk();
  keep({
    agentConversation: {
      ...conversation,
      messages: conversation.messages.map((message, index) =>
        index === +at ? { ...message, proposedWorkSpec: null, outcome } : message
      )
    }
  });
  render();
};
function review(index) {
  const next = talk().messages[index]?.proposedWorkSpec;
  if (!next) return;
  commitAll();
  let errors = [];
  let doc;
  try {
    doc = parse(next);
    errors = (globalThis.WorkSpecValidator.validate(doc)?.problems || []).filter(
      (problem) => problem.severity === 'error'
    );
  } catch (error) {
    errors = [{ detail: `It is not valid JSON. ${error.message}` }];
  }
  const handle = dialog({
    title: 'Changes from the Agent',
    cls: 'wide',
    body: html`${
        errors.length
          ? html`<p class="result bad">
              ${icon('problem')}Studio cannot accept this version. ${errors[0].detail}
            </p>`
          : html`<p class="result">
              ${icon('check')}The new version passes every check of the Starting State.
            </p>`
      }
      <div class="diff" data-diff></div>`,
    foot: html`${btn('dismiss', 'Not now', { cls: 'line' })}${btn(null, 'Accept changes', {
      cls: 'main',
      type: 'submit',
      disabled: errors.length > 0
    })}`,
    submit: async () => {
      if (errors.length || !isValid(next)) return false;
      if (studio.project.place !== 'sample') await store.checkpoint('Before Agent changes').catch(() => {});
      change({ start: next });
      recompute();
      settle(index, 'You accepted these changes.');
      toast('Changes accepted.', { text: 'Undo', run: undo });
      return true;
    }
  });
  const close = diff($('[data-diff]', handle.node), studio.project.files.start, next);
  handle.done.then(close);
}
const address = () =>
  dialog({
    title: 'Where the Agent runs',
    body: field('Address', input(null, endpoint(), { name: 'url', type: 'url', focus: true }), {
      hint: 'Your project is sent to this address when you ask something, so use one you control.'
    }),
    foot: html`${btn('dismiss', 'Cancel', { cls: 'line' })}${btn(null, 'Connect', { cls: 'main', type: 'submit' })}`,
    submit: (data, handle) => {
      let url;
      try {
        url = new URL(String(data.get('url')).trim());
        if (!/^https?:$/.test(url.protocol)) throw 0;
      } catch {
        return handle.wrong('url', 'Enter an address such as http://127.0.0.1:4317.');
      }
      keep({ agentEndpoint: url.href.replace(/\/$/, '') });
      connect();
      render();
      return true;
    }
  });

export const forget = () => {
  busy?.abort();
  busy = null;
  link = 'unknown';
  draft = '';
};
export const keys = (event) => {
  if (event.key !== 'Enter' || !(event.metaKey || event.ctrlKey) || !event.target.closest?.('.ask-box'))
    return false;
  event.preventDefault();
  draft = event.target.value;
  event.target.blur();
  send();
  return true;
};
const copy = async (text) => {
  try {
    await navigator.clipboard.writeText(text);
    toast('Command copied.');
  } catch {
    toast('The browser did not allow a copy. Select the command and copy it.');
  }
};
export const acts = {
  'agent-copy': copy,
  'agent-connect': connect,
  'agent-address': address,
  'agent-send': () => send(),
  'agent-prompt': (i) => send(PROMPTS[i][1]),
  'agent-stop': () => busy?.abort(),
  'agent-review': (i) => review(+i),
  'agent-reject': (i) => settle(i, 'You dismissed these changes.')
};
export const sets = {
  'agent-draft': (value) => {
    draft = value;
  }
};
