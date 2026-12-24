/* Projects: the first run, the list, and everything done to a project as a whole. */
import { btn, icon } from '../ui.js';
import { studio, store, enter, render, refreshRows } from '../session.js';
import { play } from '../clock.js';
import { readImport } from '../transfer.js';
import { plural, ago, minutes, sentence, showAs } from '../format.js';
import { label, status, value, SEPARATOR } from '../model.js';
import { fingerprint, lane, plot, tickText, ticksOf } from '../parts.js';
import { panels } from './panels.js';
import { html } from '../html.js';
import { dialog, confirm, menu, toast } from '../layers.js';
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
const starts = () =>
  html`<div class="acts">
    ${btn('import', 'Import', { icon: 'import', cls: 'line' })}${btn('open-folder', 'Open folder', {
      icon: 'folder',
      cls: 'line'
    })}${btn('new', 'New project', { icon: 'plus', cls: 'main' })}
  </div>`;
/* Every list here has the same columns, so the runs in all of them can be compared. */
const WIDTHS = [
  'c-lead',
  'c-run',
  'c-count',
  'c-people d2',
  'c-long',
  'c-state',
  'c-kept',
  'c-ago',
  'c-more'
];
const list = (name, last, rows) =>
  html`<table class="table proj">
    <caption class="sr">
      ${name}
    </caption>
    <colgroup>
      ${WIDTHS.map((width) => html`<col class="${width}" />`)}
    </colgroup>
    <thead>
      <tr>
        <th scope="col">Name</th>
        <th scope="col">Run</th>
        <th scope="col" class="end">Tasks</th>
        <th scope="col" class="end d2">Performers</th>
        <th scope="col">Length</th>
        ${last}
      </tr>
    </thead>
    <tbody>
      ${rows}
    </tbody>
  </table>`;
const length = ({ days, start, end }) => (days ? plural(days, 'day') : minutes(end - start));
/* What a project holds, for the columns after its name. */
const holds = (summary) =>
  summary?.tasks
    ? html`<td class="tight">${fingerprint(summary)}</td>
        <td class="end">${summary.tasks}</td>
        <td class="end d2">${summary.performers}</td>
        <td>${summary.marks?.length ? length(summary) : ''}</td>`
    : html`<td class="soft">${summary ? 'No tasks yet' : ''}</td>
        <td></td>
        <td class="d2"></td>
        <td></td>`;
const named = (go, open) =>
  html`<td>
    <span class="called">${go}${open}</span>
  </td>`;
const goButton = (act, id, name, text, options = {}) =>
  html`<button
    type="button"
    class="go ${options.off ? 'off' : ''}"
    data-act="${act}"
    data-arg="${id}"
    aria-label="${text} ${name}"
    ${options.dead ? html`disabled` : ''}
  >
    ${icon(options.icon || 'play')}
  </button>`;
const nameButton = (act, id, name, dead) =>
  html`<button
    type="button"
    class="name cut"
    data-act="${act}"
    data-arg="${id}"
    title="${name}"
    ${dead ? html`disabled` : ''}
  >
    ${name}
  </button>`;

const sampleList = (samples) =>
  list(
    'Samples',
    html`<th scope="col" colspan="4">About</th>`,
    samples.map(
      ({ id, name, text, summary }) =>
        html`<tr data-key="${id}">
          ${named(goButton('run-sample', id, name, 'Run'), nameButton('open-sample', id, name))}${holds(summary)}
          <td colspan="4" class="soft" title="${text}">${text}</td>
        </tr>`
    )
  );
const PLACE = { folder: (r) => r.folder, browser: () => 'This browser', memory: () => 'This tab only' };
function row(project) {
  const { id, name, summary, locked, gone } = project;
  const count = summary?.problems;
  const go = locked
    ? goButton('unlock', id, name, 'Allow access to', { icon: 'lock', off: true })
    : goButton('run-project', id, name, 'Run', { icon: gone ? 'x' : 'play', off: gone, dead: gone });
  const kept = PLACE[project.place]?.(project) || '';
  return html`<tr data-key="${id}">
    ${named(go, nameButton(locked ? 'unlock' : 'open-project', id, name, gone))}${holds(summary)}
    <td>
      ${
        gone
          ? 'Not found'
          : locked
            ? 'Needs access'
            : count
              ? html`<span class="pair bad">${icon('problem')}${plural(count, 'problem')}</span>`
              : summary
                ? html`<span class="soft">No problems</span>`
                : ''
      }
    </td>
    <td class="soft" title="${kept}">${kept}</td>
    <td class="soft">${project.updatedAt ? sentence(ago(project.updatedAt)) : ''}</td>
    <td class="tight">
      ${btn('project-menu', '', { cls: 'icon', icon: 'more', label: `More for ${name}`, arg: id, menu: true })}
    </td>
  </tr>`;
}
const projectList = () =>
  list(
    'Your projects',
    html`<th scope="col">Problems</th>
      <th scope="col">Kept in</th>
      <th scope="col">Edited</th>
      <th scope="col"><span class="sr">More</span></th>`,
    studio.projectRows.map(row)
  );
const oldRows = () =>
  !studio.oldProjects.length
    ? ''
    : html`<h2>
          From an earlier version<small
            >Kept in this browser by an older Studio. Move one to keep using it.</small
          >
        </h2>
        <table class="table proj">
          <caption class="sr">
            Projects from an earlier version
          </caption>
          <colgroup>
            <col />
            <col class="c-ago" />
            <col class="c-more" />
          </colgroup>
          <tbody>
            ${studio.oldProjects.map(({ id, name, updatedAt }) => {
              const called = name || 'Untitled project';
              return html`<tr data-key="${id}">
                ${named(
                  goButton('bring-old', id, called, 'Move', { icon: 'import', off: true }),
                  nameButton('bring-old', id, called)
                )}
                <td class="soft">${updatedAt ? sentence(ago(updatedAt)) : ''}</td>
                <td class="tight">
                  ${btn('drop-old', '', { cls: 'icon', icon: 'trash', label: `Delete ${called}`, arg: id })}
                </td>
              </tr>`;
            })}
          </tbody>
        </table>`;

export function projects(width) {
  const first = !studio.projectRows.length && !studio.oldProjects.length;
  const more = first ? studio.samples.filter((sample) => sample.id !== DEMO) : studio.samples;
  if (first)
    return html`<div class="work">
      <div class="home">
        <div class="top">
          <h1>Run the work before you do it</h1>
          ${starts()}
        </div>
        <p class="lead">
          Describe who does what, and when. Studio runs it, shows what is true at every minute, and points to
          the moment a rule breaks. New to it?
          <button type="button" class="link" data-act="tutorial">Take the tutorial</button>, in eight short
          steps.
        </p>
        ${hero(width)}
        <p class="note">
          Samples run in this browser and need no account or folder. Change one and Studio keeps your copy.
        </p>
        <h2>More samples</h2>
        ${sampleList(more)}
      </div>
    </div>`;
  return html`<div class="work">
    <div class="home plain">
      <div class="top">
        <h1>Projects</h1>
        ${starts()}
      </div>
      ${studio.projectRows.length ? projectList() : ''}${oldRows()}
      <h2>Samples</h2>
      ${sampleList(more)}
    </div>
  </div>`;
}
function hero(width) {
  const model = studio.demo;
  if (!model) return html`<div class="hero wait"></div>`;
  const trackWidth = Math.min(width - 48, 1920) - 40;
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
      <div class="clock" data-clock>${label(model, studio.time)}</div>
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
  if (state === 'newer') return text('problem', 'Not saved', 'bad');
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
    ? kept(
        'browser',
        state === 'saving' ? words : 'Saved in this browser only',
        `${words} in this browser only. Clearing the site’s data deletes the project.`
      )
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
  if (state === 'newer')
    out.push(
      html`<div class="banner bad" role="alert">
        ${icon('problem')}
        <p>
          ${
            error.gone
              ? 'This project is no longer where Studio kept it.'
              : 'This project was changed somewhere else.'
          }
          Your latest changes are not saved until you choose what to keep.
        </p>
        ${btn('choose-version', 'Choose a version', { cls: 'main' })}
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
  'delete-project': () => remove(studio.project.id),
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
