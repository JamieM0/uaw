/* What can be done to a project: create, save, rename, copy, delete, export and restore. */
import { dialog, toast, ask, closeAll, confirm } from '../layers.js';
import { html } from '../html.js';
import { field, input, group, btn, check, icon } from '../ui.js';
import { studio, store, enter, render, change, recompute, refreshRows, goTo } from '../session.js';
import { fingerprint } from '../parts.js';
import { sample } from './samples.js';
import { blank } from '../project-files.js';
import { exportZip, exportParts } from '../transfer.js';
import { download } from '../events.js';
import { ago, plural } from '../format.js';
import { play } from '../clock.js';

/* ---------- Opening and creating ---------- */
const failed = (title) => (error) => {
  /* The choice between two versions has a dialog of its own. */
  if (/^(AbortError|NewerVersionError)$/.test(error?.name)) return;
  dialog({
    title,
    body: html`<p>${error.message || String(error)}</p>`,
    foot: btn('dismiss', 'Close', { cls: 'main', focus: true })
  });
};
export const guard =
  (title, body) =>
  async (...a) => {
    try {
      return await body(...a);
    } catch (error) {
      failed(title)(error);
      return undefined;
    }
  };
const locked = (project) =>
  dialog({
    title: `Studio needs access to “${project.name}”`,
    body: html`<p>The browser asks again after a while before a page may use a folder.</p>`,
    foot: html`${btn('dismiss', 'Cancel', { cls: 'line' })}${btn(null, 'Allow access', {
      cls: 'main',
      type: 'submit',
      focus: true
    })}`,
    submit: () => true
  }).done.then((yes) => yes && openProject(project.id, { ask: true }));
export const openProject = guard('This project did not open', async (id, options = {}) => {
  const project = await store.open(id, { ask: options.ask !== false });
  if (project?.locked) return options.quiet ? null : locked(project);
  if (!project) return null;
  enter(project, options);
  if (options.run) play(true);
  return project;
});

export function newProject(from = '') {
  dialog({
    title: 'New project',
    body: html`${field('Name', input(null, 'Untitled project', { name: 'name', focus: true, max: 120 }))}
    ${group(
      'Start from',
      html`<div class="choice samples">
        <label
          ><input type="radio" name="from" value="" ${from ? '' : html`checked`} /><span
            >An empty project</span
          ></label
        >${studio.samples.map(
          (sample) =>
            html`<label title="${sample.text}"
              ><input
                type="radio"
                name="from"
                value="${sample.id}"
                ${from === sample.id ? html`checked` : ''}
              /><span class="cut">${sample.name}</span
              ><small>${sample.summary ? plural(sample.summary.tasks, 'task') : ''}</small
              >${fingerprint(sample.summary)}</label
            >`
        )}
      </div>`
    )}${where()}`,
    foot: html`${btn('dismiss', 'Cancel', { cls: 'line' })}${btn(null, 'Create project', { cls: 'main', type: 'submit' })}`,
    submit: async (data) => {
      const name = String(data.get('name')).trim() || 'Untitled project';
      const project = sample(data.get('from'));
      const parent = await parentFor(data);
      if (parent === undefined) return false;
      const p = await store.create({
        name,
        files: project ? project.files : { start: blank.start(name) },
        parent
      });
      keepSafe(p);
      enter(p, { fresh: true });
      return true;
    }
  });
}
export const exportProject = guard('The project was not exported', async (id) => {
  const project = !id || studio.project?.id === id ? studio.project : await store.peek(id);
  if (!project) return;
  const rules = Boolean(
    project.settings?.customMetrics?.catalog || project.settings?.customMetrics?.validator
  );
  dialog({
    title: `Export “${project.name}”`,
    body: html`${group(
      'Format',
      html`<div class="choice">
        <label
          ><input type="radio" name="as" value="zip" checked data-focus /><span
            >Whole project, as a zip file</span
          ><small>The four files, the images and the seed. Studio can import it again.</small></label
        ><label
          ><input type="radio" name="as" value="files" /><span>Four separate files</span
          ><small>For the workspec command line, or a repository.</small></label
        ><label
          ><input type="radio" name="as" value="start" /><span>Starting State only, as JSON</span></label
        >
      </div>`
    )}${
      rules
        ? check(null, 'Include custom rules', true, {
            name: 'rules',
            hint: 'The checks kept in this project’s settings.'
          })
        : ''
    }`,
    foot: html`${btn('dismiss', 'Cancel', { cls: 'line' })}${btn(null, 'Export', { cls: 'main', type: 'submit' })}`,
    submit: async (data) => {
      const format = data.get('as');
      if (format === 'zip') {
        const { name, blob } = await exportZip(project, store, { rules: data.has('rules') });
        download(blob, name);
      } else
        for (const f of exportParts(project).slice(0, format === 'start' ? 1 : 4)) {
          download(f.text, f.name, f.name.endsWith('json') ? 'application/json' : 'text/javascript');
          await new Promise((ok) => setTimeout(ok, 150));
        }
      toast('Exported.');
      return true;
    }
  });
});

/* ---------- Checkpoints ---------- */
export const checkpoint = guard('The checkpoint was not saved', async () => {
  const name = await ask({
    title: 'Save a checkpoint',
    label: 'What is this version?',
    value: `Before changes, ${new Date().toLocaleDateString([], { day: 'numeric', month: 'long' })}`,
    yes: 'Save checkpoint',
    hint: 'A checkpoint keeps all four files as they are now. Studio keeps the last 20.'
  });
  if (!name) return;
  await store.checkpoint(name);
  toast('Checkpoint saved.');
  render();
});
export function checkpoints() {
  const list = [...studio.project.checkpoints].reverse();
  dialog({
    title: 'Checkpoints',
    body: list.length
      ? html`<ul class="list">
          ${list.map(
            (checkpoint) =>
              html`<li class="entry">
                ${icon('disk')}<span><b>${checkpoint.label}</b></span
                >${btn('restore', 'Restore', { cls: 'line', arg: checkpoint.id })}<span class="d"
                  >${ago(checkpoint.createdAt)}</span
                >
              </li>`
          )}
        </ul>`
      : html`<p>
          There are none yet. A checkpoint keeps all four files as they are, so you can try something and come
          back.
        </p>`,
    foot: html`${btn('dismiss', 'Close', { cls: 'line' })}`,
    on: {
      restore: guard('The checkpoint was not restored', async (id) => {
        const files = await store.restoreCheckpoint(id);
        if (!files) return;
        change(files);
        recompute();
        closeAll();
        render();
        toast('Restored. The version you had is kept as a checkpoint.');
      })
    }
  });
}
export const rename = guard('The name was not changed', async (id) => {
  const project = entry(id);
  const name = await ask({
    title: 'Rename project',
    label: 'Name',
    value: project.name,
    yes: 'Rename',
    max: 120
  });
  if (!name || name === project.name) return;
  await store.rename(project.id, name);
  await refreshRows();
});
export const duplicate = guard('The project was not duplicated', async (id) => {
  const project = entry(id);
  if (project.place === 'sample') {
    await store.save();
    return toast('Studio now keeps your own copy of this sample.');
  }
  const copy = await store.duplicate(project.id);
  if (!copy) return;
  keepSafe(copy);
  await refreshRows();
  toast(`Created “${copy.name}” in this browser.`, { text: 'Open it', run: () => openProject(copy.id) });
});
export const remove = guard('The project was not removed', async (id) => {
  const project = entry(id);
  const folder = project.place === 'folder';
  const yes = await confirm(
    folder
      ? {
          title: `Remove “${project.name}” from the list?`,
          text: 'The folder and its files stay on this computer. You can open it again at any time.',
          yes: 'Remove from list'
        }
      : {
          title: `Delete “${project.name}”?`,
          text: 'It lives only in this browser, so this deletes its files, images and checkpoints. Export it first if you might want it back.',
          yes: 'Delete project'
        }
  );
  if (!yes) return;
  const open = studio.project?.id === project.id;
  await store.remove(project.id);
  if (open) studio.project = null;
  if (open) goTo('projects');
  await refreshRows();
  toast(folder ? 'Removed from the list.' : 'Deleted.');
});
export const save = guard('The project was not saved to a folder', async () => {
  if (!store.canPickFolder)
    return dialog({
      title: 'This browser cannot save to a folder',
      body: html`<p>
        Chrome and Edge can. Here, export the project as a zip file to keep a copy outside the browser.
      </p>`,
      foot: html`${btn('dismiss', 'Close', { cls: 'line' })}${btn(null, 'Export', { cls: 'main', type: 'submit' })}`,
      submit: () => {
        setTimeout(exportProject);
        return true;
      }
    });
  const project = await store.saveToFolder();
  if (!project) return;
  toast(`Saved in the folder “${project.dir.name}”. Studio saves there as you work.`);
  render();
});

/* ---------- One project ---------- */
const entry = (id) =>
  studio.project?.id === id && studio.screen !== 'projects'
    ? studio.project
    : studio.projectRows.find((row) => row.id === id) || studio.project;
export const where = () =>
  group(
    'Keep it in',
    html`<div class="choice">
      <label
        ><input type="radio" name="where" value="browser" checked /><span>This browser</span
        ><small
          >Works straight away. Clearing this site’s data deletes it. You can save it to a folder at any
          time.</small
        ></label
      ><label
        ><input type="radio" name="where" value="folder" ${store.canPickFolder ? '' : html`disabled`} /><span
          >A folder on this computer</span
        ><small
          >${
            store.canPickFolder
              ? 'The browser asks which one. Studio keeps the project there as four files.'
              : 'This browser cannot open folders. Chrome and Edge can.'
          }</small
        ></label
      >
    </div>`
  );
export async function parentFor(data) {
  if (data.get('where') !== 'folder') return null;
  const d = await store.pickFolder('uaw-new-project');
  return d || undefined;
}
export const keepSafe = (project) => {
  if (project.place === 'browser') store.persist();
};
