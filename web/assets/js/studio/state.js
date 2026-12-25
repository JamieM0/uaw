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

export const studio = {
  /* The open project and what running it gave. */
  project: null,
  model: null,
  /* Why the Starting State cannot be read. The last model that could be read stays on show, marked stale. */
  fault: null,
  stale: false,
  /* True when checking is manual and the text has changed since the last check. */
  needsCheck: false,
  /* Problems found by the project's own rules. The package's problems are in the model. */
  ownRules: { problems: [], passed: [] },
  assets: [],

  /* Where the person is. */
  screen: 'projects',
  view: { model: 'process', simulate: 'timeline' },
  /* { kind, id } or null. ids is there too when several screen elements are selected. */
  selection: null,
  lesson: null,

  /* The clock, in minutes from the first midnight. */
  time: 0,
  /* The project's time, put aside while Projects plays its sample. */
  keptTime: null,
  playing: false,
  speed: 1,

  /* The timeline. A null range shows the whole run. Null tracks are chosen by Studio, to fill the room. */
  period: 'day',
  timeRange: null,
  tracks: null,

  /* The panel at the side. */
  sidePanel: 'inspector',
  inspect: 'now',
  sideWidth: { source: 544, agent: 400 },
  /* Whether the moment is open beside the timeline. Until someone chooses, the window decides. */
  moment: null,
  /* The sections of the panel that are folded away, by name. */
  folded: [],
  dock: 'right',

  /* The editor. */
  file: 'start',
  panes: ['start', 'changes'],
  paneRatio: 50,
  editorScope: 'whole',
  autoCheck: true,

  /* Problems: the one that is open, and the filters. */
  problemKey: null,
  problemKind: 'all',
  problemSource: 'all',

  search: { process: '', objects: '', assets: '' },
  typeFilter: { process: '', objects: '' },

  /* The canvases. */
  tool: 'select',
  snapping: true,
  layer: '',
  displayId: null,
  displayScreen: '',

  /* Assets: images or libraries. */
  assetsTab: 'images',

  /* The Projects screen. */
  projectRows: [],
  oldProjects: [],
  samples: [],
  demo: null,
  /* True once the page has started and may be drawn. */
  ready: false
};
export const history = { past: [], next: [] };

const LAYOUT = 'uaw:studio-layout';
const PREFS = 'uaw:studio-prefs';
const load = (key) => {
  try {
    return JSON.parse(localStorage.getItem(key)) || {};
  } catch {
    return {};
  }
};
const store = (key, value) => {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* Not remembered. */
  }
};
export function restorePrefs() {
  const p = load(PREFS);
  for (const key of ['speed', 'sideWidth', 'moment', 'folded', 'paneRatio', 'dock', 'snapping', 'autoCheck'])
    if (p[key] !== undefined) studio[key] = key === 'sideWidth' ? { ...studio.sideWidth, ...p[key] } : p[key];
  /* An older Studio kept the default as if it had been chosen. */
  if (studio.sideWidth.inspector === 320) delete studio.sideWidth.inspector;
}
export const savePrefs = () =>
  store(PREFS, {
    speed: studio.speed,
    sideWidth: studio.sideWidth,
    moment: studio.moment,
    folded: studio.folded,
    paneRatio: studio.paneRatio,
    dock: studio.dock,
    snapping: studio.snapping,
    autoCheck: studio.autoCheck
  });
/* From this width the moment stays in sight on every view, beside the inspector. */
export const roomy = () => innerWidth >= 1800;
/* A narrower window keeps its width for the timeline, and the moment is one click away. */
export const momentOpen = () => studio.moment ?? innerWidth >= 1360;
/* Where the person was in each project, so opening it again puts them back. */
export const layoutOf = (id) => load(LAYOUT)[id];
export function saveLayout() {
  if (!studio.project || studio.lesson) return;
  const all = load(LAYOUT);
  const { [studio.project.id]: _, ...rest } = all;
  const ids = Object.keys(rest).slice(-29);
  store(LAYOUT, {
    ...Object.fromEntries(ids.map((key) => [key, rest[key]])),
    [studio.project.id]: {
      screen: studio.screen,
      view: studio.view,
      time: studio.keptTime ?? studio.time,
      panes: studio.panes,
      file: studio.file,
      tracks: studio.tracks,
      period: studio.period
    }
  });
}
