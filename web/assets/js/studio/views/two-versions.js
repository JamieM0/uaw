/* When the stored project is newer than the one here and there is unsaved work in both: see both, keep both. */
import { btn, group } from '../ui.js';
import { studio, store, enter } from '../session.js';
import { html, $ } from '../html.js';
import { dialog, toast } from '../layers.js';
import { diff } from '../source-diff.js';
import { FILE, PARTS } from '../project-files.js';
import { guard } from './project-dialogs.js';

const TITLE = {
  start: 'Starting State',
  changes: 'Changes',
  generator: 'Generator',
  constraints: 'Constraints'
};
const copyMine = async () => {
  const { screen } = studio;
  const project = await store.keepMine();
  if (!project) return;
  enter(project, { fresh: true, screen });
  toast(`Your version is now “${project.name}”, in this browser.`);
};
let open = null;
export const chooseVersion = guard('Studio could not compare the versions', async () => {
  if (open || !store.clash) return;
  open = true;
  try {
    await (store.clash.gone ? missing() : both(await store.stored()));
  } finally {
    open = null;
  }
});
const missing = () =>
  dialog({
    title: `“${studio.project.name}” is no longer there`,
    body: html`<p>
      Its files were moved or deleted while it was open here. What you see is still complete. Keep it as a new
      project, or close this and put the files back.
    </p>`,
    foot: html`${btn('dismiss', 'Not now', { cls: 'line' })}${btn(null, 'Keep mine as a copy', {
      cls: 'main',
      type: 'submit',
      focus: true
    })}`,
    submit: async () => {
      await copyMine();
      return true;
    }
  }).done;
function both(stored) {
  const mine = { ...studio.project.files };
  const parts = PARTS.filter((part) => stored[part] !== mine[part]);
  let close = () => {};
  const show = (part) => {
    close();
    close = diff(
      $('[data-diff]', handle.node),
      stored[part],
      mine[part],
      part === 'start' ? 'json' : 'javascript'
    );
  };
  const handle = dialog({
    title: `“${studio.project.name}” has two versions`,
    cls: 'wide',
    body: html`<p>
        It was changed in another tab, or outside Studio, while you had unsaved changes here. Nothing has been
        overwritten.
      </p>
      ${
        parts.length
          ? group(
              'What differs',
              html`<div class="acts">
                  <div class="pick" role="group">
                    ${parts.map((part, index) =>
                      btn('which', TITLE[part], { arg: part, pressed: !index, title: FILE[part] })
                    )}
                  </div>
                </div>
                <div class="versions" aria-hidden="true"><span>Newer version</span><span>Mine</span></div>
                <div class="diff" data-diff></div>`
            )
          : html`<p>The four files are the same. The name, the settings or the seed differ.</p>`
      }`,
    foot: html`${btn('dismiss', 'Not now', { cls: 'line' })}${btn(null, 'Keep mine as a copy', {
      cls: 'line',
      type: 'submit',
      value: 'mine'
    })}${btn(null, 'Load the newer version', {
      cls: 'main',
      type: 'submit',
      value: 'newer',
      focus: true,
      title: 'Your version is kept as a checkpoint'
    })}`,
    on: {
      which: (part, el) => {
        for (const other of el.parentElement.children)
          other.setAttribute('aria-pressed', String(other === el));
        show(part);
      }
    },
    submit: async (data, layer, choice) => {
      if (choice === 'mine') await copyMine();
      else if (await store.loadNewer()) toast('Loaded the newer version. Yours is kept as a checkpoint.');
      return true;
    }
  });
  if (parts.length) show(parts[0]);
  return handle.done.then(() => close());
}
export const acts = { 'choose-version': chooseVersion };
