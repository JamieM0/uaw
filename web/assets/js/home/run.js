// Runs inside the sandboxed worker, after the WorkSpec package scripts.
// One project validation owns each run, including Changes, Generator and
// Constraints. Every figure on the page reads the snapshots returned here.
const START = 540;
const MINUTES = 24;

function parseStart(source) {
  try {
    return JSON.parse(source);
  } catch (error) {
    throw new Error(`Starting State is not valid JSON. ${error.message}`);
  }
}

function runOnce({ start, changes, generator, constraints, seed }) {
  const document = parseStart(start);
  const { run, problems, violations } = self.WorkSpecProjectValidator.validateProject(document, {
    seed,
    until: START + MINUTES,
    changesSource: changes,
    generatorSource: generator,
    constraintsSource: constraints
  });
  const error = problems.find(problem => !problem.violation && problem.severity === 'error');
  if (error) throw new Error(`${error.detail} (${error.metric_id}, ${error.provenance.source})`);

  const frames = Array.from({ length: MINUTES + 1 }, (_, minute) =>
    self.WorkSpecRuntime.snapshotRunAt(run, START + minute));
  // The drawing and the temperature scale are specific to these two objects.
  for (const { objects } of frames) {
    const unit = objects.unit?.properties;
    if (!objects.tray?.properties || !['temp', 'target', 'exposure', 'required'].every(key => Number.isFinite(unit?.[key]))) {
      throw new Error('The project ran, but this page can only draw a world with a "tray" with properties, and a "unit" that has numeric temp, target, exposure and required properties.');
    }
  }
  return {
    frames,
    problems,
    violations,
    seed: run.seed,
    entries: run.history.length,
    resolvedThrough: run.resolvedThrough,
    documentProblems: self.WorkSpecValidator.validate(document).problems.length,
    drawings: frames.map((frame, minute) => self.WorkSpecStateVisuals.renderSnapshotToSvg(document, frame, {
      timeLabel: '09:' + String(minute).padStart(2, '0')
    }))
  };
}

// Each cell of the sweep is a complete run. Rows are posted as they finish.
function sweep({ start, changes, constraints, generators, seeds }) {
  const document = parseStart(start);
  for (const { heat, generator } of generators) {
    const cells = seeds.map(seed => {
      const run = self.WorkSpecRuntime.runProject(document, changes, generator, { seed, until: START + MINUTES });
      const result = self.WorkSpecRuntime.runConstraintsOnResult(run, constraints);
      const end = self.WorkSpecRuntime.snapshotRunAt(run, START + MINUTES);
      return { held: end.objects.unit.properties.exposure, failed: result.violations.length > 0 };
    });
    postMessage({ row: { heat, cells } });
  }
  return { finished: true };
}

self.onmessage = ({ data }) => {
  try {
    postMessage(data.generators ? sweep(data) : runOnce(data));
  } catch (error) {
    postMessage({ error: error.message || String(error) });
  }
};
