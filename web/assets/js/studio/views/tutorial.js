/* The tutorial: a real project on loan. The person's own work is set aside and given back at the end.
   Its steps are done with the same controls as any project, and a step is done when the project shows it. */
import { btn, icon } from '../ui.js';
import {
  studio,
  store,
  enter,
  change,
  edit,
  recompute,
  render,
  refreshRows,
  openProblems,
  goTo,
  select
} from '../session.js';
import { play, setTime } from '../clock.js';
import { value } from '../model.js';
import { commitAll } from '../source.js';
import { html, raw } from '../html.js';
import { confirm, toast } from '../layers.js';
import { addLocation, addTask, item, setAt } from '../edit.js';
import { addChange } from '../changes-source.js';
import { addRule, checkFor } from '../rules-source.js';
import { readingOf } from '../run.js';
import { newProject } from './project-dialogs.js';

const CONTENT = '/assets/static/tutorial-content.json';
let steps = null;
/* A step is done when the project itself shows it. */
const ends = (model, id) => model && value(model, id, 'quantity', model.end);
const has = (id) => studio.model?.byId.get(id)?.properties?.quantity;
const brokeParts = () => openProblems().find((problem) => problem.objects?.includes('parts'));
const DONE = {
  parts_three: () => has('parts') === 3,
  place_drawn: () => studio.model?.locations.length > 1,
  task_added: () => studio.model?.timed.some((task) => task.performerId),
  kit_packed: () => ends(studio.model, 'parts') < has('parts') && ends(studio.model, 'kits') > 0,
  finished: () => studio.model?.timed.length > 0 && studio.time >= studio.model.end - 0.01,
  rule_added: () => studio.model?.constraints.length > 0,
  violation_followed: () => {
    if (studio.screen === 'simulate' && studio.view.simulate === 'problems' && brokeParts())
      studio.lesson.saw = true;
    return Boolean(studio.lesson.saw) && !openProblems().length;
  }
};
/* What the button that helps does. Someone who skips a step gets the same, so the next one has what it needs. */
const write = (part, text) => {
  change({ [part]: text }, { flash: true });
  recompute();
  render();
};
const setParts = (quantity) => {
  edit((sim) => setAt(item(sim, 'object', 'parts'), 'properties.quantity', quantity), { flash: true });
  select('object', 'parts', { inspect: 'start', stay: true });
};
const HELP = {
  parts_three: () => setParts(3),
  place_drawn: () => {
    const shape = { x: 280, y: 40, width: 120, height: 120 };
    const id = edit((sim) => addLocation(sim, { name: 'Finished kits', shape }), { flash: true });
    select('location', id);
  },
  task_added: () => {
    const { frame } = studio.model;
    const id = edit(
      (sim) => addTask(sim, frame, { name: 'Pack kit', performer: 'packer', start: 540, duration: 10 }),
      { flash: true }
    );
    select('task', id);
  },
  kit_packed: () => {
    const { id } = studio.model.timed.at(-1);
    let text = studio.project.files.changes;
    for (const [target, by] of [
      ['parts', -1],
      ['kits', 1]
    ])
      text = addChange(text, readingOf(text), id, {
        kind: 'change',
        phase: 'completion',
        target,
        property: 'quantity',
        value: by
      });
    write('changes', text);
  },
  rule_added: () => {
    const message = 'Parts quantity is never below 0';
    const rule = {
      kind: 'limit',
      object: 'parts',
      property: 'quantity',
      limit: 'min',
      value: 0,
      severity: 'error',
      message
    };
    write(
      'constraints',
      addRule(studio.project.files.constraints, 'parts.min_quantity', message, checkFor(rule)).text
    );
  },
  violation_followed: () => {
    if (!brokeParts()) return setParts(0);
    if (studio.lesson.saw) return setParts(3);
    studio.problemKey = brokeParts().key;
    return goTo('simulate', 'problems');
  }
};
/* Breaking a rule has three parts, so its button says which one is next. */
const helpText = ({ help, done }) =>
  done !== 'violation_followed' || !brokeParts()
    ? help
    : studio.lesson.saw
      ? 'Put the parts back'
      : 'Open the problem';
const step = () => steps[studio.lesson.step];
/* Called on every redraw, so the panel knows the moment a step is done. */
const finished = () => {
  const s = step();
  return (studio.lesson.done[s.id] ||= !s.done || DONE[s.done]());
};

export function lesson() {
  const current = step();
  const done = finished();
  const last = studio.lesson.step === steps.length - 1;
  return html`<section class="lesson" aria-label="Tutorial">
    <div class="words">
      <h2>${current.title}<span>${studio.lesson.step + 1} of ${steps.length}</span></h2>
      <div class="prose">${raw(current.instructions)}</div>
      ${done && current.success ? html`<p class="met" role="status">${icon('check')}${current.success}</p>` : ''}
    </div>
    <div class="acts">
      ${studio.lesson.step ? btn('lesson-back', 'Back') : ''}${
        current.help && !done ? btn('lesson-help', helpText(current), { cls: 'line' }) : ''
      }${btn('lesson-source', studio.sidePanel === 'source' ? 'Hide the source' : 'Show the source', {
        cls: 'line',
        icon: 'code'
      })}${
        last
          ? html`${btn('lesson-end', 'Finish', { cls: 'line' })}${btn(
              'lesson-own',
              'Start your own project',
              {
                cls: 'main'
              }
            )}`
          : done
            ? btn('lesson-next', 'Next', { cls: 'main' })
            : btn('lesson-next', 'Skip this step', { cls: 'line' })
      }${last ? '' : btn('lesson-leave', '', { icon: 'x', cls: 'icon', label: 'Leave the tutorial' })}
    </div>
  </section>`;
}
function arrive() {
  const { open, source } = step();
  studio.screen = open.screen;
  studio.view[open.screen] = open.view;
  studio.tool = 'select';
  studio.inspect = 'now';
  /* The source stays beside the work once someone has asked for it. */
  studio.sidePanel = studio.sidePanel === 'source' ? 'source' : 'inspector';
  studio.file = source;
  studio.editorScope = 'whole';
  studio.playing = false;
  const task = open.select === 'task' && studio.model?.timed.at(-1);
  studio.selection = task ? { kind: 'task', id: task.id } : null;
  render();
  if (open.time != null) setTime(open.time, { force: true });
}
async function start() {
  if (studio.lesson) return;
  commitAll();
  steps ||= (await (await fetch(CONTENT)).json()).steps;
  const from = studio.screen;
  const p = await store.borrow(steps[0].files);
  play(false);
  enter(p, {
    lesson: { step: 0, done: {}, saw: false, from, panel: studio.sidePanel, file: studio.file },
    screen: 'model',
    fresh: true
  });
  studio.sidePanel = 'inspector';
  arrive();
}
async function end() {
  commitAll();
  const { from, panel, file } = studio.lesson;
  const project = store.giveBack();
  studio.lesson = null;
  studio.playing = false;
  studio.sidePanel = panel;
  studio.file = file;
  if (project) enter(project, { screen: from === 'projects' ? 'model' : from });
  if (!project || from === 'projects') {
    if (!project) {
      studio.project = null;
      studio.model = null;
    }
    studio.screen = 'projects';
    await refreshRows();
  }
  render();
}
export const acts = {
  tutorial: start,
  'lesson-next': () => {
    commitAll();
    const { done } = step();
    /* The story goes on from what this step would have made. The last two change nothing that is needed. */
    if (!finished() && done !== 'violation_followed') HELP[done]?.();
    studio.lesson.step = Math.min(studio.lesson.step + 1, steps.length - 1);
    arrive();
  },
  'lesson-back': () => {
    commitAll();
    studio.lesson.step--;
    arrive();
  },
  'lesson-help': () => {
    commitAll();
    HELP[step().done]();
  },
  'lesson-source': () => {
    studio.sidePanel = studio.sidePanel === 'source' ? 'inspector' : 'source';
    studio.file = step().source;
    render();
  },
  'lesson-own': async () => {
    await end();
    newProject();
  },
  'lesson-end': async () => {
    await end();
    toast('You can start the tutorial again from the help menu.');
  },
  'lesson-leave': async () => {
    if (
      await confirm({
        title: 'Leave the tutorial?',
        danger: false,
        yes: 'Leave',
        no: 'Stay',
        text: `You are on step ${studio.lesson.step + 1} of ${steps.length}. Your own project is waiting as you left it.`
      })
    )
      end();
  }
};
