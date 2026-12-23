/* The code editor itself, fetched from the network the first time it is needed, and its colours. */
import { FILE } from './project-files.js';
import { render } from './session.js';

const MONACO_URL = 'https://unpkg.com/monaco-editor@0.44.0/min/vs';
const SCHEMA = '/packages/workspec/v2.2.schema.json';
const TYPES = ['workspec-changes.d.ts', 'workspec-constraints.d.ts', 'workspec-generator.d.ts'];

/* ---------- Loading Monaco ---------- */
export let monaco = null;
let loading = null;
/* What the plain editor says meanwhile: nothing at first, then 'slow', or 'failed' for good. */
export let stage = '';
const PATIENCE = 4000;
/* source.js adds its commands and corrections here, so this module needs none of the editing code. */
let onLoad = () => {};
export const whenLoaded = (f) => {
  onLoad = f;
};
/* Settles when the editor is ready or cannot come. A network that says nothing leaves it waiting, so
   nobody may keep the page empty until then. */
export function load() {
  return (loading ||= new Promise((resolve, reject) => {
    const script = document.createElement('script');
    const late = setTimeout(() => {
      stage = 'slow';
      render();
    }, PATIENCE);
    script.src = `${MONACO_URL}/loader.js`;
    const failed = (error) => {
      clearTimeout(late);
      reject(error);
    };
    script.onerror = failed;
    script.onload = () => {
      window.require.config({ paths: { vs: MONACO_URL } });
      window.require(
        ['vs/editor/editor.main'],
        () => {
          clearTimeout(late);
          stage = '';
          resolve(window.monaco);
        },
        failed
      );
    };
    document.head.append(script);
  })
    .then((loaded) => {
      monaco = loaded;
      onLoad();
      Promise.all([schema(), declarations()]).catch(() => {});
    })
    .catch(() => {
      stage = 'failed';
    }));
}
async function schema() {
  const { $schema: _, ...schema } = await (await fetch(SCHEMA)).json();
  /* The schema gives completion and descriptions. The package's own checks decide what is wrong. */
  monaco.languages.json.jsonDefaults.setDiagnosticsOptions({
    validate: true,
    allowComments: true,
    comments: 'ignore',
    schemaValidation: 'ignore',
    schemaRequest: 'ignore',
    schemas: [
      {
        uri: 'https://universalautomation.wiki/workspec/v2.2.schema.json',
        fileMatch: [`*/${FILE.start}`],
        schema
      }
    ]
  });
}
const declarations = () =>
  Promise.all(
    TYPES.map(async (name) =>
      monaco.languages.typescript.javascriptDefaults.addExtraLib(
        await (await fetch(`/packages/workspec/${name}`)).text(),
        name
      )
    )
  );

/* Monaco draws its own colours, so the tokens are handed to it as hex. */
function colour(name) {
  const probe = document.createElement('i');
  probe.style.color = `var(--${name})`;
  document.body.append(probe);
  const c = getComputedStyle(probe).color;
  probe.remove();
  const [r, g, b] = c.match(/[\d.]+/g).map(Number);
  return [r, g, b].map((value) => Math.round(value).toString(16).padStart(2, '0')).join('');
}
export function theme() {
  if (!monaco) return;
  const hexOf = colour;
  const dark = matchMedia('(prefers-color-scheme: dark)');
  const isDark = document.documentElement.dataset.theme
    ? document.documentElement.dataset.theme === 'dark'
    : dark.matches;
  const hex = (n, a = '') => `#${hexOf(n)}${a}`;
  monaco.editor.defineTheme('studio', {
    base: isDark ? 'vs-dark' : 'vs',
    inherit: true,
    rules: [
      { token: '', foreground: hexOf('ink') },
      { token: 'string.key.json', foreground: hexOf('code-key') },
      { token: 'string', foreground: hexOf('code-string') },
      { token: 'string.value.json', foreground: hexOf('code-string') },
      { token: 'number', foreground: hexOf('code-number') },
      { token: 'keyword', foreground: hexOf('code-word') },
      { token: 'keyword.json', foreground: hexOf('code-number') },
      { token: 'comment', foreground: hexOf('code-comment') },
      { token: 'delimiter', foreground: hexOf('soft') }
    ],
    colors: {
      'editor.background': hex('surface'),
      'editor.foreground': hex('ink'),
      'editorLineNumber.foreground': hex('faint'),
      'editorLineNumber.activeForeground': hex('ink'),
      'editor.lineHighlightBackground': hex('hover'),
      'editor.lineHighlightBorder': hex('surface', '00'),
      'editor.selectionBackground': hex('segment-on'),
      'editor.inactiveSelectionBackground': hex('press'),
      'editorCursor.foreground': hex('ink'),
      'editorIndentGuide.background1': hex('fine'),
      'editorIndentGuide.activeBackground1': hex('line'),
      'editorIndentGuide.background': hex('fine'),
      'editorIndentGuide.activeBackground': hex('line'),
      'editorGutter.background': hex('surface'),
      'editorOverviewRuler.border': hex('surface', '00'),
      'scrollbarSlider.background': hex('line', '99'),
      'scrollbarSlider.hoverBackground': hex('control', '99'),
      'scrollbarSlider.activeBackground': hex('control'),
      'scrollbar.shadow': hex('surface', '00'),
      'editorError.foreground': hex('bad'),
      'editorWarning.foreground': hex('warn'),
      'editorWidget.background': hex('raised'),
      'editorWidget.border': hex('line'),
      'editorHoverWidget.background': hex('raised'),
      'editorHoverWidget.border': hex('line'),
      'editorSuggestWidget.background': hex('raised'),
      'editorSuggestWidget.border': hex('line'),
      'editorSuggestWidget.selectedBackground': hex('picked'),
      'editorSuggestWidget.selectedForeground': hex('ink'),
      'editorSuggestWidget.highlightForeground': hex('ink'),
      'editorSuggestWidget.focusHighlightForeground': hex('ink'),
      'list.hoverBackground': hex('hover'),
      focusBorder: hex('ink'),
      'input.background': hex('surface'),
      'input.border': hex('control'),
      'diffEditor.insertedLineBackground': hex('code-added', 'cc'),
      'diffEditor.removedLineBackground': hex('code-removed', 'cc'),
      'diffEditor.insertedTextBackground': hex('code-added'),
      'diffEditor.removedTextBackground': hex('code-removed'),
      'diffEditor.border': hex('line'),
      ...Object.fromEntries(
        [1, 2, 3, 4, 5, 6].map((n) => [`editorBracketHighlight.foreground${n}`, hex('soft')])
      )
    }
  });
  monaco.editor.setTheme('studio');
}
export const OPTIONS = {
  automaticLayout: true,
  minimap: { enabled: false },
  fontSize: 13,
  lineHeight: 21,
  fontFamily: 'ui-monospace, "SF Mono", Menlo, Consolas, monospace',
  scrollBeyondLastLine: false,
  padding: { top: 6, bottom: 24 },
  lineNumbersMinChars: 4,
  bracketPairColorization: { enabled: false },
  overviewRulerLanes: 0,
  stickyScroll: { enabled: false },
  scrollbar: { verticalScrollbarSize: 10, horizontalScrollbarSize: 10, alwaysConsumeMouseWheel: false },
  fixedOverflowWidgets: true,
  wordBasedSuggestions: false,
  tabSize: 2,
  renderLineHighlight: 'line'
};
