/* The Agent: a conversation about the open project with Codex, through a small program on this computer.
   It never edits. It proposes a new Starting State, which is checked and shown as a diff first. */
import { html, btn, icon, dialog, field, input, toast, $ } from '../ui.js';
import { S, store, change, recompute, render, undo } from '../session.js';
import { isValid } from '../run.js';
import { parse } from '../source-tools.js';
import { commitAll, diff } from '../source.js';
import { plural } from '../format.js';

const ENDPOINT = 'http://127.0.0.1:4317';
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
let link = 'unknown';
let busy = null;
let draft = '';
const endpoint = () => S.project?.settings?.agentEndpoint || ENDPOINT;
const talk = () => S.project.settings.agentConversation || { threadId: null, messages: [] };
/* Kept with the project, but not a change to it: talking about a sample does not make a copy of it. */
const keep = (settings) => {
  S.project.settings = { ...S.project.settings, ...settings };
  store.touch({ quiet: true });
};
const say = (message) => {
  const t = talk();
  keep({
    agentConversation: {
      ...t,
      messages: [...t.messages, { id: store.id(), createdAt: new Date().toISOString(), ...message }].slice(
        -60
      )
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
    ${
      on
        ? ''
        : html`<div class="sec">
            <p>
              ${link === 'checking' ? 'Looking for the Agent on this computer.' : link === 'unknown' ? 'The Agent runs on your own computer. Start it, then connect.' : 'The Agent did not answer. Check that it is running.'}
            </p>
            ${
              link === 'checking'
                ? ''
                : html`<ol class="steps">
                      <li>In the project’s source folder, open <code>web/agent-bridge</code>.</li>
                      <li>Run <code>npm install</code>, then <code>npm start</code>.</li>
                    </ol>
                    <div class="acts">
                      ${btn('agent-connect', 'Connect', { cls: 'main' })}${btn('agent-address', 'Change the address', { cls: 'line' })}
                    </div>`
            }
          </div>`
    }
    <ul class="said" aria-live="polite">
      ${
        messages.length
          ? messages.map((m, i) => line(m, i))
          : html`<li>
              <p>
                Ask about this project, or ask for a change. The Agent gets a copy of the Starting State. You
                see every change it proposes before anything is replaced.
              </p>
              <div class="asks">
                ${PROMPTS.map(([t], i) => btn('agent-prompt', t, { cls: 'line', arg: i, disabled: !on }))}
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
/* Text from the Agent is text. Only \`code\` is given a style. */
const words = (text) =>
  String(text || '')
    .split(/(`[^`\n]+`)/)
    .map((t) => (/^`.+`$/.test(t) ? html`<code>${t.slice(1, -1)}</code>` : t));
const line = (m, i) =>
  m.role === 'user'
    ? html`<li class="me"><p>${m.content}</p></li>`
    : html`<li>
        <p>${words(m.content)}</p>
        ${
          m.activities?.length
            ? html`<details class="work-log">
                <summary>${plural(m.activities.length, 'step')}</summary>
                <ul>
                  ${m.activities.map((a) => html`<li>${a.label || a.tool}${a.status === 'failed' ? ', failed' : ''}${a.detail ? html`<pre>${a.detail}</pre>` : ''}</li>`)}
                </ul>
              </details>`
            : ''
        }${
          m.proposedWorkSpec
            ? html`<div class="offer">
                <p>${m.proposalSummary || 'It proposes changes to the Starting State.'}</p>
                <div class="acts">
                  ${btn('agent-review', 'Review changes', { cls: 'main', arg: i })}${btn('agent-reject', 'Dismiss', { cls: 'line', arg: i })}
                </div>
              </div>`
            : m.outcome
              ? html`<p class="soft">${m.outcome}</p>`
              : ''
        }
      </li>`;

async function connect() {
  link = 'checking';
  let ok = false;
  try {
    const r = await fetch(`${endpoint()}/health`, {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(2200)
    });
    const h = r.ok && (await r.json());
    ok = Boolean(h);
    if (h?.codexAvailable === false) toast('The Agent is running, but Codex is not installed or signed in.');
  } catch {
    /* Not running. */
  }
  link = ok ? 'on' : 'off';
  render();
}
const summary = (was, next) => {
  const a = was.split('\n');
  const b = new Set(next.split('\n'));
  const had = new Set(a);
  const n = [...b].filter((l) => !had.has(l)).length + a.filter((l) => !b.has(l)).length;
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
  const workSpec = S.project.files.start;
  const project = S.project;
  busy = new AbortController();
  say({ role: 'user', content: message });
  let reply;
  try {
    const r = await fetch(`${endpoint()}/v1/agent/run`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({
        projectId: project.id,
        projectName: project.name,
        threadId,
        message,
        workSpec,
        workspace: S.screen
      }),
      signal: busy.signal
    });
    const got = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(got.error || `The Agent answered with an error (${r.status}).`);
    reply = {
      role: 'assistant',
      content: got.finalResponse || 'Done.',
      activities: got.activities || [],
      proposedWorkSpec: got.proposedWorkSpec || null,
      ...(got.proposedWorkSpec ? { proposalSummary: summary(workSpec, got.proposedWorkSpec) } : {})
    };
    if (project === S.project) keep({ agentConversation: { ...talk(), threadId: got.threadId || threadId } });
  } catch (e) {
    if (e.name === 'TypeError') link = 'off';
    reply = {
      role: 'assistant',
      content:
        e.name === 'AbortError'
          ? 'Stopped.'
          : e.name === 'TypeError'
            ? 'The Agent stopped answering. Start it again, then connect.'
            : `That did not work. ${e.message}`
    };
  }
  busy = null;
  if (project === S.project) say(reply);
  else render();
}
const settle = (i, outcome) => {
  const t = talk();
  keep({
    agentConversation: {
      ...t,
      messages: t.messages.map((m, n) => (n === +i ? { ...m, proposedWorkSpec: null, outcome } : m))
    }
  });
  render();
};
function review(i) {
  const next = talk().messages[i]?.proposedWorkSpec;
  if (!next) return;
  commitAll();
  let errors = [];
  let doc;
  let close = () => {};
  try {
    doc = parse(next);
    errors = (globalThis.WorkSpecValidator.validate(doc)?.problems || []).filter(
      (p) => p.severity === 'error'
    );
  } catch (e) {
    errors = [{ detail: `It is not valid JSON. ${e.message}` }];
  }
  const d = dialog({
    title: 'Changes from the Agent',
    cls: 'wide',
    body: html`${errors.length ? html`<p class="result bad">${icon('problem')}Studio cannot accept this version. ${errors[0].detail}</p>` : html`<p class="result">${icon('check')}The new version passes every check of the Starting State.</p>`}
      <div class="diff" data-diff></div>`,
    foot: html`${btn('dismiss', 'Not now', { cls: 'line' })}${btn(null, 'Accept changes', { cls: 'main', type: 'submit', disabled: errors.length > 0 })}`,
    submit: async () => {
      if (errors.length || !isValid(next)) return false;
      if (S.project.place !== 'sample') await store.checkpoint('Before Agent changes').catch(() => {});
      change({ start: next });
      recompute();
      settle(i, 'You accepted these changes.');
      toast('Changes accepted.', { text: 'Undo', run: undo });
      return true;
    }
  });
  diff($('[data-diff]', d.node), S.project.files.start, next).then((c) => {
    close = c;
  });
  d.done.then(() => close());
}
const address = () =>
  dialog({
    title: 'Where the Agent runs',
    body: field('Address', input(null, endpoint(), { name: 'url', type: 'url', focus: true }), {
      hint: 'Your project is sent to this address when you ask something, so use one you control.'
    }),
    foot: html`${btn('dismiss', 'Cancel', { cls: 'line' })}${btn(null, 'Connect', { cls: 'main', type: 'submit' })}`,
    submit: (data, d) => {
      let url;
      try {
        url = new URL(String(data.get('url')).trim());
        if (!/^https?:$/.test(url.protocol)) throw 0;
      } catch {
        d.error('Enter an address such as http://127.0.0.1:4317.');
        return false;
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
export const keys = (e) => {
  if (e.key !== 'Enter' || !(e.metaKey || e.ctrlKey) || !e.target.closest?.('.ask-box')) return false;
  e.preventDefault();
  draft = e.target.value;
  e.target.blur();
  send();
  return true;
};
export const acts = {
  'agent-connect': connect,
  'agent-address': address,
  'agent-send': () => send(),
  'agent-prompt': (i) => send(PROMPTS[i][1]),
  'agent-stop': () => busy?.abort(),
  'agent-review': (i) => review(+i),
  'agent-reject': (i) => settle(i, 'You dismissed these changes.')
};
export const sets = {
  'agent-draft': (v) => {
    draft = v;
  }
};
