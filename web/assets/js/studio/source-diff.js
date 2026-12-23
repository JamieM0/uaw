/* Two versions of a file side by side. */
import { monaco, load, OPTIONS } from './monaco.js';
import { html } from './html.js';

/* Shows both texts at once, and marks what differs when the code editor is there to do it. Returns
   what to call when the comparison closes. */
export function diff(box, before, after, language = 'json') {
  let close = () => {};
  let closed = false;
  const compare = () => {
    if (monaco && !closed && box.isConnected) close = marked(box, before, after, language);
  };
  if (monaco) compare();
  else {
    box.innerHTML = html`<div class="two-texts">
      <textarea class="input mono" readonly wrap="off" aria-label="The version now"></textarea>
      <textarea class="input mono" readonly wrap="off" aria-label="The new version"></textarea>
    </div>`;
    const [left, right] = box.querySelectorAll('textarea');
    left.value = before;
    right.value = after;
    load().then(compare);
  }
  return () => {
    closed = true;
    close();
  };
}
function marked(box, before, after, language) {
  box.replaceChildren();
  const original = monaco.editor.createModel(before, language);
  const modified = monaco.editor.createModel(after, language);
  const editor = monaco.editor.createDiffEditor(box, {
    ...OPTIONS,
    readOnly: true,
    originalEditable: false,
    renderSideBySide: box.clientWidth > 760,
    hideUnchangedRegions: { enabled: true, contextLineCount: 3, minimumLineCount: 6 },
    renderOverviewRuler: false
  });
  editor.setModel({ original, modified });
  return () => {
    editor.dispose();
    original.dispose();
    modified.dispose();
  };
}
