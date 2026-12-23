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
import { S, store, enter, go, render, refreshRows, change, recompute, summaryOf } from '../session.js';
import { savePrefs } from '../state.js';
import { play } from '../clock.js';
import { resolve } from '../run.js';
import { blank } from '../project-store.js';
import { readImport, exportZip, exportParts } from '../transfer.js';
import { plural, ago, showAs } from '../format.js';
import { axis, domain, label, status, value, KEY } from '../model.js';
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
  S.samples = [...list]
    .sort((a, b) => ((ORDER.indexOf(a.id) + 99) % 99) - ((ORDER.indexOf(b.id) + 99) % 99))
    .map((s) => ({
      id: s.id,
      name: s.name,
      text: s.description,
      domain: s.domain,
      files: {
        start: JSON.stringify({ simulation: s.simulation }, null, 2),
        ...(s.changes ? { changes: s.changes } : {}),
        ...(s.generator ? { generator: s.generator } : {}),
        ...(s.constraints ? { constraints: s.constraints } : {})
      }
    }));
}
export const sample = (id) => S.samples.find((s) => s.id === id);
const runSample = (s) => resolve({ changes: '', generator: '', constraints: '', ...s.files }).m;
export function readyDemo() {
  if (!S.demo && sample(DEMO)) {
    S.demo = runSample(sample(DEMO));
    S.demoId = DEMO;
    S.t = 516;
  }
}
/* Each sample's fingerprint comes from running it. One at a time, so the page stays responsive. */
export async function drawSamples() {
  for (const s of S.samples)
    if (!s.summary) {
      await new Promise((ok) => setTimeout(ok));
      const m = s.id === DEMO ? S.demo : runSample(s);
      s.summary = m && {
        ...summaryOf(m),
        problems: 0,
        label: m.multi ? plural(Math.ceil(m.t1 / 1440), 'day') : `${label(m, m.t0)} to ${label(m, m.t1)}`
      };
      if (S.screen === 'projects') render();
    }
}

/* ---------- The screen ---------- */
const starts = (main) =>
  html`<div class="acts">
    ${btn('import', 'Import', { icon: 'import', cls: 'line' })}${btn('open-folder', 'Open folder', { icon: 'folder', cls: 'line' })}${btn('new', 'New project', { icon: 'plus', cls: main ? 'main' : 'line' })}
  </div>`;
const sampleRow = (s) =>
  html`<li data-key="${s.id}">
    <button type="button" class="go" data-act="run-sample" data-arg="${s.id}" aria-label="Run ${s.name}">
      ${icon('play')}
    </button>
    <div class="nm">
      <button type="button" class="cut" data-act="open-sample" data-arg="${s.id}">${s.name}</button>
      <p class="cut" data-tip="${s.text}">${s.domain}</p>
    </div>
    ${fingerprint(s.summary)}
    <div class="st">
      ${s.summary ? html`<strong>${plural(s.summary.tasks, 'task')}</strong>${s.summary.label}` : ''}
    </div>
    <span></span>
  </li>`;
const PLACE = { folder: (r) => r.folder, browser: () => 'In this browser', memory: () => 'In this tab only' };
function row(r) {
  const n = r.summary?.problems;
  const off = r.locked || r.gone;
  return html`<li data-key="${r.id}">
    ${r.locked ? html`<button type="button" class="go off" data-act="unlock" data-arg="${r.id}" aria-label="Allow access to ${r.name}">${icon('lock')}</button>` : html`<button type="button" class="go ${r.gone ? 'off' : ''}" data-act="run-project" data-arg="${r.id}" aria-label="Run ${r.name}" ${r.gone ? html`disabled` : ''}>${icon(r.gone ? 'x' : 'play')}</button>`}
    <div class="nm">
      <button
        type="button"
        class="cut"
        data-act="${r.locked ? 'unlock' : 'open-project'}"
        data-arg="${r.id}"
        ${r.gone ? html`disabled` : ''}
      >
        ${r.name}
      </button>
      <p class="cut">${PLACE[r.place]?.(r) || ''}</p>
    </div>
    ${fingerprint(r.summary)}
    <div class="st">
      <strong class="${n && !off ? 'bad' : ''}"
        >${r.gone ? 'Not found' : r.locked ? 'Needs access' : n ? html`${icon('problem')}${plural(n, 'problem')}` : r.summary ? 'No problems' : ''}</strong
      >${r.updatedAt ? `Edited ${ago(r.updatedAt)}` : ''}
    </div>
    ${btn('project-menu', '', { cls: 'icon', icon: 'more', label: `More for ${r.name}`, arg: r.id, menu: true })}
  </li>`;
}
const oldRows = () =>
  !S.old.length
    ? ''
    : html`<h2>
          From an earlier version<small
            >Kept in this browser by an older Studio. Move one to keep using it.</small
          >
        </h2>
        <ul class="proj">
          ${S.old.map(
            (p) =>
              html`<li>
                <button
                  type="button"
                  class="go off"
                  data-act="bring-old"
                  data-arg="${p.id}"
                  aria-label="Move ${p.name}"
                >
                  ${icon('import')}
                </button>
                <div class="nm">
                  <button type="button" class="cut" data-act="bring-old" data-arg="${p.id}">
                    ${p.name || 'Untitled project'}
                  </button>
                  <p>${p.updatedAt ? `Edited ${ago(p.updatedAt)}` : 'Older format'}</p>
                </div>
                <span></span>
                <div class="st"></div>
                ${btn('drop-old', '', { cls: 'icon', icon: 'trash', label: `Delete ${p.name || 'project'}`, arg: p.id })}
              </li>`
          )}
        </ul>`;

export function projects(width) {
  const first = !S.rows.length && !S.old.length;
  const more = first ? S.samples.filter((s) => s.id !== DEMO) : S.samples;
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
        S.rows.length
          ? html`<ul class="proj">
              ${S.rows.map(row)}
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
  const m = S.demo;
  if (!m) return html`<div class="hero wait"></div>`;
  const W = Math.min(width, 1184) - 64 - 48;
  const [a, b] = domain(m);
  const ax = axis(a, b, W);
  const heat = m.series.get(`steam_steriliser${KEY}chamber_temperature_c`);
  const on = m.timed.filter((t) => status(t, S.t) === 'active');
  let top = 0;
  const rows = m.performers.map((p) => {
    const l = lane(m, p.tasks, ax, W);
    const at = top;
    top += l.height;
    return html`<div style="position:absolute;inset:${at}rem 0 auto;height:${l.height}rem">${l.bars}</div>`;
  });
  return html`<section class="hero" aria-label="Sample: ${sample(DEMO).name}">
    <div class="stage" data-axis="${a},${b}">
      <div class="trace">
        ${heat ? html`${plot(heat, ax, S.t)}<span class="reading"><b data-value="${heat.object} ${heat.property}">${showAs(heat.property, value(m, heat.object, heat.property, S.t))}</b> in the steriliser</span>` : ''}
      </div>
      <div class="rows" style="height:${top}rem">${rows}</div>
      <i class="head-line"></i>
      <div class="ticks" aria-hidden="true">
        ${ticksOf(m, ax).map((t) => html`<span style="left:${ax.x(t)}%">${tickText(m, ax, t)}</span>`)}
      </div>
    </div>
    <footer>
      <button
        type="button"
        class="playbtn"
        data-act="play"
        aria-label="${S.playing ? 'Pause' : 'Play'} the sample"
      >
        ${icon(S.playing ? 'pause' : 'play')}
      </button>
      <div class="clock" data-clock>${clockFace(label(m, S.t))}</div>
      <p>
        <b>${sample(DEMO).name}</b
        ><span class="soft"
          >${on.map((t) => t.name).join(' and ') || (S.t >= m.t1 ? 'Finished' : 'Between tasks')}</span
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
  (title, f) =>
  async (...a) => {
    try {
      return await f(...a);
    } catch (e) {
      failed(title)(e);
      return undefined;
    }
  };
const locked = (p) =>
  dialog({
    title: `Studio needs access to “${p.name}”`,
    body: html`<p>The browser asks again after a while before a page may use a folder.</p>`,
    foot: html`${btn('dismiss', 'Cancel', { cls: 'line' })}${btn(null, 'Allow access', { cls: 'main', type: 'submit', focus: true })}`,
    submit: () => true
  }).done.then((yes) => yes && openProject(p.id, { ask: true }));
export const openProject = guard('This project did not open', async (id, o = {}) => {
  const p = await store.open(id, { ask: o.ask !== false });
  if (p?.locked) return o.quiet ? null : locked(p);
  if (!p) return null;
  enter(p, o);
  if (o.run) play(true);
  return p;
});
export const openSample = guard('This sample did not open', async (id, o = {}) => {
  enter(await store.openSample(sample(id)), o);
  if (o.run) play(true);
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
const keepSafe = (p) => {
  if (p.place === 'browser') store.persist();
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
        >${S.samples.map((s) => html`<label><input type="radio" name="from" value="${s.id}" ${from === s.id ? html`checked` : ''} /><span>${s.name}</span>${fingerprint(s.summary)}<small>${s.text}</small></label>`)}
      </div>`
    )}${where()}`,
    foot: html`${btn('dismiss', 'Cancel', { cls: 'line' })}${btn(null, 'Create project', { cls: 'main', type: 'submit' })}`,
    submit: async (data) => {
      const name = String(data.get('name')).trim() || 'Untitled project';
      const s = sample(data.get('from'));
      const parent = await parentFor(data);
      if (parent === undefined) return false;
      const p = await store.create({ name, files: s ? s.files : { start: blank.start(name) }, parent });
      keepSafe(p);
      enter(p, { fresh: true });
      return true;
    }
  });
}
const openFolder = guard('This folder did not open', async () => {
  const p = await store.openFolder();
  if (!p) return;
  if (p.locked) return toast(`Studio was not given access to “${p.name}”.`);
  enter(p);
  if (p.copied) toast('Opened as a separate copy.');
});
const pickFile = (accept, multiple) =>
  new Promise((ok) => {
    const i = document.createElement('input');
    i.type = 'file';
    i.accept = accept;
    i.multiple = Boolean(multiple);
    i.addEventListener('change', () => ok([...i.files]));
    i.addEventListener('cancel', () => ok([]));
    i.click();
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
      const p = await store.create({
        name: got.name,
        files: got.files,
        seed: got.seed,
        settings,
        assets: got.assets,
        parent
      });
      keepSafe(p);
      enter(p, { fresh: true });
      toast(`Imported ${got.name}.`);
      return true;
    }
  });
});

/* ---------- One project ---------- */
const entry = (id) =>
  S.project?.id === id && S.screen !== 'projects' ? S.project : S.rows.find((r) => r.id === id) || S.project;
const rename = guard('The name was not changed', async (id) => {
  const p = entry(id);
  const name = await ask({ title: 'Rename project', label: 'Name', value: p.name, yes: 'Rename', max: 120 });
  if (!name || name === p.name) return;
  await store.rename(p.id, name);
  await refreshRows();
});
const duplicate = guard('The project was not duplicated', async (id) => {
  const p = entry(id);
  if (p.place === 'sample') {
    await store.save();
    return toast('Studio now keeps your own copy of this sample.');
  }
  const copy = await store.duplicate(p.id);
  if (!copy) return;
  keepSafe(copy);
  await refreshRows();
  toast(`Created “${copy.name}” in this browser.`, { text: 'Open it', run: () => openProject(copy.id) });
});
const remove = guard('The project was not removed', async (id) => {
  const p = entry(id);
  const folder = p.place === 'folder';
  const yes = await confirm(
    folder
      ? {
          title: `Remove “${p.name}” from the list?`,
          text: 'The folder and its files stay on this computer. You can open it again at any time.',
          yes: 'Remove from list'
        }
      : {
          title: `Delete “${p.name}”?`,
          text: 'It lives only in this browser, so this deletes its files, images and checkpoints. Export it first if you might want it back.',
          yes: 'Delete project'
        }
  );
  if (!yes) return;
  const open = S.project?.id === p.id;
  await store.remove(p.id);
  if (open) S.project = null;
  if (open) go('projects');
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
  const p = await store.saveToFolder();
  if (!p) return;
  S.notice = null;
  toast(`Saved in the folder “${p.dir.name}”. Studio saves there as you work.`);
  render();
});
const exportProject = guard('The project was not exported', async (id) => {
  const p = !id || S.project?.id === id ? S.project : await store.peek(id);
  if (!p) return;
  const rules = Boolean(p.settings?.customMetrics?.catalog || p.settings?.customMetrics?.validator);
  dialog({
    title: `Export “${p.name}”`,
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
      const as = data.get('as');
      if (as === 'zip') {
        const { name, blob } = await exportZip(p, store, { rules: data.has('rules') });
        download(blob, name);
      } else
        for (const f of exportParts(p).slice(0, as === 'start' ? 1 : 4)) {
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
  const list = [...S.project.checkpoints].reverse();
  dialog({
    title: 'Checkpoints',
    body: list.length
      ? html`<ul class="list">
          ${list.map(
            (c) =>
              html`<li class="entry">
                ${icon('disk')}<span><b>${c.label}</b></span
                >${btn('restore', 'Restore', { cls: 'line', arg: c.id })}<span class="d"
                  >${ago(c.createdAt)}</span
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
  const p = S.project;
  if (!p) return '';
  const text = (i, t, cls = '') =>
    html`<span class="saved ${cls}" role="status" title="${t}"
      >${i ? icon(i) : ''}<span class="cut">${t}</span></span
    >`;
  const keep = btn('save-folder', 'Save to a folder', { icon: 'folder', cls: 'line keep' });
  if (state === 'lesson') return text('', 'Tutorial, nothing here is saved');
  if (state === 'failed' || state === 'locked')
    return html`${text('problem', 'Not saved', 'bad')}${btn(state === 'locked' ? 'restore-access' : 'retry', state === 'locked' ? 'Allow access' : 'Try again', { cls: 'line keep' })}`;
  if (state === 'saving') return text(p.place === 'folder' ? 'folder' : 'browser', 'Saving');
  if (p.place === 'sample') return html`${text('', 'Sample, not saved')}${keep}`;
  if (p.place === 'memory') return html`${text('problem', 'In this tab only')}${keep}`;
  return p.place === 'browser'
    ? html`${text('browser', 'Saved in this browser')}`
    : text('folder', `Saved in ${p.dir.name}`);
}
/* Said once, and over the work rather than above it, so nothing moves while someone is dragging. */
export const notice = () =>
  S.project?.place === 'browser' &&
  !S.noticed &&
  !S.lesson &&
  S.screen !== 'projects' &&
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
  const p = S.project;
  const out = [];
  if (state === 'locked')
    out.push(
      html`<div class="banner bad" role="alert">
        ${icon('lock')}
        <p>
          Studio no longer has access to the folder “${p.dir?.name}”, so your latest changes are not saved.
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
  if (p?.place === 'memory')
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
    const t = S.t;
    openSample(DEMO, { screen: 'simulate' }).then(() => {
      S.t = t;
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
    S.noticed = true;
    savePrefs();
    render();
  },
  'bring-old': guard('The project was not moved', async (id) => {
    const p = await store.bringForward(id);
    await refreshRows();
    if (p) openProject(p.id);
  }),
  'drop-old': guard('The project was not deleted', async (id) => {
    const p = S.old.find((x) => x.id === id);
    if (
      await confirm({
        title: `Delete “${p.name || 'this project'}”?`,
        text: 'This deletes the copy an earlier version of Studio kept in this browser. It cannot be undone.',
        yes: 'Delete'
      })
    ) {
      await store.removeOld(id);
      await refreshRows();
    }
  }),
  'name-menu': (_, e) => {
    const sample = S.project.place === 'sample';
    menu(e, [
      { text: 'Rename', icon: 'text', run: () => rename(S.project.id) },
      { text: 'Duplicate', icon: 'copy', run: () => duplicate(S.project.id) },
      S.project.place !== 'folder' && { text: 'Save to a folder', icon: 'folder', run: save },
      '-',
      { text: 'Save a checkpoint', icon: 'disk', key: '⌘S', run: checkpoint },
      { text: 'Checkpoints', icon: 'undo', run: checkpoints },
      '-',
      { text: 'Export', icon: 'export', run: () => exportProject() },
      { text: 'Project settings', icon: 'gear', run: () => panels.settings() },
      !sample && '-',
      !sample && {
        text: S.project.place === 'folder' ? 'Remove from Projects' : 'Delete',
        icon: 'trash',
        run: () => remove(S.project.id)
      }
    ]);
  },
  'project-menu': (id, e) => {
    const r = S.rows.find((x) => x.id === id);
    const off = r.gone || r.locked;
    menu(e, [
      r.locked && { text: 'Allow access', icon: 'lock', run: () => openProject(id, { ask: true }) },
      { text: 'Open', icon: 'open', disabled: r.gone, run: () => openProject(id) },
      { text: 'Rename', icon: 'text', disabled: off, run: () => rename(id) },
      { text: 'Duplicate', icon: 'copy', disabled: off, run: () => duplicate(id) },
      { text: 'Export', icon: 'export', disabled: off, run: () => exportProject(id) },
      '-',
      { text: r.place === 'folder' ? 'Remove from Projects' : 'Delete', icon: 'trash', run: () => remove(id) }
    ]);
  }
};
