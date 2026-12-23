/* Projects: the first run, the list, and everything done to a project as a whole. */
import { btn, icon } from '../ui.js';
import { studio, store, enter, render, refreshRows } from '../session.js';
import { savePrefs } from '../state.js';
import { play } from '../clock.js';
import { readImport } from '../transfer.js';
import { plural, ago, showAs } from '../format.js';
import { label, status, value, SEPARATOR } from '../model.js';
import { fingerprint, lane, plot, clockFace, tickText, ticksOf } from '../parts.js';
import { panels } from './panels.js';
import { html } from '../html.js';
import { dialog, confirm, layerOpen, menu, toast } from '../layers.js';
import { axis, domain } from '../time-axis.js';
import { DEMO, sample } from './samples.js';
import {
  where,
  parentFor,
  keepSafe,
  newProject,
  exportProject,
  save,
  rename,
  duplicate,
  remove,
  checkpoint,
  checkpoints,
  guard,
  openProject
} from './project-dialogs.js';

/* ---------- The screen ---------- */
const starts = (main) =>
  html`<div class="acts">
    ${btn('import', 'Import', { icon: 'import', cls: 'line' })}${btn('open-folder', 'Open folder', {
      icon: 'folder',
      cls: 'line'
    })}${btn('new', 'New project', { icon: 'plus', cls: main ? 'main' : 'line' })}
  </div>`;
const sampleRow = (sample) =>
  html`<li data-key="${sample.id}">
    <button
      type="button"
      class="go"
      data-act="run-sample"
      data-arg="${sample.id}"
      aria-label="Run ${sample.name}"
    >
      ${icon('play')}
    </button>
    <div class="nm">
      <button type="button" class="cut" data-act="open-sample" data-arg="${sample.id}">${sample.name}</button>
      <p class="cut" data-tip="${sample.text}">${sample.domain}</p>
    </div>
    ${fingerprint(sample.summary)}
    <div class="st">
      ${sample.summary ? html`<strong>${plural(sample.summary.tasks, 'task')}</strong>${sample.summary.label}` : ''}
    </div>
    <span></span>
  </li>`;
const PLACE = { folder: (r) => r.folder, browser: () => 'In this browser', memory: () => 'In this tab only' };
function row(project) {
  const count = project.summary?.problems;
  const off = project.locked || project.gone;
  return html`<li data-key="${project.id}">
    ${
      project.locked
        ? html`<button
            type="button"
            class="go off"
            data-act="unlock"
            data-arg="${project.id}"
            aria-label="Allow access to ${project.name}"
          >
            ${icon('lock')}
          </button>`
        : html`<button
            type="button"
            class="go ${project.gone ? 'off' : ''}"
            data-act="run-project"
            data-arg="${project.id}"
            aria-label="Run ${project.name}"
            ${project.gone ? html`disabled` : ''}
          >
            ${icon(project.gone ? 'x' : 'play')}
          </button>`
    }
    <div class="nm">
      <button
        type="button"
        class="cut"
        data-act="${project.locked ? 'unlock' : 'open-project'}"
        data-arg="${project.id}"
        ${project.gone ? html`disabled` : ''}
      >
        ${project.name}
      </button>
      <p class="cut">${PLACE[project.place]?.(project) || ''}</p>
    </div>
    ${fingerprint(project.summary)}
    <div class="st">
      <strong class="${count && !off ? 'bad' : ''}"
        >${
          project.gone
            ? 'Not found'
            : project.locked
              ? 'Needs access'
              : count
                ? html`${icon('problem')}${plural(count, 'problem')}`
                : project.summary
                  ? 'No problems'
                  : ''
        }</strong
      >${project.updatedAt ? `Edited ${ago(project.updatedAt)}` : ''}
    </div>
    ${btn('project-menu', '', { cls: 'icon', icon: 'more', label: `More for ${project.name}`, arg: project.id, menu: true })}
  </li>`;
}
const oldRows = () =>
  !studio.oldProjects.length
    ? ''
    : html`<h2>
          From an earlier version<small
            >Kept in this browser by an older Studio. Move one to keep using it.</small
          >
        </h2>
        <ul class="proj">
          ${studio.oldProjects.map(
            (project) =>
              html`<li>
                <button
                  type="button"
                  class="go off"
                  data-act="bring-old"
                  data-arg="${project.id}"
                  aria-label="Move ${project.name}"
                >
                  ${icon('import')}
                </button>
                <div class="nm">
                  <button type="button" class="cut" data-act="bring-old" data-arg="${project.id}">
                    ${project.name || 'Untitled project'}
                  </button>
                  <p>${project.updatedAt ? `Edited ${ago(project.updatedAt)}` : 'Older format'}</p>
                </div>
                <span></span>
                <div class="st"></div>
                ${btn('drop-old', '', {
                  cls: 'icon',
                  icon: 'trash',
                  label: `Delete ${project.name || 'project'}`,
                  arg: project.id
                })}
              </li>`
          )}
        </ul>`;

export function projects(width) {
  const first = !studio.projectRows.length && !studio.oldProjects.length;
  const more = first ? studio.samples.filter((sample) => sample.id !== DEMO) : studio.samples;
  if (first)
    return html`<div class="work">
      <div class="home">
        <h1>Run the work before you do it</h1>
        <p class="lead">
          Describe who does what, and when. Studio runs it, shows what is true at every minute, and points to
          the moment a rule breaks.
        </p>
        ${hero(width)}
        <p class="note">
          Samples run in this browser and need no account or folder. Change one and Studio keeps your copy.
        </p>
        <h2>More samples</h2>
        <ul class="proj">
          ${more.map(sampleRow)}
        </ul>
        <h2>Start your own</h2>
        ${starts(false)}
      </div>
    </div>`;
  return html`<div class="work">
    <div class="home plain">
      <div class="top">
        <h1>Projects</h1>
        ${starts(true)}
      </div>
      ${
        studio.projectRows.length
          ? html`<ul class="proj">
              ${studio.projectRows.map(row)}
            </ul>`
          : ''
      }${oldRows()}
      <h2>Samples</h2>
      <ul class="proj">
        ${more.map(sampleRow)}
      </ul>
    </div>
  </div>`;
}
function hero(width) {
  const model = studio.demo;
  if (!model) return html`<div class="hero wait"></div>`;
  const trackWidth = Math.min(width, 1184) - 64 - 48;
  const [from, to] = domain(model);
  const timeAxis = axis(from, to, trackWidth);
  const heat = model.series.get(`steam_steriliser${SEPARATOR}chamber_temperature_c`);
  const on = model.timed.filter((task) => status(task, studio.time) === 'active');
  let top = 0;
  const rows = model.performers.map((performer) => {
    /* The sample's bars can be pressed, but Tab goes on to the button that opens it. */
    const lanes = lane(model, performer.tasks, timeAxis, trackWidth, { skip: true });
    const at = top;
    top += lanes.height;
    return html`<div style="position:absolute;inset:${at}rem 0 auto;height:${lanes.height}rem">
      ${lanes.bars}
    </div>`;
  });
  return html`<section class="hero" aria-label="Sample: ${sample(DEMO).name}">
    <div class="stage" data-axis="${from},${to}">
      <div class="trace">
        ${
          heat
            ? html`${plot(heat, timeAxis, studio.time)}<span class="reading"
                  ><b data-value="${heat.object} ${heat.property}"
                    >${showAs(heat.property, value(model, heat.object, heat.property, studio.time))}</b
                  >
                  in the steriliser</span
                >`
            : ''
        }
      </div>
      <div class="rows" style="height:${top}rem">${rows}</div>
      <i class="head-line"></i>
      <div class="ticks" aria-hidden="true">
        ${ticksOf(model, timeAxis).map(
          (t) => html`<span style="left:${timeAxis.percentAt(t)}%">${tickText(model, timeAxis, t)}</span>`
        )}
      </div>
    </div>
    <footer>
      <button
        type="button"
        class="playbtn"
        data-act="play"
        aria-label="${studio.playing ? 'Pause' : 'Play'} the sample"
      >
        ${icon(studio.playing ? 'pause' : 'play')}
      </button>
      <div class="clock" data-clock>${clockFace(label(model, studio.time))}</div>
      <p>
        <b>${sample(DEMO).name}</b
        ><span class="soft"
          >${on.map((t) => t.name).join(' and ') || (studio.time >= model.end ? 'Finished' : 'Between tasks')}</span
        >
      </p>
      ${btn('open-demo', 'Open this sample', { cls: 'main big' })}
    </footer>
  </section>`;
}

/* ---------- Trust ---------- */
export const trust = ({ name, folder, copy }) =>
  confirm({
    title: `Do you trust “${name}”?`,
    danger: true,
    yes: copy ? 'Trust and open the copy' : 'Trust and open',
    no: 'Keep it closed',
    text: `Its Changes, Generator and Constraints are JavaScript, and Studio runs them to work out what happens. Open it only if you know who wrote it. Nothing in the folder “${folder}” has been run or shown yet.`,
    more: copy
      ? html`<p>
          This folder is a copy of “${copy}”. Studio will treat it as a separate project, so the two cannot
          overwrite each other.
        </p>`
      : ''
  });
export const openSample = guard('This sample did not open', async (id, options = {}) => {
  enter(await store.openSample(sample(id)), options);
  if (options.run) play(true);
});
const openFolder = guard('This folder did not open', async () => {
  const project = await store.openFolder();
  if (!project) return;
  if (project.locked) return toast(`Studio was not given access to “${project.name}”.`);
  enter(project);
  if (project.copied) toast('Opened as a separate copy.');
});
const pickFile = (accept, multiple) =>
  new Promise((resolve) => {
    const picker = document.createElement('input');
    picker.type = 'file';
    picker.accept = accept;
    picker.multiple = Boolean(multiple);
    picker.addEventListener('change', () => resolve([...picker.files]));
    picker.addEventListener('cancel', () => resolve([]));
    picker.click();
  });
/* A file dropped on the page is imported, with the same questions as one that was chosen. */
export const dropped = (files) => {
  if (files[0]) importFile(files[0]);
};
const importFile = guard('This file was not imported', async (file) => {
  file ||= (await pickFile('.zip,.json'))[0];
  if (!file) return;
  const got = await readImport(file);
  dialog({
    title: `Import “${got.name}”?`,
    body: html`<p>
        It came from ${file.name}. Its Changes, Generator and Constraints are JavaScript, and Studio runs them
        to work out what happens. Import it only if you know who wrote it.
      </p>
      ${where()}`,
    foot: html`${btn('dismiss', 'Cancel', { cls: 'line', focus: true })}${btn(null, 'Trust and import', {
      cls: 'main',
      type: 'submit'
    })}`,
    submit: async (data) => {
      const parent = await parentFor(data);
      if (parent === undefined) return false;
      let settings = got.settings;
      if (got.rules) {
        const yes = await confirm({
          title: 'Import its custom rules too?',
          danger: true,
          yes: 'Import the rules',
          no: 'Leave them out',
          text: 'The file also carries checks written for an earlier version of Studio. They are code, so read them first.',
          more: html`<pre
            class="snip short"
            tabindex="0"
          ><code>${got.rules.validator || 'No code, only a list of rules.'}</code></pre>`
        });
        if (yes) settings = { ...settings, customMetrics: got.rules };
      }
      const project = await store.create({
        name: got.name,
        files: got.files,
        seed: got.seed,
        settings,
        assets: got.assets,
        parent
      });
      keepSafe(project);
      enter(project, { fresh: true });
      toast(`Imported ${got.name}.`);
      return true;
    }
  });
});
/* ---------- What the saved state says ---------- */
export function saved() {
  const { state } = store.status;
  const project = studio.project;
  if (!project) return '';
  const text = (name, words, cls = '') =>
    html`<span class="saved ${cls}" role="status"
      >${name ? icon(name) : ''}<span class="cut">${words}</span></span
    >`;
  const kept = (name, words, title) =>
    html`<button
      type="button"
      class="saved"
      data-act="place-menu"
      aria-haspopup="menu"
      aria-label="${title}"
      title="${title}"
    >
      ${icon(name)}<span class="cut" role="status">${words}</span>
    </button>`;
  const keep = btn('save-folder', 'Save to a folder', { icon: 'folder', cls: 'line keep' });
  if (state === 'lesson') return text('', 'Tutorial, nothing here is saved');
  if (state === 'failed' || state === 'locked')
    return html`${text('problem', 'Not saved', 'bad')}${btn(
      state === 'locked' ? 'restore-access' : 'retry',
      state === 'locked' ? 'Allow access' : 'Try again',
      { cls: 'line keep' }
    )}`;
  if (project.place === 'sample') return html`${text('', 'Sample, not saved')}${keep}`;
  if (project.place === 'memory') return html`${text('problem', 'In this tab only')}${keep}`;
  const words = state === 'saving' ? 'Saving' : 'Saved';
  return project.place === 'browser'
    ? kept('browser', state === 'saving' ? words : 'Saved in this browser', `${words} in this browser`)
    : kept('folder', words, `${words} in the folder “${project.dir.name}”`);
}
/* What the place means, and the ways to somewhere safer. */
function placeMenu(_, el) {
  const { place, dir } = studio.project;
  menu(
    el,
    [
      {
        note:
          place === 'folder'
            ? `Every change is saved in the folder “${dir.name}” on this computer.`
            : 'Every change is saved in this browser, on this computer. Clearing the site’s data deletes the project.'
      },
      place !== 'folder' && { text: 'Save to a folder', icon: 'folder', run: save },
      { text: 'Export', icon: 'export', run: () => exportProject() },
      { text: 'Save a checkpoint', icon: 'disk', key: '⌘S', run: checkpoint }
    ],
    { label: 'Where this project is kept' }
  );
}
/* Said once, the first time Studio keeps a project in the browser. The header says it from then on. */
export function sayWhereItIsKept() {
  if (studio.project?.place !== 'browser' || studio.noticed || studio.lesson || studio.screen === 'projects')
    return;
  if (store.status.state !== 'saved' || layerOpen()) return;
  studio.noticed = true;
  savePrefs();
  toast('Saved in this browser. Clearing the site’s data deletes it.', {
    text: 'Save to a folder',
    run: save,
    long: true
  });
}
export function banners() {
  const { state, error } = store.status;
  const project = studio.project;
  const out = [];
  if (state === 'locked')
    out.push(
      html`<div class="banner bad" role="alert">
        ${icon('lock')}
        <p>
          Studio no longer has access to the folder “${project.dir?.name}”, so your latest changes are not
          saved.
        </p>
        ${btn('restore-access', 'Allow access', { cls: 'main' })}${btn('export', 'Export', { cls: 'line' })}
      </div>`
    );
  if (state === 'failed')
    out.push(
      html`<div class="banner bad" role="alert">
        ${icon('problem')}
        <p>Your latest changes are not saved. ${error?.message || ''}</p>
        ${btn('retry', 'Try again', { cls: 'main' })}${btn('export', 'Export', { cls: 'line' })}
      </div>`
    );
  if (project?.place === 'memory')
    out.push(
      html`<div class="banner bad">
        ${icon('problem')}
        <p>
          This browser gives Studio nowhere to keep files, so closing the tab loses this project. Export it to
          keep it.
        </p>
        ${btn('export', 'Export', { cls: 'main' })}
      </div>`
    );
  return out;
}

export const acts = {
  'run-sample': (id) => openSample(id, { screen: 'simulate', run: true }),
  'open-sample': (id) => openSample(id, { screen: 'model' }),
  'open-demo': () => {
    const time = studio.time;
    openSample(DEMO, { screen: 'simulate' }).then(() => {
      studio.time = time;
      render();
    });
  },
  'open-project': (id) => openProject(id),
  'run-project': (id) => openProject(id, { screen: 'simulate', run: true }),
  unlock: (id) => openProject(id, { ask: true }),
  new: () => newProject(),
  'open-folder': openFolder,
  import: () => importFile(),
  export: (id) => exportProject(id),
  'save-folder': save,
  rename,
  duplicate,
  remove,
  checkpoint,
  checkpoints,
  retry: () =>
    store
      .save()
      .then(() => toast('Saved.'))
      .catch(() => {}),
  'restore-access': guard('Studio still has no access', async () => {
    if (await store.restoreAccess()) toast('Saved.');
  }),
  'place-menu': placeMenu,
  'bring-old': guard('The project was not moved', async (id) => {
    const p = await store.bringForward(id);
    await refreshRows();
    if (p) openProject(p.id);
  }),
  'drop-old': guard('The project was not deleted', async (id) => {
    const project = studio.oldProjects.find((x) => x.id === id);
    if (
      await confirm({
        title: `Delete “${project.name || 'this project'}”?`,
        text: 'This deletes the copy an earlier version of Studio kept in this browser. It cannot be undone.',
        yes: 'Delete'
      })
    ) {
      await store.removeOld(id);
      await refreshRows();
    }
  }),
  'name-menu': (_, el) => {
    const sample = studio.project.place === 'sample';
    menu(el, [
      { text: 'Rename', icon: 'text', run: () => rename(studio.project.id) },
      { text: 'Duplicate', icon: 'copy', run: () => duplicate(studio.project.id) },
      studio.project.place !== 'folder' && { text: 'Save to a folder', icon: 'folder', run: save },
      '-',
      { text: 'Save a checkpoint', icon: 'disk', key: '⌘S', run: checkpoint },
      { text: 'Checkpoints', icon: 'undo', run: checkpoints },
      '-',
      { text: 'Export', icon: 'export', run: () => exportProject() },
      { text: 'Project settings', icon: 'gear', run: () => panels.settings() },
      !sample && '-',
      !sample && {
        text: studio.project.place === 'folder' ? 'Remove from Projects' : 'Delete',
        icon: 'trash',
        run: () => remove(studio.project.id)
      }
    ]);
  },
  'project-menu': (id, el) => {
    const project = studio.projectRows.find((row) => row.id === id);
    const off = project.gone || project.locked;
    menu(el, [
      project.locked && { text: 'Allow access', icon: 'lock', run: () => openProject(id, { ask: true }) },
      { text: 'Open', icon: 'open', disabled: project.gone, run: () => openProject(id) },
      { text: 'Rename', icon: 'text', disabled: off, run: () => rename(id) },
      { text: 'Duplicate', icon: 'copy', disabled: off, run: () => duplicate(id) },
      { text: 'Export', icon: 'export', disabled: off, run: () => exportProject(id) },
      '-',
      {
        text: project.place === 'folder' ? 'Remove from Projects' : 'Delete',
        icon: 'trash',
        run: () => remove(id)
      }
    ]);
  }
};
