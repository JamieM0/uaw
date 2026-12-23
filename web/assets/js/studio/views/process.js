/* Process: every task in the order it happens. */
import { html, btn, icon, select, empty } from '../ui.js';
import { S } from '../session.js';
import { label, status, STATUS_WORDS } from '../model.js';
import { picked, ring, who } from '../parts.js';
import { humanise, listed, lower, minutes, plural } from '../format.js';
import { clockAt } from '../calendar.js';

export const findBox = (view, what) =>
  html`<label class="search"
    >${icon('search')}<input
      class="input"
      type="search"
      data-live="find"
      data-arg="${view}"
      value="${S.find[view]}"
      placeholder="Find ${what}"
      aria-label="Find ${what}"
  /></label>`;
export const tools = (m) =>
  html`${findBox('process', 'a task')}${m.performers.length > 1 ? select('filter', [['', 'Everyone'], ...m.performers.map((p) => [p.id, p.name])], S.types.process, { arg: 'process', label: 'Show tasks for' }) : ''}${btn('add-task', 'Add task', { icon: 'plus', cls: 'line' })}`;
const starts = (m, t) => {
  const names = (ids) => ids.map((id) => lower(m.taskById.get(id)?.name || humanise(id)));
  if (t.all.length || t.any.length)
    return `After ${[t.all.length && listed(names(t.all)), t.any.length && `any of ${listed(names(t.any))}`].filter(Boolean).join(', and ')}`;
  return t.fixed ? 'At a set time' : 'When it can';
};
export function process(m) {
  if (!m.tasks.length)
    return html`<div class="work">
      ${empty('What happens first?', 'A task is one piece of work: who does it, when it starts and how long it takes. Tasks can wait for each other, so the schedule works itself out.', html`${btn('add-task', 'Add task', { icon: 'plus', cls: 'main' })}${btn('view-model', 'Add people and things', { cls: 'line', arg: 'objects' })}`)}
    </div>`;
  const q = S.find.process.trim().toLowerCase(),
    list = m.tasks.filter(
      (t) =>
        (!q || `${t.name} ${t.id} ${t.performer} ${t.raw.description || ''}`.toLowerCase().includes(q)) &&
        (!S.types.process || t.by === S.types.process)
    );
  if (!list.length)
    return html`<div class="work">
      ${empty('No tasks match', q ? `Nothing here is called “${S.find.process.trim()}”.` : 'This performer has no tasks.', btn('clear-find', 'Show all tasks', { cls: 'line', arg: 'process' }))}
    </div>`;
  return html`<div class="work">
    <table class="table">
      <caption class="sr">
        Tasks in the order they start, with their status at ${label(m, S.t)}
      </caption>
      <colgroup>
        <col />
        <col class="c-perf" />
        <col class="c-when opt" />
        <col class="c-short opt fold" />
        <col class="c-mid opt slim" />
        <col class="c-short opt fold" />
      </colgroup>
      <thead>
        <tr>
          <th scope="col">Task</th>
          <th scope="col">Performer</th>
          <th scope="col" class="opt">When</th>
          <th scope="col" class="opt fold">Duration</th>
          <th scope="col" class="opt slim">Starts</th>
          <th scope="col" class="opt fold">Changes</th>
        </tr>
      </thead>
      <tbody>
        ${list.map(
          (t) =>
            html`<tr data-key="${t.id}" aria-selected="${String(picked('task', t.id))}">
              <td>
                <button type="button" class="rowlink" data-act="select-task" data-arg="${t.id}">
                  ${ring(t, S.t)}<span class="cut" title="${t.name}"
                    >${t.emoji ? `${t.emoji} ` : ''}${t.name}</span
                  >
                </button>
              </td>
              <td title="${t.performer}">
                <span class="pair">${who(t.who)}<span class="cut">${t.performer}</span></span>
              </td>
              <td class="opt">
                ${!t.ok ? html`<span class="faint">${STATUS_WORDS[status(t, S.t)]}</span>` : m.multi ? label(m, t.start) : `${clockAt(m.frame, t.start)} to ${clockAt(m.frame, t.end)}`}
              </td>
              <td class="opt fold">${t.ok ? minutes(t.end - t.start) : ''}</td>
              <td class="opt slim soft" title="${starts(m, t)}">${starts(m, t)}</td>
              <td class="opt fold">
                ${t.source ? html`<button type="button" class="link" data-act="edit-changes" data-arg="${t.id}">${t.effects ? plural(t.effects, 'effect') : 'Open'}</button>` : html`<span class="faint">None</span>`}
              </td>
            </tr>`
        )}
      </tbody>
    </table>
    <button type="button" class="addrow" data-act="add-task">${icon('plus')}Add task</button>
  </div>`;
}
