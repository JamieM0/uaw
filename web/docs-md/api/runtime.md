---
title: "Project execution"
description: "Create one authoritative WorkSpec run with the supported runtime API."
section: "api"
type: "reference"
level: "advanced"
workspec_version: "2.2"
status: "canonical"
order: 40
---

# Project execution

`runtime.runProject()` creates the authoritative run consumed by snapshots, Constraints, and rendering.

## Signature

```ts
runtime.runProject(
  documentValue,
  changesSource?,
  generatorSource?,
  options?
): WorkSpecRun
```

## Parameters

| Parameter | Type | Required | Default | Purpose |
|---|---|---:|---|---|
| `documentValue` | `unknown` | Yes | None | Starting State document |
| `changesSource` | `string` | No | `""` | Changes source text |
| `generatorSource` | `string` | No | `""` | Generator source text |
| `options.seed` | `number` | No | `1` | Generator seed |
| `options.until` | `number` | No | Natural end | Requested horizon in minutes |
| `options.maxEvents` | `number` | No | `10000` | Work-unit budget |

```js
const { runtime } = require("workspec");

const run = runtime.runProject(startingState, changesSource, generatorSource, {
  seed: 17,
  until: 600,
  maxEvents: 20000
});

console.log(run.resolvedThrough);
```

The return value contains Problems, history, effects, resolved boundaries, seed, budget accounting, and runtime state.

## What caused a value

`run.effects` lists every effect the run kept, in the order it happened. Each entry is a [`WorkSpecEffect`](/docs/api/types/#workspeceffect) that names the task, or the Generator, behind it. An effect that failed is not in the list.

`runtime.causesOf()` reads that list for one property at one time:

```ts
runtime.causesOf(
  run: WorkSpecRun,
  objectId: string,
  property?: string | null,
  time?: WorkSpecTime
): WorkSpecEffect[]
```

| Parameter | Type | Required | Default | Purpose |
|---|---|---:|---|---|
| `run` | `WorkSpecRun` | Yes | None | A completed run |
| `objectId` | `string` | Yes | None | The object to ask about |
| `property` | `string` | No | None | The property to ask about, or `"location"` |
| `time` | `WorkSpecTime` | No | End of the run | When to ask |

With a property, the result holds the effects that gave it the value it has at that time: the last effect that set it, and every amount added after that at the same moment. Without a property, the result holds everything that happened to the object at that exact time. The result is empty when the value comes from the Starting State.

```js
runtime.causesOf(run, "flour", "quantity", 450);
// [{ time: 450, source: "task", task_id: "mix_dough", phase: "completion",
//    object_id: "flour", property: "quantity", operation: "delta", value: -3 }]
```

The call executes trusted source in-process. See [trusted code and execution security](/docs/workspec/sources/security/).

The [execution model](/docs/workspec/runtime/execution-model/) owns event ordering and language behavior. This page owns only the embedding contract.

