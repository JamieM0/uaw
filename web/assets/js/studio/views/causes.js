/* What caused a value: the task, or the Generator, that the run names for it. Nothing here works it out
   from times. */
import { html } from '../html.js';
import { btn } from '../ui.js';
import { label } from '../model.js';
import { openAt } from '../source.js';

const DID = { start: 'started', completion: 'finished', interruption: 'was interrupted' };
/* One entry for each task, or the Generator, however many effects it had. */
export function namedCauses(model, effects) {
  const out = new Map();
  for (const { source, task_id: id, phase, time } of effects) {
    const key = `${id ?? ''}|${phase ?? ''}|${time}`;
    if (!out.has(key))
      out.set(key, {
        key,
        id: source === 'task' ? id : null,
        text:
          source === 'task'
            ? `${model.taskById.get(id)?.name || model.nameOf(id)} ${DID[phase] || 'changed it'}`
            : 'The Generator',
        time: time - model.frame.offset
      });
  }
  return [...out.values()];
}
export const causesOf = (model, object, property, time) =>
  namedCauses(model, model.causesOf(object, property, time));
/* open: 'select-task' stays in this view, 'open-task' goes to the Timeline. at: a time is written only
   when it differs from this one. */
export function causeLinks(model, causes, { open = 'select-task', at = null, most = 3 } = {}) {
  if (!causes.length) return '';
  const shown = causes.slice(-most);
  const words = ({ text, time }) =>
    at == null || Math.abs(time - at) < 1e-6 ? text : `${text}, ${label(model, time)}`;
  return html`${shown.map((cause) =>
    cause.id && model.taskById.has(cause.id)
      ? btn(open, words(cause), { cls: 'link cause', arg: cause.id })
      : cause.id
        ? html`<span class="soft">${words(cause)}</span>`
        : btn('open-generator', words(cause), { cls: 'link cause' })
  )}${causes.length > shown.length ? html`<span class="soft">and ${causes.length - shown.length} more</span>` : ''}`;
}
export const acts = { 'open-generator': () => openAt('generator', 0) };
