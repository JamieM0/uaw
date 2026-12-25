/* Rules a project keeps in its settings, from the time before Constraints. They still run, each in
   its own worker with no network or storage, and still travel with the project. */
export const TEMPLATES = {
  basic: [
    'The project is not empty',
    `
    if (tasks.length === 0) issues.push('The project has no tasks.');
    if (objects.length === 0) issues.push('The project has no objects.');`
  ],
  resource: [
    'Resources start above a minimum',
    `
    const minimum = metric.params?.minimum ?? 0;
    objects.filter((object) => object.type === 'resource').forEach((object) => {
        const quantity = object.properties?.quantity;
        if (typeof quantity !== 'number') issues.push(\`Resource "\${object.id}" has no numeric quantity.\`);
        else if (quantity < minimum) issues.push(\`Resource "\${object.id}" starts at \${quantity}, below \${minimum}.\`);
    });`
  ],
  timing: [
    'Every task has a duration and a start',
    `
    // An empty dependency list or group schedules nothing.
    const hasDependency = (value) => typeof value === 'string' ? value.length > 0
        : value && typeof value === 'object' ? Object.values(value).some(hasDependency) : false;
    tasks.forEach((task) => {
        if (task.duration === undefined) issues.push(\`Task "\${task.id}" has no duration.\`);
        if (!task.start && !hasDependency(task.depends_on) && !task.timing && !task.continues) {
            issues.push(\`Task "\${task.id}" has no start, dependency or timing.\`);
        }
    });`
  ],
  dependency: [
    'Every dependency exists',
    `
    const taskIds = new Set(tasks.map((task) => task.id));
    const dependencyIds = (value) => typeof value === 'string' ? [value]
        : value && typeof value === 'object' ? Object.values(value).flatMap(dependencyIds) : [];
    tasks.forEach((task) => dependencyIds(task.depends_on).forEach((id) => {
        if (!taskIds.has(id)) issues.push(\`Task "\${task.id}" depends on unknown task "\${id}".\`);
    }));`
  ],
  custom: [
    'A check you write yourself',
    `
    // Replace this line with your own check.
    issues.push('This rule has no check yet. Write one under Rule logic.');`
  ]
};
export function fromTemplate(functionName, template, description) {
  /* A description must not be able to close the comment it is written into. */
  const comment = String(description).replace(/\*\//g, '* /').replace(/\r?\n/g, '\n * ');
  return `/**
 * ${comment}
 */
function ${functionName}(metric) {
    const tasks = this.simulation.process?.tasks || [];
    const objects = this.simulation.world?.objects || [];
    const issues = [];
${(TEMPLATES[template] || TEMPLATES.custom)[1]}

    const status = metric.severity === 'info' ? 'suggestion' : metric.severity;
    issues.forEach((message) => this.addResult({ metricId: metric.id, status, message }));
    if (issues.length === 0) {
        this.addResult({ metricId: metric.id, status: 'success', message: 'No problems found.' });
    }
}`;
}
const NAME = /^[A-Za-z_$][A-Za-z0-9_$]*$/;
export function readRules(settings) {
  const metrics = settings?.customMetrics || {};
  let list = [];
  let error = null;
  try {
    list = JSON.parse(metrics.catalog || '[]');
  } catch (fault) {
    error = `The custom rule list is not valid JSON: ${fault.message}`;
  }
  if (!Array.isArray(list)) {
    list = [];
    error = 'The custom rule list must be a list.';
  }
  const disabled = new Set(
    list.flatMap((x) => (Array.isArray(x?.disabled_metrics) ? x.disabled_metrics : []))
  );
  return {
    rules: list.filter((x) => x?.id && x.source === 'custom').map((x) => ({ ...x, off: disabled.has(x.id) })),
    list,
    code: metrics.validator || '',
    error
  };
}
/* Returns new settings, leaving every entry Studio does not know about alone. */
export function writeRules(settings, list, code) {
  return {
    ...settings,
    customMetrics: { ...settings.customMetrics, catalog: JSON.stringify(list, null, 2), validator: code }
  };
}
export function setOff(list, id, off) {
  const holder = list.find((x) => Array.isArray(x?.disabled_metrics));
  const ids = new Set(holder?.disabled_metrics || []);
  if (off) ids.add(id);
  else ids.delete(id);
  return holder
    ? list.map((x) => (x === holder ? { ...x, disabled_metrics: [...ids] } : x))
    : ids.size
      ? [...list, { disabled_metrics: [...ids] }]
      : list;
}
/* Text as a pattern that matches only itself. */
export const literal = (text) => text.replace(/[\\^$.*+?()[\]{}|]/g, '\\$&');
/* Where one rule's function starts and ends in the shared code, or null. */
export function findFunction(code, name) {
  const at = NAME.test(name || '')
    ? code.search(
        new RegExp(
          `(?:/\\*\\*(?:(?!\\*/)[\\s\\S])*\\*/\\s*)?(?:async\\s+)?function\\s+${literal(name)}\\s*\\(`
        )
      )
    : -1;
  if (at < 0) return null;
  let i = code.indexOf(
    '{',
    code.indexOf(
      '(',
      code.indexOf(
        'function',
        code.indexOf('*/', at) > at && code.startsWith('/**', at) ? code.indexOf('*/', at) : at
      )
    )
  );
  let depth = 0;
  let quote = '';
  for (; i < code.length; i++) {
    const char = code[i];
    if (quote) {
      if (char === '\\') i++;
      else if (char === quote) quote = '';
      continue;
    }
    if (char === '/' && code[i + 1] === '/') {
      i = code.indexOf('\n', i);
      if (i < 0) break;
      continue;
    }
    if (char === '/' && code[i + 1] === '*') {
      i = code.indexOf('*/', i) + 1;
      continue;
    }
    if (char === "'" || char === '"' || char === '`') quote = char;
    else if (char === '{') depth++;
    else if (char === '}' && !--depth) return { start: at, end: i + 1, text: code.slice(at, i + 1) };
  }
  return null;
}

const WORKER = `
  for (const name of ['fetch', 'XMLHttpRequest', 'WebSocket', 'EventSource', 'importScripts', 'indexedDB', 'caches', 'BroadcastChannel', 'Worker']) { try { Object.defineProperty(self, name, { value: undefined, writable: false, configurable: false }) } catch { self[name] = undefined } }
  self.onmessage = async ({ data: { simulation, metric, code, functionName } }) => {
    const results = [], quiet = () => {};
    const sandbox = { simulation, addResult: (r) => results.push(r), console: { log: quiet, warn: quiet, error: quiet }, _timeToMinutes: (s) => { const m = typeof s === 'string' && s.match(/^([01]\\d|2[0-3]):([0-5]\\d)$/); return m ? +m[1] * 60 + +m[2] : null } };
    try {
      const run = new Function('sandbox', 'metric', '"use strict";\\n' + code + '\\nif (typeof ' + functionName + ' !== "function") throw new Error("Its function was not found.");\\nreturn ' + functionName + '.call(sandbox, metric);');
      const returned = await run(sandbox, metric); if (returned) results.push(...[].concat(returned));
      self.postMessage({ results: JSON.parse(JSON.stringify(results)) });
    } catch (error) { self.postMessage({ error: String(error && error.message || error) }) }
  };`;
function runOne(simulation, metric, code, limit = 5000) {
  if (!NAME.test(metric.function || '')) return Promise.resolve({ error: 'Its function name is not valid.' });
  return new Promise((resolve) => {
    const url = URL.createObjectURL(new Blob([WORKER], { type: 'text/javascript' }));
    const worker = new Worker(url);
    const end = (outcome) => {
      clearTimeout(timer);
      worker.terminate();
      URL.revokeObjectURL(url);
      resolve(outcome);
    };
    const timer = setTimeout(
      () => end({ error: 'It took longer than 5 seconds, so Studio stopped it.' }),
      limit
    );
    worker.onmessage = (event) => end(event.data);
    worker.onerror = (event) => {
      event.preventDefault();
      end({ error: event.message || 'It could not start.' });
    };
    worker.postMessage({ simulation, metric, code, functionName: metric.function });
  });
}
const SEVERITY = { error: 'error', warning: 'warning', suggestion: 'info', info: 'info' };
/* Runs every custom rule that is on. Each result reads like any other problem. */
export async function runRules(settings, simulation) {
  const { rules, code, error } = readRules(settings);
  const problems = [];
  const passed = [];
  const add = (rule, severity, detail) =>
    problems.push({
      metric_id: rule.id,
      title: rule.name || rule.id,
      severity,
      detail,
      instance: `/custom/${rule.id}`,
      scope: 'custom',
      provenance: { layer: 'custom', source: 'settings' },
      context: {},
      suggestions: [],
      objects: [],
      times: [],
      time: null
    });
  if (error) add({ id: 'custom.catalog', name: 'Custom rules' }, 'error', error);
  await Promise.all(
    rules
      .filter((rule) => !rule.off)
      .map(async (rule) => {
        const outcome = await runOne(simulation, rule, code);
        if (outcome.error)
          return add(rule, 'error', `The rule “${rule.name || rule.id}” could not run. ${outcome.error}`);
        const bad = (outcome.results || []).filter((x) => x && x.status !== 'success');
        if (!bad.length) passed.push(rule.id);
        for (const error of bad)
          add(rule, SEVERITY[error.status] || 'warning', String(error.message || rule.name));
      })
  );
  return { problems, passed };
}
