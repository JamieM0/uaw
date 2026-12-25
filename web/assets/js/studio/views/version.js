/* Moving an older project to WorkSpec 2.2, after showing exactly what changes. */
import { btn, group, icon } from '../ui.js';
import { studio, store, change, recompute, render } from '../session.js';
import { upgrade } from '../upgrade.js';
import { humanise, listed } from '../format.js';
import { html, $ } from '../html.js';
import { dialog, toast } from '../layers.js';
import { diff } from '../source-diff.js';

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
  let response;
  try {
    response = upgrade(studio.project.files, studio.project.seed);
  } catch (error) {
    return dialog({
      title: 'This project cannot be updated yet',
      body: html`<p>
        ${error.line ? `Line ${error.line} of the Starting State has a mistake. ${error.message}` : error.message}
      </p>`,
      foot: btn('dismiss', 'Close', { cls: 'main', focus: true })
    });
  }
  const files = studio.project.files;
  const moved = response.changes !== files.changes;
  const nothing = response.start === files.start && !moved;
  const blocked = response.same === false;
  let close = () => {};
  const names =
    listed(response.stuck.slice(0, 4).map(humanise)) +
    (response.stuck.length > 4 ? ` and ${response.stuck.length - 4} more` : '');
  if (nothing)
    return dialog({
      title: 'This one needs a person',
      body: html`<p>
        WorkSpec 2.2 keeps effects in Changes.
        ${
          response.stuck.length
            ? `${names} ${response.stuck.length > 1 ? 'use' : 'uses'} conditions or calculated values that Studio cannot rewrite for you.`
            : 'This project uses features Studio cannot rewrite for you.'
        }
        It keeps working as it is, in WorkSpec ${response.to}.
      </p>`,
      foot: btn('dismiss', 'Close', { cls: 'main', focus: true })
    });
  const show = (which) => {
    const box = $('[data-diff]', handle.node);
    close();
    close = diff(
      box,
      which === 'start' ? laid(files.start) : files.changes,
      which === 'start' ? response.start : response.changes,
      which === 'start' ? 'json' : 'javascript'
    );
  };
  const handle = dialog({
    title: `Update to WorkSpec ${response.to}`,
    cls: 'wide',
    body: html`<ul class="advice">
        ${response.notes.map((n) => html`<li>${n}</li>`)}
      </ul>
      ${
        response.stuck.length
          ? html`<p>
              ${names} ${response.stuck.length > 1 ? 'keep' : 'keeps'} effects Studio cannot rewrite, so the
              project stops at ${response.to}, which Studio still runs.
            </p>`
          : ''
      }
      <p class="result ${blocked ? 'bad' : ''}">
        ${
          blocked
            ? html`${icon('problem')}The run is not the same after the update. Check the result before you
              keep it.`
            : response.same
              ? html`${icon('check')}Studio ran both versions. Every value at every moment is the same.`
              : html`${icon('info')}WorkSpec 1 has no run to compare with, so check the result.`
        }
      </p>
      ${group(
        'What changes',
        html`${
            moved
              ? html`<div class="pick" role="group">
                  ${btn('which', 'Starting State', {
                    arg: 'start',
                    pressed: true
                  })}${btn('which', 'Changes', { arg: 'changes', pressed: false })}
                </div>`
              : ''
          }
          <div class="diff" data-diff></div>`
      )}`,
    foot: html`${btn('dismiss', 'Not now', { cls: 'line' })}${btn(null, 'Update project', {
      cls: 'main',
      type: 'submit',
      focus: true
    })}`,
    on: {
      which: (id, el) => {
        for (const b of el.parentElement.children) b.setAttribute('aria-pressed', String(b === el));
        show(id);
      }
    },
    submit: async () => {
      const next = { start: response.start, changes: response.changes };
      if (studio.project.place !== 'sample')
        await store.checkpoint(`Before WorkSpec ${response.to}`).catch(() => {});
      change(next);
      recompute();
      render();
      toast(`Updated to WorkSpec ${response.to}. The earlier version is kept as a checkpoint.`);
      return true;
    }
  });
  show('start');
  handle.done.then(() => close());
}
export const acts = { 'update-version': updateVersion };
