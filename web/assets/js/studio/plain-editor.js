/* A plain text box with line numbers. It shows a file while the code editor is on its way, and does the
   whole job when the network never brings it. Its lines sit where the code editor puts them, so the
   change from one to the other moves nothing. */
import { html, $ } from './html.js';
import { smallest } from './source-tools.js';

const LINE = 20;
const TOP = 6;
/* The line, from 1, that holds a position in the text. */
export const lineOf = (text, at) => text.slice(0, at).split('\n').length;

const NOTES = {
  slow: 'The full editor is still loading. This plain one edits the same file, and nothing you type is lost.',
  failed:
    'The full editor could not load, so this is a plain text box. Check the connection and reload to get it back.'
};

/* on: { typed, blur, moved, undo, redo, composed }. */
export function plainEditor(on) {
  const host = document.createElement('div');
  host.className = 'code-host plain-code';
  host.innerHTML = html`<p class="plain-note" role="status" hidden></p>
    <div class="plain-body">
      <div class="plain-under" aria-hidden="true">
        <i class="hit" hidden></i>
        <pre></pre>
      </div>
      <textarea spellcheck="false" autocapitalize="off" autocomplete="off" wrap="off"></textarea>
    </div>`;
  const box = $('textarea', host);
  const under = $('.plain-under', host);
  const note = $('.plain-note', host);
  const hit = $('.hit', host);
  let count = 0;
  const number = () => {
    const lines = box.value.split('\n').length;
    if (lines === count) return;
    count = lines;
    $('pre', host).textContent = Array.from({ length: lines }, (_, index) => index + 1).join('\n');
  };
  const view = {
    host,
    box,
    file: '',
    composing: false,
    /* Replaces only what differs, so the cursor stays with the words it was in. */
    setText(text) {
      const change = smallest(box.value, text);
      box.setRangeText(change.text, change.start, change.end, 'preserve');
      number();
    },
    open(file, text, label) {
      view.file = file;
      box.setAttribute('aria-label', label);
      box.value = text;
      box.setSelectionRange(0, 0);
      box.scrollTop = 0;
      number();
    },
    note(stage) {
      note.hidden = !NOTES[stage];
      note.textContent = NOTES[stage] || '';
    },
    mark(lines) {
      hit.hidden = !lines;
      if (!lines) return;
      hit.style.top = `${TOP + (lines[0] - 1) * LINE}px`;
      hit.style.height = `${(lines[1] - lines[0] + 1) * LINE}px`;
    },
    /* Scrolls to a line when it is out of sight. */
    reveal(line) {
      const top = TOP + (line - 1) * LINE;
      if (top < box.scrollTop || top + LINE > box.scrollTop + box.clientHeight)
        box.scrollTop = Math.max(0, top - box.clientHeight / 3);
    },
    /* Where the cursor is on the screen. The words before it are measured in the box's own face. */
    caret() {
      const before = box.value.slice(0, box.selectionEnd);
      const ruler = document.createElement('span');
      ruler.className = 'ruler';
      ruler.style.font = getComputedStyle(box).font;
      ruler.textContent = before.slice(before.lastIndexOf('\n') + 1);
      document.body.append(ruler);
      const across = ruler.getBoundingClientRect().width;
      ruler.remove();
      const { left, top } = box.getBoundingClientRect();
      const x = left + parseFloat(getComputedStyle(box).paddingLeft) + across - box.scrollLeft;
      const y = top + TOP + (lineOf(before, before.length) - 1) * LINE - box.scrollTop;
      return { x, y, bottom: y + LINE };
    },
    /* As typing does, so that the browser's own events follow. */
    insert(from, to, text) {
      box.focus({ preventScroll: true });
      box.setSelectionRange(from, to);
      document.execCommand('insertText', false, text);
    }
  };
  box.addEventListener('input', () => {
    number();
    on.typed();
  });
  box.addEventListener('blur', on.blur);
  for (const name of ['keyup', 'click']) box.addEventListener(name, on.moved);
  box.addEventListener('scroll', () => {
    under.style.transform = `translateY(${-box.scrollTop}px)`;
  });
  box.addEventListener('compositionstart', () => {
    view.composing = true;
  });
  /* Firefox ends a composition before it reports the input. The text counts as typed from here, and the
     redraw comes after both, so it cannot put the old text back. */
  box.addEventListener('compositionend', () => {
    view.composing = false;
    on.typed();
    setTimeout(on.composed);
  });
  box.addEventListener('keydown', (event) => {
    if (!(event.metaKey || event.ctrlKey) || event.altKey) return;
    const key = event.key.toLowerCase();
    if (key !== 'z' && key !== 'y') return;
    event.preventDefault();
    if (key === 'y' || event.shiftKey) on.redo();
    else on.undo();
  });
  return view;
}
