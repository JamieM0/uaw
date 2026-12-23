/* Editor: two source files side by side, with the clock underneath. */
import { html } from '../ui.js';
import { S } from '../session.js';
import { pane } from '../source.js';

export function editor(width) {
  const narrow = width < 760;
  const two = S.panes.length > 1 && !narrow;
  return html`<div class="panes ${two ? '' : 'one'}" style="--share:${two ? S.ratio : 100}%">
    ${pane(0, !two, narrow)}${two ? html`<i class="split" role="separator" tabindex="0" aria-orientation="vertical" aria-label="Resize the two files" aria-valuenow="${Math.round(S.ratio)}" aria-valuemin="20" aria-valuemax="80" data-split="panes"></i>${pane(1, false, false)}` : ''}
  </div>`;
}
