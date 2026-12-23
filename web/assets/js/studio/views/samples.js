/* The sample projects that come with Studio. */
import { studio, summaryOf, render } from '../session.js';
import { resolve } from '../run.js';
import { plural } from '../format.js';
import { label } from '../model.js';

export const DEMO = 'steam_sterilisation';
const ORDER = [
  'breadmaking',
  DEMO,
  'restaurant_kitchen',
  'coffee-shop-multiperiod',
  'ecommerce_order',
  'electronics_assembly',
  'pharmaceutical_production'
];
const LIBRARY = '/assets/static/simulation-library.json';

/* ---------- Samples ---------- */
export async function loadSamples() {
  const list = (await (await fetch(LIBRARY)).json()).simulations || [];
  studio.samples = [...list]
    .sort((a, b) => ((ORDER.indexOf(a.id) + 99) % 99) - ((ORDER.indexOf(b.id) + 99) % 99))
    .map((sample) => ({
      id: sample.id,
      name: sample.name,
      text: sample.description,
      domain: sample.domain,
      files: {
        start: JSON.stringify({ simulation: sample.simulation }, null, 2),
        ...(sample.changes ? { changes: sample.changes } : {}),
        ...(sample.generator ? { generator: sample.generator } : {}),
        ...(sample.constraints ? { constraints: sample.constraints } : {})
      }
    }));
}
export const sample = (id) => studio.samples.find((sample) => sample.id === id);
const runSample = (project) =>
  resolve({ changes: '', generator: '', constraints: '', ...project.files }).model;
export function readyDemo() {
  if (!studio.demo && sample(DEMO)) {
    studio.demo = runSample(sample(DEMO));
    studio.time = 516;
  }
}
/* Each sample's fingerprint comes from running it. One at a time, so the page stays responsive. */
export async function drawSamples() {
  for (const sample of studio.samples)
    if (!sample.summary) {
      await new Promise((ok) => setTimeout(ok));
      const model = sample.id === DEMO ? studio.demo : runSample(sample);
      sample.summary = model && {
        ...summaryOf(model),
        problems: 0,
        label: model.multi
          ? plural(Math.ceil(model.end / 1440), 'day')
          : `${label(model, model.start)} to ${label(model, model.end)}`
      };
      if (studio.screen === 'projects') render();
    }
}
