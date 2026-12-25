/* The emoji picker. There is one for the whole of Studio: it gives a task, an object or a location its icon,
   and puts an emoji into any text. The set comes from studio-emoji.json, and emoji-match.js says what fits. */
import { studio, chosen, edit, render } from '../session.js';
import * as edits from '../edit.js';
import { caretIn } from '../source.js';
import { parseTree, placeAt, fieldAt } from '../source-tools.js';
import { proseAt } from '../js-text.js';
import { humanise, isEmoji, plural, sentence, symbol } from '../format.js';
import { html, patch, $, $$ } from '../html.js';
import { btn, icon, pick } from '../ui.js';
import { hush, popover, stack, toast } from '../layers.js';
import { keyText } from '../commands.js';
import { shownAs } from '../parts.js';

/* ---------- The set ---------- */
let set = null;
let names = new Map();
let loading = null;
let asked = false;
/* Some fonts and files leave out the sign that asks for the coloured form. It is the same emoji. */
const bare = (emoji) => emoji.replace(/\ufe0f/g, '');
const nameOf = (emoji) => names.get(bare(emoji)) || '';
/* Fetched once, when an icon is first offered or the picker first opens. After a failure it can be asked
   for again. */
const load = () =>
  (loading ||= Promise.all([
    fetch('/assets/static/studio-emoji.json').then((answer) =>
      answer.ok ? answer.json() : Promise.reject(new Error('No emoji'))
    ),
    import('../emoji-match.js')
  ])
    .then(([data, match]) => {
      names = new Map(data.emoji.map((one) => [bare(one.e), one.name]));
      set = { data, ...match };
    })
    .catch((error) => {
      loading = null;
      throw error;
    }));

/* ---------- Recent choices ---------- */
const RECENT = 'uaw:studio-emoji';
const KEPT = 16;
function recents() {
  try {
    const list = JSON.parse(localStorage.getItem(RECENT));
    return Array.isArray(list) ? list.filter((one) => typeof one === 'string' && isEmoji(one)) : [];
  } catch {
    return [];
  }
}
function remember(emoji) {
  try {
    const others = recents().filter((one) => bare(one) !== bare(emoji));
    localStorage.setItem(RECENT, JSON.stringify([emoji, ...others].slice(0, KEPT)));
  } catch {
    /* Not remembered. */
  }
}

/* ---------- What a thing says about itself ---------- */
/* What carries an icon. */
const ICONED = ['task', 'object', 'location'];
const KIND = {
  actor: 'actor',
  equipment: 'equipment',
  resource: 'resource',
  product: 'product',
  service: 'digital',
  digital_object: 'digital',
  display: 'digital',
  screen_element: 'digital'
};
/* The words that describe an object, the most telling first, for a form or for the project. */
export const aboutObject = (sim, { name, type, role, place, states = [], description }) => {
  const is = [role, type && (sim.type_definitions?.[type]?.name || humanise(type))];
  return {
    name,
    is,
    text: [name, ...is, place, ...states, description],
    kind: type ? KIND[edits.baseType(sim, type)] : undefined
  };
};
export const aboutTask = ({ name, place, states = [], description }) => ({
  name,
  text: [name, place, ...states, description],
  kind: 'task'
});
export function describe(kind, id) {
  const { model } = studio;
  const raw = model && edits.item(model.sim, kind, id);
  if (!raw) return null;
  const name = raw.name || humanise(raw.id);
  const place = typeof raw.location === 'string' && raw.location ? model.place(raw.location) : '';
  const { state, role, description } = raw.properties || {};
  const says = { name, place, description: raw.description || description };
  if (kind === 'task') return aboutTask(says);
  if (kind === 'location') return { name, text: [name, says.description], kind: 'location' };
  const library = edits.librariesOf(model.sim)[raw.state_library];
  const states = [...new Set([state, ...(library?.states || [])])].filter((one) => typeof one === 'string');
  return aboutObject(model.sim, { ...says, type: raw.type, role, states: states.map(humanise) });
}
const wordsOf = (text) => text.filter((one) => typeof one === 'string' && one.trim());
/* Asked at every redraw, so the last answers are kept. */
const answers = new Map();
function suggested(text, kind, limit) {
  if (!set || !text.length) return [];
  const key = JSON.stringify([text, kind, limit]);
  if (!answers.has(key)) {
    if (answers.size > 200) answers.clear();
    answers.set(key, set.suggest(set.data, { text, kind, limit }));
  }
  return answers.get(key);
}
/* The one icon to offer. The name decides. When it says nothing, as "Alice" does, the role and the type do.
   A place or a state fits too many things to speak for one. */
const offerFor = (said) =>
  said?.name?.trim()
    ? suggested([said.name], said.kind, 1)[0] ||
      suggested(wordsOf([said.name, ...(said.is || [])]), said.kind, 1)[0]
    : null;
/* The offer comes first, so what the button shows is what the picker starts with. */
function suggestions(said, limit) {
  if (!said) return [];
  const offer = offerFor(said);
  const others = suggested(wordsOf(said.text), said.kind, limit);
  return [...(offer ? [offer] : []), ...others.filter((one) => one.e !== offer?.e)].slice(0, limit);
}

/* ---------- The icon beside a name ---------- */
/* Two buttons in one box: the icon, and all the others. Without an icon, the first shows the one that fits
   and takes it. It is an offer, and nothing is written until someone presses it. */
export function face(emoji, said) {
  const now = symbol(emoji);
  if (!now && !asked) {
    asked = true;
    load().then(render, () => {});
  }
  const offer = now ? null : offerFor(said);
  const key = keyText('mod+.');
  const words = now
    ? `Change the icon${nameOf(now) ? `, now ${nameOf(now)}` : ''}`
    : offer
      ? `Use ${offer.name} as the icon`
      : 'Choose an icon';
  return html`<span class="face ${now ? '' : offer ? 'offer' : 'none'}" role="group" aria-label="Icon"
    ><button
      type="button"
      data-act="icon-take"
      data-offer="${offer?.e ?? ''}"
      aria-label="${words}"
      title="${offer ? words : `${words} (${key})`}"
    >
      ${now || offer?.e || icon('face')}</button
    ><button
      type="button"
      data-act="icon-open"
      aria-label="All icons"
      title="All icons (${key})"
      aria-haspopup="dialog"
    >
      ${icon('down')}
    </button></span
  >`;
}
/* In a dialog that makes something new. The choice is kept in the form as "emoji". */
export const faceField = (name) =>
  html`<div class="with-start"><span data-face>${face('', { name: '' })}</span>${name}</div>
    <input type="hidden" name="emoji" />`;
/* says: reads the form and tells what it describes. */
export function faceIn(layer, says) {
  const box = $('[name=emoji]', layer.form);
  const draw = () => {
    if (layer.form.isConnected) patch($('[data-face]', layer.form), face(box.value, says(layer.form)));
  };
  const take = (emoji) => {
    box.value = emoji;
    draw();
  };
  layer.choose = (from) =>
    open({
      anchor: $('.face', layer.form),
      from,
      title: 'Icon',
      said: says(layer.form),
      now: box.value,
      run: take,
      clear: () => take('')
    });
  layer.on['icon-open'] = (_, el) => layer.choose(el);
  layer.on['icon-take'] = (_, el) => {
    if (!el.dataset.offer) return layer.choose(el);
    remember(el.dataset.offer);
    return take(el.dataset.offer);
  };
  for (const name of ['input', 'change']) layer.form.addEventListener(name, draw);
  load().then(draw, () => {});
}

/* ---------- The picker ---------- */
const COLUMNS = 11;
/* anchor: what it opens beside. from: what gets the focus back. said: what the icon is for, or nothing.
   now: the icon there already. run gets the emoji and the mode. clear: takes the icon away.
   modes: [[id, words]], the ways an emoji can be used here. The first one is on. */
function open({ anchor, from, title, said, now, run, clear, modes = [] }) {
  let query = '';
  let rows = [];
  let row = 0;
  let column = 0;
  /* The column to come back to after a short row. */
  let goal = 0;
  let mode = modes[0]?.[0];
  /* True once the arrows are in use. Left and right then move over the icons, not over the words typed. */
  let moving = false;
  let held = null;
  let failed = false;
  hush();
  const layer = popover(
    anchor,
    html`<div class="menu emojis" role="dialog" aria-label="${title}">
      <label class="search"
        >${icon('search')}<input
          class="input"
          type="search"
          role="combobox"
          aria-expanded="true"
          aria-controls="emojis"
          aria-autocomplete="list"
          aria-label="Find an icon"
          placeholder="Find an icon, or paste an emoji"
          autocomplete="off"
          spellcheck="false"
      /></label>
      <div class="modes" hidden></div>
      <div class="jumps" role="toolbar" aria-label="Groups of icons"></div>
      <div class="icons" id="emojis" role="listbox" aria-label="Icons" tabindex="0"></div>
      <footer><span class="told" aria-hidden="true"></span></footer>
    </div>`,
    {},
    { from }
  );
  const { node } = layer;
  const box = $('input', node);
  const list = $('.icons', node);
  const jumps = $('.jumps', node);

  const cell = ({ e, name }) =>
    html`<div
      role="option"
      data-emoji="${e}"
      aria-label="${name}"
      title="${sentence(name)}"
      aria-selected="false"
      ${now && bare(e) === bare(now) ? html`aria-current="true"` : ''}
    >
      ${e}
    </div>`;
  const section = (id, name, items) =>
    items.length
      ? html`<section role="group" data-group="${id}" aria-label="${name}">
          <h3 aria-hidden="true">${name}</h3>
          <div class="cells">${items.map(cell)}</div>
        </section>`
      : '';
  const known = (emoji) => ({ e: emoji, name: nameOf(emoji) || 'the one you typed' });
  function found() {
    if (isEmoji(query)) return section('own', 'What you typed', [known(query)]);
    const hits = set.search(set.data, query);
    if (hits.length) return section('found', plural(hits.length, 'icon'), hits);
    return html`<div class="nothing">
      <p>No icon matches “${query}”.</p>
      <p>You can also paste any emoji here.</p>
      ${btn(null, 'Clear the search', { cls: 'line', arg: 'clear-search' })}
    </div>`;
  }
  function all() {
    const first = mode === 'text' ? [] : suggestions(said, COLUMNS);
    /* An icon that is not in the set is shown all the same, so what is there now can be seen and kept. */
    const own = now && mode !== 'text' && !nameOf(now) ? [{ e: now, name: 'the icon it has now' }] : [];
    const seen = new Set([...first, ...own].map((one) => bare(one.e)));
    const last = recents()
      .filter((one) => !seen.has(bare(one)))
      .slice(0, COLUMNS)
      .map((one) => ({ e: one, name: nameOf(one) || 'pasted emoji' }));
    return html`${section('suggested', 'Suggested', first)}${section('now', 'Now', own)}${section('recent', 'Recent', last)}${set.data.groups.map(
      ({ id, name }) =>
        section(
          id,
          name,
          set.data.emoji.filter((one) => one.g === id)
        )
    )}`;
  }
  function draw() {
    const body =
      set || isEmoji(query)
        ? query
          ? found()
          : all()
        : failed
          ? html`<div class="nothing">
              <p>The icons could not be loaded.</p>
              <p>You can still paste an emoji above.</p>
              ${btn(null, 'Try again', { cls: 'line', arg: 'again' })}
            </div>`
          : html`<div class="nothing" role="status"><p>Loading the icons…</p></div>`;
    list.innerHTML = body;
    list.scrollTop = 0;
    rows = $$('.cells', list).flatMap((cells) => {
      const items = [...cells.children];
      return Array.from({ length: Math.ceil(items.length / COLUMNS) }, (_, index) =>
        items.slice(index * COLUMNS, (index + 1) * COLUMNS)
      );
    });
    $$('[role=option]', list).forEach((option, index) => (option.id = `emoji-${index}`));
    held = null;
    row = column = goal = 0;
    moving = false;
    point();
    mark();
  }
  function drawGroups() {
    if (!set) return;
    jumps.innerHTML = html`${set.data.groups.map(
      ({ id, name }, index) =>
        html`<button
          type="button"
          data-jump="${id}"
          aria-label="${name}"
          title="${name}"
          tabindex="${index ? -1 : 0}"
        >
          ${set.data.emoji.find((one) => one.g === id)?.e}
        </button>`
    )}`;
  }
  function drawModes() {
    const line = $('.modes', node);
    line.hidden = !modes.length;
    line.innerHTML =
      modes.length > 1
        ? pick('What to do with it', modes, mode, null, 'wide')
        : html`<p>${modes[0]?.[1]}</p>`;
    $$('button', line).forEach((button, index) => (button.dataset.mode = modes[index][0]));
    $('.clear', node)?.remove();
    if (clear && now && mode !== 'text') {
      const made = document.createElement('template');
      made.innerHTML = btn(null, 'Remove the icon', { icon: 'trash', cls: 'quiet clear' });
      $('footer', node).append(made.content);
    }
  }
  /* The icon that Enter takes, and its name below. */
  function point(scroll) {
    const old = $('[aria-selected=true]', list);
    const next = rows[row]?.[column];
    if (old !== next) old?.setAttribute('aria-selected', 'false');
    next?.setAttribute('aria-selected', 'true');
    for (const el of [box, list])
      if (next) el.setAttribute('aria-activedescendant', next.id);
      else el.removeAttribute('aria-activedescendant');
    $('.told', node).innerHTML = next
      ? html`<b>${next.dataset.emoji}</b><span class="cut">${next.title}</span>`
      : '';
    if (scroll) next?.scrollIntoView({ block: 'nearest' });
  }
  /* Which group is in sight. A short last group cannot reach the top, so a jump says where it went. */
  function mark() {
    const groups = $$('section', list);
    const at = held || groups.findLast((one) => one.offsetTop <= list.scrollTop + 1)?.dataset.group;
    for (const button of $$('button', jumps))
      if (button.dataset.jump === at) button.setAttribute('aria-current', 'true');
      else button.removeAttribute('aria-current');
  }
  function jump(id) {
    if (query) {
      box.value = query = '';
      draw();
    }
    const to = $(`[data-group="${id}"]`, list);
    list.scrollTop = to.offsetTop;
    const first = $('[role=option]', to);
    row = rows.findIndex((cells) => cells[0] === first);
    column = goal = 0;
    moving = true;
    held = id;
    point();
    mark();
  }
  function go(key) {
    if (!rows.length) return;
    held = null;
    if (key === 'ArrowDown' || key === 'ArrowUp') {
      row = Math.min(rows.length - 1, Math.max(0, row + (key === 'ArrowDown' ? 1 : -1)));
      column = Math.min(goal, rows[row].length - 1);
    } else if (key === 'Home' || key === 'End') {
      row = key === 'Home' ? 0 : rows.length - 1;
      column = goal = key === 'Home' ? 0 : rows[row].length - 1;
    } else {
      column += key === 'ArrowRight' ? 1 : -1;
      if (column < 0 && row > 0) column = rows[--row].length - 1;
      else if (column >= rows[row].length && row < rows.length - 1) {
        row++;
        column = 0;
      }
      column = goal = Math.min(rows[row].length - 1, Math.max(0, column));
    }
    moving = true;
    point(true);
    /* The name of the first group stays in sight with its first row. */
    if (!row) list.scrollTop = 0;
  }
  function take(emoji) {
    if (!emoji) return;
    remember(emoji);
    layer.close();
    run(emoji, mode);
  }
  const again = () => {
    failed = false;
    draw();
    load().then(ready, () => {
      failed = true;
      if (node.isConnected) draw();
    });
  };
  function ready() {
    if (!node.isConnected) return;
    drawGroups();
    draw();
  }

  /* Its own listeners, because a press on most of it does not close it, as a press in a menu would. */
  node.addEventListener('click', (event) => {
    event.stopPropagation();
    const option = event.target.closest('[role=option]');
    const button = event.target.closest('button');
    if (option) return take(option.dataset.emoji);
    if (!button) return undefined;
    if (button.dataset.jump) {
      jump(button.dataset.jump);
      return (event.detail ? box : list).focus({ preventScroll: true });
    }
    if (button.dataset.mode) {
      mode = button.dataset.mode;
      drawModes();
      draw();
    } else if (button.dataset.arg === 'clear-search') {
      box.value = query = '';
      draw();
    } else if (button.dataset.arg === 'again') again();
    else if (button.matches('.clear')) {
      layer.close();
      return clear();
    }
    return box.focus();
  });
  node.addEventListener('pointermove', (event) => {
    const option = event.target.closest('[role=option]');
    if (!option || option.getAttribute('aria-selected') === 'true') return;
    row = rows.findIndex((cells) => cells.includes(option));
    column = goal = rows[row].indexOf(option);
    point();
  });
  list.addEventListener('scroll', mark);
  list.addEventListener('wheel', () => (held = null), { passive: true });
  box.addEventListener('input', () => {
    query = box.value.trim();
    draw();
  });
  node.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') return;
    event.stopPropagation();
    if (event.isComposing) return;
    const { key, target } = event;
    const command = event.metaKey || event.ctrlKey;
    if (command && key === '.') {
      event.preventDefault();
      return layer.close();
    }
    if (key === 'Tab') {
      event.preventDefault();
      const stops = [
        box,
        ...$$('.modes button', node),
        $('[tabindex="0"]', jumps),
        ...$$('.nothing button', node),
        rows.length ? list : null,
        $('.clear', node)
      ].filter(Boolean);
      const at = stops.indexOf(target);
      return stops[(at + (event.shiftKey ? -1 : 1) + stops.length) % stops.length].focus();
    }
    if (target.closest('.jumps') && /^(Arrow(Left|Right)|Home|End)$/.test(key)) {
      event.preventDefault();
      const all = $$('button', jumps);
      const at = all.indexOf(target);
      const to =
        key === 'Home'
          ? 0
          : key === 'End'
            ? all.length - 1
            : (at + (key === 'ArrowRight' ? 1 : -1) + all.length) % all.length;
      all.forEach((button, index) => (button.tabIndex = index === to ? 0 : -1));
      all[to].focus();
      return jump(all[to].dataset.jump);
    }
    if (target.matches('button')) {
      if (key === 'Enter' || key === ' ') return undefined;
      if (key === 'ArrowDown') {
        event.preventDefault();
        return list.focus();
      }
    } else if (key === 'Enter' || (key === ' ' && target === list)) {
      event.preventDefault();
      return take(rows[row]?.[column]?.dataset.emoji);
    } else if (/^Arrow(Up|Down)$/.test(key)) {
      event.preventDefault();
      return go(key);
    } else if (/^(Arrow(Left|Right)|Home|End)$/.test(key) && !command && !event.shiftKey && !event.altKey) {
      /* In the words typed, these keys move the cursor until the arrows have gone to the icons. */
      const past = key === 'ArrowRight' && box.selectionStart === box.value.length;
      if (target === box && box.value && !moving && !past) return undefined;
      if (target === box && /^(Home|End)$/.test(key) && box.value) return undefined;
      event.preventDefault();
      return go(key);
    }
    /* Whatever is typed goes to the search. The key arrives there because the focus moves first. */
    if (target !== box && (key.length === 1 || key === 'Backspace')) box.focus();
    return undefined;
  });

  drawModes();
  box.focus();
  if (set) ready();
  else again();
  return layer;
}

/* ---------- Where it opens ---------- */
const SELECT = 'Select a task or an object first, or put the cursor in some text.';
/* The selected task, object or location. Several of a kind get the same icon. */
function forSelection(from) {
  const { selection, model } = studio;
  if (!selection || !model) return toast(SELECT);
  const { kind, id } = selection;
  if (!ICONED.includes(kind)) return toast(`${sentence(edits.NOUN[kind])}s have no icon.`);
  const ids = (selection.ids ? chosen() : [id]).filter((one) => edits.item(model.sim, kind, one));
  if (!ids.length) return toast('This was created during the run, so its icon is in the source files.');
  const said = describe(kind, ids[0]);
  const write = (emoji) => setIcon(kind, ids, emoji);
  const seen = (el) => el?.getClientRects().length > 0;
  const button = $('#side .face');
  const anchor = [button, shownAs(kind, id)].find(seen);
  return open({
    anchor: anchor || { x: innerWidth / 2 - 170, y: innerHeight / 4 },
    from,
    title: ids.length > 1 ? `Icon for ${plural(ids.length, edits.NOUN[kind])}` : `Icon for ${said.name}`,
    said,
    now: ids.map((one) => symbol(edits.item(model.sim, kind, one).emoji)).find(Boolean),
    run: write,
    clear: () => write('')
  });
}
const setIcon = (kind, ids, emoji) =>
  edit(
    (sim) => {
      for (const id of ids) {
        const item = edits.item(sim, kind, id);
        if (item) edits.setAt(item, 'emoji', emoji);
      }
    },
    { flash: true }
  );

/* Fields whose text is a name for something else, a time or a choice. An emoji there would break it. */
const CODED =
  /(?:^|_)(?:ids?|type|start|end|duration|location|library|version|dates?|time|timezone|currency|from|to|color)$|Id$|^(?:all|any|depends_on|resource|actors?)$/;
/* What an emoji can do where the cursor is: an icon for what the cursor is in, a word in the text, or both. */
function forEditor(caret) {
  const { file, text, at, box: anchor } = caret;
  const from = document.activeElement;
  const json = file === 'start' || file === 'library';
  let tree = null;
  let prose = proseAt(text, at) !== '';
  if (json)
    try {
      tree = parseTree(text);
      const field = fieldAt(tree, at);
      prose = field === null ? proseAt(text, at) === 'comment' : !CODED.test(field);
    } catch {
      /* Half typed. What the text is for cannot be told, so inside quotes is enough. */
    }
  const place = tree && file === 'start' ? placeAt(tree, at) : null;
  const thing = place && ICONED.includes(place.kind) ? place : null;
  const value = thing?.node.props.find((member) => member.key === 'emoji')?.node;
  const inValue = value && at >= value.start && at <= value.end;
  if (inValue) prose = false;
  if (!thing && !prose)
    return toast(
      json
        ? 'Put the cursor in a task, an object or some text first. An emoji here would break the file.'
        : 'Put the cursor inside quotes or a comment first. An emoji here would break the code.'
    );
  const said = thing
    ? describe(thing.kind, thing.id)
    : file === 'changes'
      ? describe(
          'task',
          studio.model?.tasks.find(({ source }) => source && at >= source.at && at <= source.end)?.id
        )
      : null;
  const now = symbol(value?.value);
  const name = said?.name || (thing && humanise(thing.id));
  const icons = thing && [
    'icon',
    `${now ? 'Icon' : 'Add an icon'}${prose ? '' : ` ${now ? 'of' : 'to'} ${name}`}`
  ];
  const words = prose && ['text', 'Insert at the cursor'];
  const write = (emoji) =>
    edit(
      (_, doc) => {
        const item = thing.path.reduce((inside, key) => inside[key], doc);
        edits.setAt(item, 'emoji', emoji);
      },
      { flash: true }
    );
  const layer = open({
    anchor,
    from,
    title: thing ? `Icon for ${name}` : 'Insert an emoji',
    said,
    now,
    modes: thing ? (now ? [words, icons] : [icons, words]).filter(Boolean) : [],
    run: (emoji, mode) => {
      if (thing && mode === 'icon') return write(emoji);
      /* A selection inside one piece of text is replaced. Any wider one would take the quotes with it. */
      const whole = !/["'`\n]/.test(text.slice(caret.from, caret.to));
      return caret.put(whole ? caret.from : at, whole ? caret.to : at, emoji);
    },
    clear: () => write('')
  });
  /* The full editor may have taken the place of the plain one meanwhile. */
  layer.done.then(() => from.isConnected || caret.focus());
  return undefined;
}

const TEXT = 'input:is([type=text], [type=search], :not([type])), textarea';
function forField(el) {
  if (el.matches('[data-set=id], [name=id]')) return toast('An ID cannot hold an emoji.');
  if (el.matches('[inputmode=decimal]'))
    return toast('This field takes a number, so it cannot hold an emoji.');
  const { selectionStart: from, selectionEnd: to } = el;
  return open({
    anchor: el,
    from: el,
    title: 'Insert an emoji',
    run: (emoji) => {
      if (el.maxLength > 0 && el.value.length - (to - from) + emoji.length > el.maxLength)
        return toast('There is no room for an emoji in this field.');
      el.focus({ preventScroll: true });
      el.setSelectionRange(from, to);
      /* As typing does, so the browser's own undo and the field's own events follow. */
      return document.execCommand('insertText', false, emoji);
    }
  });
}

export const acts = {
  /* The command and its shortcut. */
  icon: () => {
    const el = document.activeElement;
    const layer = stack.at(-1);
    if (layer?.choose) return layer.choose(el);
    const caret = caretIn(el);
    if (caret) return forEditor(caret);
    /* In the panel of something with an icon, the icon is what is meant, whatever field has the focus. */
    const panel =
      studio.sidePanel === 'inspector' && el?.closest('#side') && ICONED.includes(studio.selection?.kind);
    if (el?.matches(TEXT) && !el.readOnly && !panel) return forField(el);
    if (layer) return toast('Put the cursor in some text first.');
    return forSelection(el);
  },
  'icon-open': (_, el) => forSelection(el),
  'icon-take': (_, el) => {
    const { offer } = el.dataset;
    if (!offer) return forSelection(el);
    remember(offer);
    return setIcon(studio.selection.kind, [studio.selection.id], offer);
  }
};
