/* What a project is made of: four files, and a .uaw folder for what Studio remembers about them. */

export const FILE = {
  start: 'start.workspec.json',
  changes: 'changes.workspec.js',
  generator: 'generator.workspec.js',
  constraints: 'constraints.workspec.js'
};
export const PARTS = Object.keys(FILE);
export const META_DIR = '.uaw';
export const CHECKPOINTS = 'checkpoints';

export const blank = {
  start: (title = 'Untitled process') =>
    JSON.stringify(
      {
        $schema: 'https://universalautomation.wiki/workspec/v2.2.schema.json',
        simulation: {
          schema_version: '2.2',
          meta: { title, description: 'Describe what this process should accomplish.', domain: 'General' },
          world: { objects: [], layout: { locations: [] } },
          process: { tasks: [] }
        }
      },
      null,
      2
    ),
  changes: () =>
    '// WorkSpec 2 Changes\n// Register task behaviour with WorkSpec.task(...).\n// set, change, move, create and remove are available inside handlers.\n',
  /* Empty on purpose: a Generator that holds only comments still runs for every minute of the project. */
  generator: () => '',
  constraints: () =>
    '// WorkSpec 2 Constraints\n// Rules inspect the resolved simulation with ctx.state(), ctx.stateAt(), ctx.get(), ctx.getAt(), and ctx.times().\n'
};
export const complete = (files = {}) =>
  Object.fromEntries(PARTS.map((key) => [key, files[key] ?? blank[key]()]));
