/* Moving an older project to WorkSpec 2.2, after showing exactly what changes. */
import { html, btn, dialog, group, icon, toast, $ } from '../ui.js';
import { S, store, change, recompute, render } from '../session.js';
import { diff } from '../source.js';
import { upgrade } from '../upgrade.js';
import { humanise, listed } from '../format.js';

/* A file kept on one line is laid out first, or everything would look changed. */
const laid = (text) => {
  if (text.trim().includes('\n')) return text;
  try {
    return JSON.stringify(JSON.parse(text), null, 2);
  } catch {
    return text;
  }
};
function updateVersion() {
  let r;
  try {
    r = upgrade(S.project.files, S.project.seed);
  } catch (e) {
    return dialog({
      title: 'This project cannot be updated yet',
      body: html`<p>
        ${e.line ? `Line ${e.line} of the Starting State has a mistake. ${e.message}` : e.message}
      </p>`,
      foot: btn('dismiss', 'Close', { cls: 'main', focus: true })
    });
  }
  const files = S.project.files;
  const moved = r.changes !== files.changes;
  const nothing = r.start === files.start && !moved;
  const blocked = r.same === false;
  let close = () => {};
  const names =
    listed(r.stuck.slice(0, 4).map(humanise)) + (r.stuck.length > 4 ? ` and ${r.stuck.length - 4} more` : '');
  if (nothing)
    return dialog({
      title: 'This one needs a person',
      body: html`<p>
        WorkSpec 2.2 keeps effects in Changes.
        ${r.stuck.length ? `${names} ${r.stuck.length > 1 ? 'use' : 'uses'} conditions or calculated values that Studio cannot rewrite for you.` : 'This project uses features Studio cannot rewrite for you.'}
        It keeps working as it is, in WorkSpec ${r.to}.
      </p>`,
      foot: btn('dismiss', 'Close', { cls: 'main', focus: true })
    });
  const show = async (which) => {
    const box = $('[data-diff]', d.node);
    close();
    close = await diff(
      box,
      which === 'start' ? laid(files.start) : files.changes,
      which === 'start' ? r.start : r.changes,
      which === 'start' ? 'json' : 'javascript'
    );
  };
  const d = dialog({
    title: `Update to WorkSpec ${r.to}`,
    cls: 'wide',
    body: html`<ul class="advice">
        ${r.notes.map((n) => html`<li>${n}</li>`)}
      </ul>
      ${r.stuck.length ? html`<p>${names} ${r.stuck.length > 1 ? 'keep' : 'keeps'} effects Studio cannot rewrite, so the project stops at ${r.to}, which Studio still runs.</p>` : ''}
      <p class="result ${blocked ? 'bad' : ''}">
        ${blocked ? html`${icon('problem')}The run is not the same after the update. Check the result before you keep it.` : r.same ? html`${icon('check')}Studio ran both versions. Every value at every moment is the same.` : html`${icon('info')}WorkSpec 1 has no run to compare with, so check the result.`}
      </p>
      ${group(
        'What changes',
        html`${moved ? html`<div class="pick" role="group">${btn('which', 'Starting State', { arg: 'start', pressed: true })}${btn('which', 'Changes', { arg: 'changes', pressed: false })}</div>` : ''}
          <div class="diff" data-diff></div>`
      )}`,
    foot: html`${btn('dismiss', 'Not now', { cls: 'line' })}${btn(null, 'Update project', { cls: 'main', type: 'submit', focus: true })}`,
    on: {
      which: (id, el) => {
        for (const b of el.parentElement.children) b.setAttribute('aria-pressed', String(b === el));
        show(id);
      }
    },
    submit: async () => {
      const next = { start: r.start, changes: r.changes };
      if (S.project.place !== 'sample') await store.checkpoint(`Before WorkSpec ${r.to}`).catch(() => {});
      change(next);
      recompute();
      render();
      toast(`Updated to WorkSpec ${r.to}. The earlier version is kept as a checkpoint.`);
      return true;
    }
  });
  show('start');
  d.done.then(() => close());
}
export const acts = { 'update-version': updateVersion };
