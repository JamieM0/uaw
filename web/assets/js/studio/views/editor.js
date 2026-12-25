/* Editor: two source files side by side, with the clock underneath. */
import { studio } from '../session.js';
import { html } from '../html.js';
import { pane } from './source-pane.js';

export function editor(width) {
  const narrow = width < 760;
  const two = studio.panes.length > 1 && !narrow;
  return html`<div class="panes ${two ? '' : 'one'}" style="--share:${two ? studio.paneRatio : 100}%">
    ${pane(0, !two, narrow)}${
      two
        ? html`<i
              class="split"
              role="separator"
              tabindex="0"
              aria-orientation="vertical"
              aria-label="Resize the two files"
              aria-valuenow="${Math.round(studio.paneRatio)}"
              aria-valuemin="20"
              aria-valuemax="80"
              data-split="panes"
            ></i
            >${pane(1, false, false)}`
        : ''
    }
  </div>`;
}
