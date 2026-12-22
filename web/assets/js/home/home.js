// One run and one playhead, shared by every figure on the page.
import { execute, loadProject } from './execute.js';
import { LAST, clock, element, minuteOf, rail, report, score, show, verdict, write } from './figures.js';
import { createEditor } from './editor.js';

const $ = selector => document.querySelector(selector);
const all = selector => document.querySelectorAll(selector);
const root = document.documentElement;
const reduced = matchMedia('(prefers-reduced-motion: reduce)');
const WEAK = 10;
const REST = 17;
const HEATS = Array.from({ length: 13 }, (_, i) => 20 - i);
const SEEDS = Array.from({ length: 24 }, (_, i) => i + 1);
const heatLine = /^const heat = (\d+);/m;

/* Theme works without the runtime. */

const theme = $('#theme');
theme.hidden = false;
theme.addEventListener('click', () => {
  const dark = root.dataset.theme ? root.dataset.theme === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches;
  root.dataset.theme = dark ? 'light' : 'dark';
  try { localStorage.setItem('workspec-docs-theme', root.dataset.theme); } catch {}
});

/* The playhead */

const state = { minute: REST };
const play = $('#play');
const scrub = $('#scrub');
let timer;

function seek(minute) {
  state.minute = minute;
  const summary = show(state.run, minute, state.startingState);
  scrub.value = minute;
  scrub.setAttribute('aria-valuetext', summary);
  return summary;
}

function stop() {
  clearInterval(timer);
  timer = null;
  root.classList.remove('playing');
  play.setAttribute('aria-label', 'Play the history');
  play.querySelector('use').setAttribute('href', '#i-play');
}

// Steps through real snapshots. The interval sets the pace, never the state.
function travel(target, pace, arrived) {
  stop();
  seek(state.minute);
  if (state.minute === target) return arrived?.();
  root.classList.add('playing');
  root.style.setProperty('--pace', pace + 'ms');
  timer = setInterval(() => {
    seek(state.minute + Math.sign(target - state.minute));
    if (state.minute === target) { stop(); arrived?.(); }
  }, pace);
}

function playThrough() {
  if (state.minute === LAST) seek(0);
  travel(LAST, 440, () => { if (!state.touched) $('#hint').hidden = false; });
  play.setAttribute('aria-label', 'Pause the history');
  play.querySelector('use').setAttribute('href', '#i-pause');
}

function touch() {
  stop();
  state.touched = true;
  $('#hint').hidden = true;
}

play.addEventListener('click', () => {
  const playing = timer;
  touch();
  if (!playing) playThrough();
});
scrub.addEventListener('input', () => { touch(); seek(scrub.valueAsNumber); });
document.addEventListener('visibilitychange', () => { if (document.hidden) stop(); });
new IntersectionObserver(([hero]) => root.classList.toggle('past-hero', hero.intersectionRatio < .4), { threshold: .4 }).observe($('#world'));
reduced.addEventListener('change', stop);

// Any time axis on the page can be dragged. Vertical swipes still scroll.
function dragTime(event) {
  const field = event.target.closest?.('[data-field]');
  if (!field || !state.run || event.button) return;
  const box = field.getBoundingClientRect();
  const move = ({ clientX }) => {
    const minute = Math.round(Math.max(0, Math.min(1, (clientX - box.left) / box.width)) * LAST);
    if (minute !== state.minute) seek(minute);
  };
  const end = () => {
    root.classList.remove('dragging');
    removeEventListener('pointermove', move);
    removeEventListener('pointerup', end);
    removeEventListener('pointercancel', end);
  };
  const start = point => {
    touch();
    root.classList.add('dragging');
    if (field.classList.contains('rail')) scrub.focus({ preventScroll: true });
    move(point);
    addEventListener('pointermove', move);
  };
  addEventListener('pointerup', end);
  addEventListener('pointercancel', end);
  if (event.pointerType !== 'touch' || field.classList.contains('rail')) {
    if (event.pointerType !== 'touch') event.preventDefault();
    return start(event);
  }
  // A finger on a track may be starting to scroll, so wait for a sideways move or a tap.
  const decide = point => {
    if (point.type === 'pointermove' && Math.abs(point.clientX - event.clientX) < 6) return;
    removeEventListener('pointermove', decide);
    removeEventListener('pointerup', decide);
    removeEventListener('pointercancel', decide);
    if (point.type !== 'pointercancel') start(point);
    if (point.type !== 'pointermove') end();
  };
  addEventListener('pointermove', decide);
  addEventListener('pointerup', decide);
  addEventListener('pointercancel', decide, { once: true });
}
document.addEventListener('pointerdown', dragTime);

/* Running the project */

const heatOf = source => Number(heatLine.exec(source)?.[1] ?? NaN);
const withHeat = (source, heat) => source.replace(heatLine, `const heat = ${heat};`);
let editor;
let pending;

function render(run, sources) {
  state.run = run;
  state.sources = sources;
  state.original ??= run;
  const { world } = JSON.parse(sources.start).simulation;
  state.startingState = { objects: Object.fromEntries(world.objects.map(object => [object.id, object])), task_statuses: {} };
  verdict(run);
  score(run, state.original);
  rail(run, state.original);
  write('#again-result', 'Run a seed again and the runtime returns the same history.');
  write('#cli', report(run));
  write('#problem-details', JSON.stringify(run.problems, null, 2));

  const heat = heatOf(sources.generator);
  const known = Number.isFinite(heat);
  $('#map-heat').disabled = !known;
  $('#map-heat').value = heat;
  $('#heater-setting').disabled = !known;
  if (known) $('#heater-setting').value = heat;
  write('#heat-value', known ? heat : 'edited');
  write('[data-heat]', known ? heat : 'edited');
  $('#seed').value = run.seed;
  const passing = !run.violations.length;
  all('.trial').forEach(button => { button.textContent = passing && known ? 'Weaken the heater' : 'Restore the project'; });
  markCell();
  if (state.sweepVisible) startSweep();
}

// Later requests replace earlier ones, so a dragged control never queues runs.
async function resolve(sources, seed, timeout) {
  pending?.abort();
  const request = pending = new AbortController();
  write('#problem', '');
  root.classList.add('running');
  try {
    const run = await execute({ ...sources, seed }, { signal: request.signal, timeout });
    // Leave any edits the visitor has not run yet in the editor.
    editor?.set(sources, state.sources);
    render(run, sources);
    return run;
  } finally {
    if (pending === request) root.classList.remove('running');
  }
}

function explain(error) {
  if (error.name === 'AbortError') return;
  write('#problem', `${error.message}\nThe page still shows the last run that finished.`);
  write('#run-result', '');
  $('#problem').scrollIntoView({ block: 'nearest', behavior: 'auto' });
}

const outcome = run => run.violations[0] ? `Constraint failed at ${clock(minuteOf(run.violations[0]))}. ${run.violations[0].message}` : 'Constraint passed. No violation.';

// The page takes the visitor to the instant that the violation names.
async function trial() {
  touch();
  const failing = state.run.violations.length || !Number.isFinite(heatOf(state.sources.generator));
  const sources = failing ? state.project : { ...state.project, generator: withHeat(state.project.generator, WEAK) };
  try {
    const run = await resolve(sources, 17);
    write('#run-result', '');
    write('#announcement', outcome(run));
    $('#verdict').scrollIntoView({ block: 'start', behavior: reduced.matches ? 'auto' : 'smooth' });
    const target = run.violations[0] ? minuteOf(run.violations[0]) : REST;
    if (reduced.matches) seek(target);
    else travel(target, 70, () => $('#verdict').scrollIntoView({ block: 'start', behavior: 'smooth' }));
  } catch (error) { explain(error); }
}

async function retune(sources, seed) {
  touch();
  try {
    const run = await resolve(sources, seed);
    write('#run-result', '');
    seek(state.minute);
    write('#announcement', outcome(run));
    return run;
  } catch (error) { explain(error); }
}

async function runEdits() {
  touch();
  const result = $('#run-result');
  result.textContent = 'Running';
  try {
    const run = await resolve(editor.get(), state.run.seed);
    seek(run.violations[0] ? minuteOf(run.violations[0]) : state.minute);
    result.replaceChildren(outcome(run));
    if (run.violations.length) {
      const link = element('a', '', 'See it in the world');
      link.href = '#verdict';
      result.append(' ', link);
    }
  } catch (error) {
    explain(error);
  }
}

/* The sweep: 13 heater settings by 24 seeds, each a complete run */

const matrix = $('#matrix');
let sweeping;

function paintRow({ heat, cells }) {
  const row = matrix.querySelector(`[data-row="${heat}"]`);
  cells.forEach(({ held, failed }, i) => {
    const cell = row.children[i + 1];
    cell.className = failed ? 'miss' : 'h' + Math.max(4, Math.min(7, held));
    cell.textContent = held;
  });
}

function buildMatrix() {
  matrix.replaceChildren(...HEATS.map(heat => {
    const row = element('div', '', element('b', '', String(heat)), ...SEEDS.map(() => element('i')));
    row.dataset.row = heat;
    return row;
  }));
}

function markCell() {
  matrix.querySelector('.chosen')?.classList.remove('chosen');
  const row = matrix.querySelector(`[data-row="${heatOf(state.sources.generator)}"]`);
  row?.children[SEEDS.indexOf(state.run.seed) + 1 || 99]?.classList.add('chosen');
}

function describeSweep(rows) {
  const mixed = rows.filter(({ cells }) => new Set(cells.map(cell => cell.failed)).size > 1).map(row => row.heat);
  if (!mixed.length) return '';
  const range = mixed.length > 1 ? `settings ${Math.min(...mixed)} to ${Math.max(...mixed)}` : `setting ${mixed[0]}`;
  return `At heater ${range} the outcome depends on the seed.`;
}

async function startSweep() {
  const { start, changes, generator, constraints } = state.sources;
  if (!Number.isFinite(heatOf(generator))) {
    sweeping?.abort();
    state.swept = null;
    matrix.classList.remove('busy');
    matrix.classList.add('stale');
    write('#sweep-finding', 'Your Generator no longer has a "const heat" line, so these cells still show the previous sources.');
    return;
  }
  const signature = JSON.stringify([start, changes, constraints, withHeat(generator, 0)]);
  if (signature === state.swept) return;
  state.swept = signature;
  sweeping?.abort();
  sweeping = new AbortController();
  matrix.classList.remove('stale');
  matrix.classList.add('busy');
  write('#sweep-finding', 'Updating the chart from the project files.');
  const rows = [];
  try {
    await execute({ start, changes, constraints, seeds: SEEDS, generators: HEATS.map(heat => ({ heat, generator: withHeat(generator, heat) })) }, {
      timeout: 6000, signal: sweeping.signal, onRow: row => { rows.push(row); paintRow(row); markCell(); }
    });
    write('#sweep-finding', describeSweep(rows));
    matrix.classList.remove('busy');
  } catch (error) {
    if (error.name === 'AbortError') return;
    state.swept = null;
    matrix.classList.remove('busy');
    matrix.classList.add('stale');
    write('#sweep-finding', 'The sweep stopped before all cells could be updated. ' + error.message);
  }
}

function cellAt({ clientX, clientY }) {
  const row = [...matrix.children].find(item => { const box = item.getBoundingClientRect(); return clientY >= box.top && clientY < box.bottom; });
  if (!row) return;
  const index = [...row.children].findIndex((cell, i) => { const box = cell.getBoundingClientRect(); return i && clientX >= box.left && clientX < box.right; });
  return index > 0 && { heat: Number(row.dataset.row), seed: index, cell: row.children[index] };
}

matrix.addEventListener('click', event => {
  const hit = cellAt(event);
  if (!hit || !state.run || matrix.classList.contains('stale') || !Number.isFinite(heatOf(state.sources.generator))) return;
  retune({ ...state.sources, generator: withHeat(state.sources.generator, hit.heat) }, hit.seed);
});

/* Controls */

function connect() {
  $('#heater-setting').addEventListener('input', () => {
    write('#heat-value', $('#heater-setting').value);
    retune({ ...state.sources, generator: withHeat(state.sources.generator, $('#heater-setting').value) }, state.run.seed);
  });
  $('#map-heat').addEventListener('change', event => {
    retune({ ...state.sources, generator: withHeat(state.sources.generator, event.target.value) }, state.run.seed);
  });
  const reseed = seed => Number.isSafeInteger(seed) && retune(state.sources, seed);
  $('#seed').addEventListener('change', () => { reseed($('#seed').valueAsNumber); });
  $('#seed-down').addEventListener('click', () => reseed(state.run.seed - 1));
  $('#seed-up').addEventListener('click', () => reseed(state.run.seed + 1));
  $('#again').addEventListener('click', async () => {
    const before = state.run.frames.map(frame => JSON.stringify(frame));
    const run = await retune(state.sources, state.run.seed);
    if (!run) return;
    const same = run.frames.filter((frame, i) => JSON.stringify(frame) === before[i]).length;
    write('#again-result', `Ran seed ${run.seed} again. ${same} of ${run.frames.length} snapshots are identical.`);
  });
  $('a[href="#file-constraints"]').addEventListener('click', event => {
    event.preventDefault();
    editor.open('constraints', true);
    $('.bench').scrollIntoView({ block: 'start' });
  });
  $('#run').addEventListener('click', runEdits);
  $('#reset').addEventListener('click', async () => {
    editor.set(state.project);
    const run = await retune(state.project, 17);
    if (run) write('#run-result', 'The original project is back.');
  });
  all('.trial').forEach(button => button.addEventListener('click', trial));
  document.addEventListener('click', event => {
    if (event.target.closest('a[href="#verdict"]') && state.run.violations[0]) { touch(); seek(minuteOf(state.run.violations[0])); }
  });
  new IntersectionObserver((entries, observer) => {
    if (!entries.some(entry => entry.isIntersecting)) return;
    observer.disconnect();
    state.sweepVisible = true;
    startSweep();
  }, { rootMargin: '900px' }).observe(matrix);
}

async function init() {
  state.project = await loadProject();
  for (const heat of HEATS) $('#map-heat').add(new Option(heat + ' °C/min', heat));
  await resolve(state.project, 17, 10000);
  editor = createEditor(state.project, { onRun: runEdits });
  if (location.hash === '#file-constraints') editor.open('constraints');
  const cells = matrix.childElementCount;
  if (!cells) buildMatrix();
  connect();
  for (const control of [play, $('#heater'), $('#controls'), $('#seed-controls'), ...all('.trial')]) control.hidden = false;
  scrub.disabled = false;
  root.classList.add('live');
  write('#live-note', 'This project runs locally in your browser.');
  if (reduced.matches || document.hidden || scrollY > innerHeight) {
    seek(REST);
    $('#hint').hidden = false;
  } else {
    seek(0);
    playThrough();
  }
}

init().catch(() => {
  root.classList.remove('live');
  write('#demo-error', `The live run could not start. This page is showing a saved snapshot at 09:17. Reload to try again.`);
});
