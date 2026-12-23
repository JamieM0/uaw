/* Projects: the first run, the list, and everything done to a project as a whole. */
import {
  html,
  btn,
  icon,
  dialog,
  confirm,
  ask,
  menu,
  toast,
  download,
  field,
  group,
  input,
  check,
  closeAll
} from '../ui.js';
import { studio, store, enter, goTo, render, refreshRows, change, recompute, summaryOf } from '../session.js';
import { savePrefs } from '../state.js';
import { play } from '../clock.js';
import { resolve } from '../run.js';
import { blank } from '../project-store.js';
import { readImport, exportZip, exportParts } from '../transfer.js';
import { plural, ago, showAs } from '../format.js';
import { axis, domain, label, status, value, SEPARATOR } from '../model.js';
import { fingerprint, lane, plot, clockFace, tickText, ticksOf } from '../parts.js';
import { panels } from './panels.js';

const DEMO = 'steam_sterilisation';
const ORDER = [
  'breadmaking',
  DEMO,
  'restaurant_kitchen',
  'coffee-shop-multiperiod',
  'ecommerce_order',
  'electronics_assembly',
  'pharmaceutical_production'
];
const LIBRARY = '/assets/static/simulation-library.json';

/* ---------- Samples ---------- */
export async function loadSamples() {
  const list = (await (await fetch(LIBRARY)).json()).simulations || [];
  studio.samples = [...list]
    .sort((a, b) => ((ORDER.indexOf(a.id) + 99) % 99) - ((ORDER.indexOf(b.id) + 99) % 99))
    .map((sample) => ({
      id: sample.id,
      name: sample.name,
      text: sample.description,
      domain: sample.domain,
      files: {
        start: JSON.stringify({ simulation: sample.simulation }, null, 2),
        ...(sample.changes ? { changes: sample.changes } : {}),
        ...(sample.generator ? { generator: sample.generator } : {}),
        ...(sample.constraints ? { constraints: sample.constraints } : {})
      }
    }));
}
export const sample = (id) => studio.samples.find((sample) => sample.id === id);
const runSample = (project) =>
  resolve({ changes: '', generator: '', constraints: '', ...project.files }).model;
export function readyDemo() {
  if (!studio.demo && sample(DEMO)) {
    studio.demo = runSample(sample(DEMO));
    studio.time = 516;
  }
}
/* Each sample's fingerprint comes from running it. One at a time, so the page stays responsive. */
export async function drawSamples() {
  for (const sample of studio.samples)
    if (!sample.summary) {
      await new Promise((ok) => setTimeout(ok));
      const model = sample.id === DEMO ? studio.demo : runSample(sample);
      sample.summary = model && {
        ...summaryOf(model),
        problems: 0,
        label: model.multi
          ? plural(Math.ceil(model.end / 1440), 'day')
          : `${label(model, model.start)} to ${label(model, model.end)}`
      };
      if (studio.screen === 'projects') render();
    }
}

/* ---------- The screen ---------- */
const starts = (main) =>
  html`<div class="acts">
    ${btn('import', 'Import', { icon: 'import', cls: 'line' })}${btn('open-folder', 'Open folder', { icon: 'folder', cls: 'line' })}${btn('new', 'New project', { icon: 'plus', cls: main ? 'main' : 'line' })}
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
    ${project.locked ? html`<button type="button" class="go off" data-act="unlock" data-arg="${project.id}" aria-label="Allow access to ${project.name}">${icon('lock')}</button>` : html`<button type="button" class="go ${project.gone ? 'off' : ''}" data-act="run-project" data-arg="${project.id}" aria-label="Run ${project.name}" ${project.gone ? html`disabled` : ''}>${icon(project.gone ? 'x' : 'play')}</button>`}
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
        >${project.gone ? 'Not found' : project.locked ? 'Needs access' : count ? html`${icon('problem')}${plural(count, 'problem')}` : project.summary ? 'No problems' : ''}</strong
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
                ${btn('drop-old', '', { cls: 'icon', icon: 'trash', label: `Delete ${project.name || 'project'}`, arg: project.id })}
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
    const lanes = lane(model, performer.tasks, timeAxis, trackWidth);
    const at = top;
    top += lanes.height;
    return html`<div style="position:absolute;inset:${at}rem 0 auto;height:${lanes.height}rem">
      ${lanes.bars}
    </div>`;
  });
  return html`<section class="hero" aria-label="Sample: ${sample(DEMO).name}">
    <div class="stage" data-axis="${from},${to}">
      <div class="trace">
        ${heat ? html`${plot(heat, timeAxis, studio.time)}<span class="reading"><b data-value="${heat.object} ${heat.property}">${showAs(heat.property, value(model, heat.object, heat.property, studio.time))}</b> in the steriliser</span>` : ''}
      </div>
      <div class="rows" style="height:${top}rem">${rows}</div>
      <i class="head-line"></i>
      <div class="ticks" aria-hidden="true">
        ${ticksOf(model, timeAxis).map((t) => html`<span style="left:${timeAxis.percentAt(t)}%">${tickText(model, timeAxis, t)}</span>`)}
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

/* ---------- Opening and creating ---------- */
const failed = (title) => (error) => {
  if (error?.name === 'AbortError') return;
  dialog({
    title,
    body: html`<p>${error.message || String(error)}</p>`,
    foot: btn('dismiss', 'Close', { cls: 'main', focus: true })
  });
};
const guard =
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
    foot: html`${btn('dismiss', 'Cancel', { cls: 'line' })}${btn(null, 'Allow access', { cls: 'main', type: 'submit', focus: true })}`,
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
export const openSample = guard('This sample did not open', async (id, options = {}) => {
  enter(await store.openSample(sample(id)), options);
  if (options.run) play(true);
});
const where = () =>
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
          >${store.canPickFolder ? 'The browser asks which one. Studio keeps the project there as four files.' : 'This browser cannot open folders. Chrome and Edge can.'}</small
        ></label
      >
    </div>`
  );
async function parentFor(data) {
  if (data.get('where') !== 'folder') return null;
  const d = await store.pickFolder('uaw-new-project');
  return d || undefined;
}
const keepSafe = (project) => {
  if (project.place === 'browser') store.persist();
};
function newProject(from = '') {
  dialog({
    title: 'New project',
    body: html`${field('Name', input(null, 'Untitled project', { name: 'name', focus: true, max: 120 }))}
    ${group(
      'Start from',
      html`<div class="choice scroll">
        <label
          ><input type="radio" name="from" value="" ${from ? '' : html`checked`} /><span
            >An empty project</span
          ></label
        >${studio.samples.map((sample) => html`<label><input type="radio" name="from" value="${sample.id}" ${from === sample.id ? html`checked` : ''} /><span>${sample.name}</span>${fingerprint(sample.summary)}<small>${sample.text}</small></label>`)}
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
    foot: html`${btn('dismiss', 'Cancel', { cls: 'line', focus: true })}${btn(null, 'Trust and import', { cls: 'main', type: 'submit' })}`,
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

/* ---------- One project ---------- */
const entry = (id) =>
  studio.project?.id === id && studio.screen !== 'projects'
    ? studio.project
    : studio.projectRows.find((row) => row.id === id) || studio.project;
const rename = guard('The name was not changed', async (id) => {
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
const duplicate = guard('The project was not duplicated', async (id) => {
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
const remove = guard('The project was not removed', async (id) => {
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
const save = guard('The project was not saved to a folder', async () => {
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
const exportProject = guard('The project was not exported', async (id) => {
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
    )}${rules ? check(null, 'Include custom rules', true, { name: 'rules', hint: 'The checks kept in this project’s settings.' }) : ''}`,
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
const checkpoint = guard('The checkpoint was not saved', async () => {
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
function checkpoints() {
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
/* ---------- What the saved state says ---------- */
export function saved() {
  const { state } = store.status;
  const project = studio.project;
  if (!project) return '';
  const text = (i, time, cls = '') =>
    html`<span class="saved ${cls}" role="status" title="${time}"
      >${i ? icon(i) : ''}<span class="cut">${time}</span></span
    >`;
  const keep = btn('save-folder', 'Save to a folder', { icon: 'folder', cls: 'line keep' });
  if (state === 'lesson') return text('', 'Tutorial, nothing here is saved');
  if (state === 'failed' || state === 'locked')
    return html`${text('problem', 'Not saved', 'bad')}${btn(state === 'locked' ? 'restore-access' : 'retry', state === 'locked' ? 'Allow access' : 'Try again', { cls: 'line keep' })}`;
  if (state === 'saving') return text(project.place === 'folder' ? 'folder' : 'browser', 'Saving');
  if (project.place === 'sample') return html`${text('', 'Sample, not saved')}${keep}`;
  if (project.place === 'memory') return html`${text('problem', 'In this tab only')}${keep}`;
  return project.place === 'browser'
    ? html`${text('browser', 'Saved in this browser')}`
    : text('folder', `Saved in ${project.dir.name}`);
}
/* Said once, and over the work rather than above it, so nothing moves while someone is dragging. */
export const notice = () =>
  studio.project?.place === 'browser' &&
  !studio.noticed &&
  !studio.lesson &&
  studio.screen !== 'projects' &&
  store.status.state !== 'failed'
    ? html`${icon('browser')}
        <p>
          Studio now keeps this project in this browser. Clearing the site’s data deletes it, so save it to a
          folder to keep it for good.
        </p>
        ${btn('noticed', 'Got it')}${btn('save-folder', 'Save to a folder', { cls: 'line' })}`
    : '';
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
  noticed: () => {
    studio.noticed = true;
    savePrefs();
    render();
  },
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
  'name-menu': (_, event) => {
    const sample = studio.project.place === 'sample';
    menu(event, [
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
  'project-menu': (id, event) => {
    const project = studio.projectRows.find((row) => row.id === id);
    const off = project.gone || project.locked;
    menu(event, [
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
