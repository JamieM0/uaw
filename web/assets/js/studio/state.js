/* What the person is looking at. The project itself is in project-store.js; what it does is in model.js. */
export const VIEWS = {
  model: [
    ['process', 'Process'],
    ['objects', 'Objects'],
    ['physical', 'Physical'],
    ['digital', 'Digital'],
    ['displays', 'Displays']
  ],
  simulate: [
    ['timeline', 'Timeline'],
    ['problems', 'Problems'],
    ['rules', 'Rules']
  ]
};
export const SCREENS = [
  ['model', 'Model'],
  ['editor', 'Editor'],
  ['simulate', 'Simulate'],
  ['assets', 'Assets']
];
export const SOURCES = [
  ['start', 'Starting State'],
  ['changes', 'Changes'],
  ['generator', 'Generator'],
  ['constraints', 'Constraints'],
  ['library', 'Constraint Library']
];
export const SPEEDS = [0.5, 1, 2, 5, 10];

export const S = {
  project: null,
  m: null,
  fault: null,
  stale: false,
  screen: 'projects',
  view: { model: 'process', simulate: 'timeline' },
  t: 0,
  playing: false,
  speed: 1,
  sel: null,
  inspect: 'now',
  side: 'inspector',
  sideWidth: { inspector: 320, source: 544, agent: 400 },
  file: 'start',
  panes: ['start', 'changes'],
  ratio: 50,
  scope: 'whole',
  dock: 'right',
  period: 'day',
  range: null,
  tracks: null,
  problem: null,
  show: 'open',
  kind: 'all',
  from: 'all',
  find: { process: '', objects: '', assets: '' },
  types: { process: '', objects: '' },
  tool: 'select',
  snap: true,
  layer: '',
  display: null,
  displayScreen: '',
  autoCheck: true,
  rows: [],
  old: [],
  samples: [],
  assets: [],
  lesson: null,
  custom: { problems: [], passed: [] },
  notice: null
};
export const history = { past: [], next: [] };

const LAYOUT = 'uaw:studio-layout';
const PREFS = 'uaw:studio-prefs';
const load = (k) => {
  try {
    return JSON.parse(localStorage.getItem(k)) || {};
  } catch {
    return {};
  }
};
const store = (k, v) => {
  try {
    localStorage.setItem(k, JSON.stringify(v));
  } catch {
    /* Not remembered. */
  }
};
export function restorePrefs() {
  const p = load(PREFS);
  for (const k of ['speed', 'sideWidth', 'ratio', 'dock', 'snap', 'autoCheck', 'noticed'])
    if (p[k] !== undefined) S[k] = k === 'sideWidth' ? { ...S.sideWidth, ...p[k] } : p[k];
}
export const savePrefs = () =>
  store(PREFS, {
    speed: S.speed,
    sideWidth: S.sideWidth,
    ratio: S.ratio,
    dock: S.dock,
    snap: S.snap,
    autoCheck: S.autoCheck,
    noticed: S.noticed
  });
/* Where the person was in each project, so opening it again puts them back. */
export const layoutOf = (id) => load(LAYOUT)[id];
export function saveLayout() {
  if (!S.project || S.lesson) return;
  const all = load(LAYOUT);
  const { [S.project.id]: _, ...rest } = all;
  const ids = Object.keys(rest).slice(-29);
  store(LAYOUT, {
    ...Object.fromEntries(ids.map((k) => [k, rest[k]])),
    [S.project.id]: {
      screen: S.screen,
      view: S.view,
      t: S.kept ?? S.t,
      panes: S.panes,
      file: S.file,
      tracks: S.tracks,
      period: S.period
    }
  });
}
