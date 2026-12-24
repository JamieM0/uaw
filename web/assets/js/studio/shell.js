/* The frame around every view: the header, the toolbar, the messages under it and the playback dock. */
import { $, raw, html } from './html.js';
import { btn, icon, tabs, count, empty } from './ui.js';
import * as commands from './commands.js';
import { studio, momentOpen, roomy, SCREENS, VIEWS } from './state.js';
import { redoes, render, toFix, undoes } from './session.js';
import * as projects from './views/projects.js';
import { plural, sentence } from './format.js';
import { status, DAY, label } from './model.js';
import { domain, axis } from './time-axis.js';
import { range } from './clock.js';
import { strip, ticksOf, tickText, flags } from './parts.js';
import * as process from './views/process.js';
import * as objects from './views/objects.js';
import * as timeline from './views/timeline.js';
import * as physical from './views/physical.js';
import * as digital from './views/digital.js';
import * as displays from './views/displays.js';
import * as problemsView from './views/problems.js';
import * as rules from './views/rules.js';

export const el = {
  app: $('#app'),
  head: $('#head'),
  main: $('#main'),
  side: $('#side'),
  dock: $('#dock')
};
export const root = document.documentElement;

/* ---------- Header ---------- */
const logo = raw($('#mark').innerHTML);
export function head() {
  const end = (inside) =>
    html`<div class="end">
      ${inside}${btn('search', 'Search', {
        icon: 'search',
        cls: 'searchbtn',
        title: 'Search',
        after: html`<kbd>${commands.keyText('mod+k')}</kbd>`
      })}${
        inside
          ? btn('agent', '', {
              icon: 'agent',
              cls: 'icon wide',
              label: 'Agent',
              pressed: studio.sidePanel === 'agent'
            })
          : ''
      }${btn('theme', '', {
        icon: dark() ? 'sun' : 'moon',
        cls: 'icon wide',
        label: dark() ? 'Use the light theme' : 'Use the dark theme'
      })}${btn('app-menu', '', { icon: 'help', cls: 'icon', label: 'Help and settings', menu: true })}
    </div>`;
  if (studio.screen === 'projects' || !studio.project)
    return html`<div>
        <a class="mark" href="/" title="WorkSpec">${logo}<span>WorkSpec Studio</span></a>
      </div>
      <nav></nav>
      ${end('')}`;
  const count = toFix().length;
  const known = studio.model && !studio.needsCheck;
  return html`<div>
      <button type="button" class="mark" data-act="screen" data-arg="projects" aria-label="Projects">
        ${logo}</button
      >${btn('screen', 'Projects', { arg: 'projects', cls: 'crumb up' })}<span
        class="slash"
        aria-hidden="true"
        >/</span
      ><button
        type="button"
        class="crumb name"
        data-act="name-menu"
        aria-haspopup="menu"
        ${studio.lesson ? html`disabled` : ''}
      >
        <span class="cut">${studio.project.name}</span>${icon('down')}</button
      >${projects.saved()}
    </div>
    <nav class="tabs" aria-label="Workspaces">
      ${SCREENS.map(
        ([id, t]) =>
          html`<button
            type="button"
            class="tab"
            data-act="screen"
            data-arg="${id}"
            ${id === studio.screen ? html`aria-current="page"` : ''}
          >
            <span class="grow" data-text="${t}">${t}</span>
          </button>`
      )}
    </nav>
    ${end(
      html`<span class="btns travel"
          >${[
            ['undo', 'Undo', undoes(), 'mod+z'],
            ['redo', 'Redo', redoes(), 'mod+shift+z']
          ].map(([act, text, name, keys]) =>
            btn(act, '', {
              icon: act,
              cls: 'icon',
              label: name ? `${text} ${name}` : `Nothing to ${act}`,
              title: name ? `${text} ${name} (${commands.keyText(keys)})` : `Nothing to ${act}`,
              disabled: !name
            })
          )}</span
        >${btn(
          studio.needsCheck ? 'check' : 'view-simulate',
          studio.fault
            ? 'Cannot run'
            : studio.needsCheck
              ? 'Check now'
              : count
                ? plural(count, 'problem')
                : 'No problems',
          {
            arg: studio.needsCheck ? null : 'problems',
            icon: studio.fault || (known && count) ? 'problem' : studio.needsCheck ? 'refresh' : 'check',
            cls: `health ${studio.fault || (known && count) ? 'broken' : 'ok'}`,
            title: studio.fault ? studio.fault.message : 'Show problems'
          }
        )}`
    )}`;
}

/* ---------- Dock ---------- */
const doing = (model) => {
  const on = model.timed.filter((task) => status(task, studio.time) === 'active');
  return !model.timed.length
    ? 'Nothing to run yet'
    : studio.time >= model.end
      ? 'Finished'
      : on.length > 1
        ? `${on.length} tasks active`
        : on[0]?.name || (studio.time <= model.start ? 'Ready' : 'Between tasks');
};
export function dock() {
  const model = studio.model;
  if (!model)
    return html`<div class="transport">
        <button type="button" class="playbtn" disabled aria-label="Play">${icon('play')}</button>
      </div>
      <div class="halted">
        <p class="soft">There is nothing to play until the Starting State can be read.</p>
      </div>`;
  if (model.blocked)
    return html`<div class="transport">
        <button type="button" class="playbtn" disabled aria-label="Play">${icon('play')}</button
        ><span class="soft off">Playback is blocked</span>
      </div>
      <div class="halted" role="status">
        ${icon('problem')}
        <p class="cut" title="${model.blocked.message}">${model.blocked.message}</p>
        ${btn('problem', 'Show the problem', { cls: 'line', arg: model.blocked.key })}
      </div>`;
  const W = 1000;
  const [runStart, runEnd] = domain(model);
  const timeAxis = axis(runStart, runEnd, el.dock.clientWidth - 300 || W);
  const [viewStart, viewEnd] = range(model);
  const part =
    studio.screen === 'simulate' &&
    studio.view.simulate === 'timeline' &&
    (viewStart > runStart + 1e-6 || viewEnd < runEnd - 1e-6);
  timeAxis.dense = timeAxis.step >= DAY && (DAY / (runEnd - runStart)) * (el.dock.clientWidth - 300) < 56;
  return html`<div class="transport">
      <button
        type="button"
        class="playbtn"
        data-act="play"
        aria-label="${studio.playing ? 'Pause' : 'Play'}"
        ${model.timed.length ? '' : html`disabled`}
      >
        ${icon(studio.playing ? 'pause' : 'play')}
      </button>
      <div class="clock ${model.multi ? 'long' : ''}" data-clock>${label(model, studio.time)}</div>
      <span class="doing cut">${doing(model)}</span>
      <div class="steps">
        ${btn('step', '', { icon: 'back', cls: 'icon', label: 'Previous change', arg: -1 })}${btn(
          'step',
          '',
          { icon: 'fwd', cls: 'icon', label: 'Next change', arg: 1 }
        )}${btn('speed', `${studio.speed}×`, {
          cls: 'speed',
          label: `Playback speed, ${studio.speed} times`,
          title: 'Playback speed',
          menu: true
        })}
      </div>
    </div>
    <div class="strip" data-scrub="all" data-axis="${runStart},${runEnd}">
      ${strip(model)}${
        part
          ? html`<i
              class="window"
              style="left:${timeAxis.percentAt(viewStart).toFixed(3)}%;width:${(
                timeAxis.percentAt(viewEnd) - timeAxis.percentAt(viewStart)
              ).toFixed(3)}%"
              data-tip="The part of the run shown above. Drag to move it."
            ></i>`
          : ''
      }
      <div class="ticks" aria-hidden="true">
        ${ticksOf(model, timeAxis).map(
          (t) => html`<span style="left:${timeAxis.percentAt(t)}%">${tickText(model, timeAxis, t)}</span>`
        )}
      </div>
      ${flags(model, timeAxis, toFix())}<i class="head-line"></i
      ><button
        type="button"
        class="grip"
        role="slider"
        aria-label="Time"
        aria-valuemin="${Math.round(runStart)}"
        aria-valuemax="${Math.round(runEnd)}"
        aria-valuenow="${Math.round(studio.time)}"
        aria-valuetext="${label(model, studio.time)}"
        data-grip
      ></button>
    </div>`;
}

/* ---------- Main ---------- */
export const VIEW = {
  process: [process.process, process.tools],
  objects: [objects.objects, objects.tools],
  timeline: [timeline.timeline, timeline.tools],
  physical: [physical.physical, physical.tools],
  digital: [digital.digital, digital.tools],
  displays: [displays.displays, displays.tools],
  problems: [problemsView.problems],
  rules: [rules.rules, rules.tools]
};
const counts = (model) => ({
  process: model.tasks.length,
  objects: model.objects.length,
  physical: model.locations.length,
  digital: model.digital.locations.length,
  displays: model.displays.length
});
export function bar(model) {
  const on = studio.view[studio.screen];
  const tally = studio.screen === 'model' ? counts(model) : {};
  const bad = toFix().length;
  return html`<div class="bar">
    ${tabs(
      studio.screen === 'model' ? 'Model views' : 'Simulate views',
      VIEWS[studio.screen].map(([id, time]) => [
        id,
        time,
        id === 'problems'
          ? count(bad, bad > 0)
          : id === 'rules'
            ? count(model.constraints.length)
            : count(tally[id])
      ]),
      on,
      `view-${studio.screen}`
    )}
    <div class="tools">
      ${VIEW[on]?.[1]?.(model) || ''}${btn('source', 'Source', {
        icon: 'code',
        cls: 'opt',
        pressed: studio.sidePanel === 'source',
        title: `Show the source beside this, ${commands.keyText('mod+e')}`
      })}${
        on === 'timeline' || roomy()
          ? btn('moment', 'Now', {
              icon: 'panel',
              pressed: studio.sidePanel === 'inspector' && !studio.selection && momentOpen(),
              title: 'Show what happens at the current moment'
            })
          : ''
      }
    </div>
  </div>`;
}
export function fault() {
  const error = studio.fault;
  if (error.kind === 'version')
    return html`<div class="work">
      ${empty(
        'This project needs updating',
        'It is written for WorkSpec 1. Studio can convert it to WorkSpec 2.2, and shows you every change before anything is replaced.',
        html`${btn('update-version', 'Review the update', { cls: 'main' })}${btn('open-fault', 'Open in the editor', { cls: 'line' })}`
      )}
    </div>`;
  return html`<div class="work">
    ${empty(
      'The Starting State cannot be read',
      `Line ${error.line}: ${error.message}`,
      html`${btn('open-fault', `Open line ${error.line}`, {
        cls: 'main'
      })}${btn('checkpoints', 'Restore a checkpoint', { cls: 'line' })}`
    )}
  </div>`;
}
/* A message that appears moves the code editor down, and that closes its list of suggestions. So a
   mistake in code that someone is still typing waits for the list to close. */
let later;
function choosing() {
  clearTimeout(later);
  const open = Boolean($('.suggest-widget.visible') && !$('.banner.bad', el.main));
  if (open) later = setTimeout(() => render(), 400);
  return open;
}
export function banners() {
  const model = studio.model;
  const out = projects.banners();
  if (studio.screen === 'projects') return '';
  const wrong = studio.stale || model?.unread.length;
  if (wrong && choosing()) return out;
  if (studio.stale)
    out.push(
      html`<div class="banner bad" role="alert">
        ${icon('problem')}
        <p>
          Line ${studio.fault.line} of the Starting State has a mistake: ${studio.fault.message} Everything
          else shows the last version that worked.
        </p>
        ${btn('open-fault', `Open line ${studio.fault.line}`, { cls: 'line' })}
      </div>`
    );
  else if (model?.unread.length)
    out.push(
      html`<div class="banner bad" role="alert">
        ${icon('problem')}
        <p>
          ${sentence(model.problems.find((problem) => problem.key === model.unread[0].key).message)}
          ${
            model.unread[0].file === 'constraints'
              ? 'No rule in it can be tested until that is right.'
              : `The run leaves out everything in ${model.unread[0].file === 'changes' ? 'that file' : 'it'}, so no rule can be tested.`
          }
        </p>
        ${btn(
          'open-unread',
          model.unread[0].line ? `Open line ${model.unread[0].line}` : `Open ${model.unread[0].title}`,
          { cls: 'line' }
        )}
      </div>`
    );
  else if (model && model.version !== '2.2' && !studio.lesson)
    out.push(
      html`<div class="banner">
        ${icon('info')}
        <p>This project uses WorkSpec ${model.version || '2.0'}. Constraints and some checks need 2.2.</p>
        ${btn('update-version', 'Review the update', { cls: 'line' })}
      </div>`
    );
  return out;
}
export const dark = () => (root.dataset.theme ? root.dataset.theme === 'dark' : system.matches);
export const system = matchMedia('(prefers-color-scheme: dark)');
