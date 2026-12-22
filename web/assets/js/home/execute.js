// Project source is JavaScript a visitor can edit, so it runs in a worker
// inside a sandboxed frame: an opaque origin with no network access. A worker
// can be terminated, which is what bounds an endless loop.
const host = document.createElement('iframe');
host.hidden = true;
host.title = 'WorkSpec runtime';
host.setAttribute('sandbox', 'allow-scripts');
host.srcdoc = `<!doctype html>
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline' 'unsafe-eval'; worker-src blob:">
<script>
  onmessage = ({ data, ports: [port], source }) => {
    if (source !== parent) return;
    const url = URL.createObjectURL(new Blob([data.script], { type: 'text/javascript' }));
    const worker = new Worker(url);
    URL.revokeObjectURL(url);
    worker.onmessage = event => port.postMessage(event.data);
    worker.onerror = event => {
      event.preventDefault();
      port.postMessage({ error: event.message || 'Could not load WorkSpec.' });
    };
    port.onmessage = () => { worker.terminate(); port.close(); };
    worker.postMessage(data.job);
  };
</script>`;
const ready = new Promise(resolve => host.addEventListener('load', resolve, { once: true }));
document.body.append(host);

// A dropped connection should not cost the visitor the live run.
async function source(url, attempts = 4) {
  for (let attempt = 1; ; attempt++) {
    try {
      const response = await fetch(url);
      if (response.ok) return await response.text();
      if (response.status < 500) attempts = 0;
      throw new Error(`Could not load ${url} (${response.status})`);
    } catch (error) {
      if (attempt >= attempts) throw error;
      await new Promise(resolve => setTimeout(resolve, 150 * attempt));
    }
  }
}

export const files = {
  start: 'start.workspec.json',
  changes: 'changes.workspec.js',
  generator: 'generator.workspec.js',
  constraints: 'constraints.workspec.js'
};

let script;
export async function loadProject() {
  const base = '/assets/js/home/';
  const pack = '/packages/workspec/';
  const [runner, ...sources] = await Promise.all(
    [base + 'run.js', ...Object.values(files).map(file => base + 'cycle/' + file)].map(url => source(url)));
  const packages = await Promise.all(
    ['workspec-runtime.js', 'workspec-validator.js', 'workspec-project-validator.js', 'state-visuals.js']
      .map(file => source(pack + file)));
  // The browser builds of the package publish to window.
  script = ['const window = self;', ...packages, runner].join('\n;\n');
  await ready;
  return Object.fromEntries(Object.keys(files).map((key, i) => [key, sources[i]]));
}

// Resolves with the worker's final message. `onRow` receives sweep progress.
// The timer restarts with each row, so it limits silence, not total work.
export function execute(job, { timeout = 3000, onRow, signal } = {}) {
  return new Promise((resolve, reject) => {
    const { port1, port2 } = new MessageChannel();
    let timer;
    const finish = (settle, value) => {
      clearTimeout(timer);
      port1.postMessage('stop');
      settle(value);
    };
    const watch = () => {
      clearTimeout(timer);
      timer = setTimeout(() => finish(reject, new Error(
        `Stopped after ${timeout / 1000} seconds. Check the source for an endless loop, or reset the project.`)), timeout);
    };
    port1.onmessage = ({ data }) => {
      if (signal?.aborted) return;
      if (data.row) { watch(); onRow?.(data.row); }
      else if (data.error) finish(reject, new Error(data.error));
      else finish(resolve, data);
    };
    signal?.addEventListener('abort', () => finish(reject, new DOMException('Superseded', 'AbortError')), { once: true });
    watch();
    host.contentWindow.postMessage({ script, job }, '*', [port2]);
  });
}
