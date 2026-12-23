/* Two versions of a file side by side. */
import { monaco, plain, load, OPTIONS } from './monaco.js';
import { html } from './html.js';

/* ---------- Comparing two versions ---------- */
export async function diff(box, before, after, language = 'json') {
  if (!monaco && !plain) await load();
  if (!box.isConnected) return () => {};
  if (plain) {
    box.innerHTML = html`<textarea class="input mono" readonly aria-label="The new version">
${after}</textarea>`;
    return () => {};
  }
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
