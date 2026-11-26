---
title: "Work definitions"
description: "Reference reusable task templates that create runtime task instances from collection membership."
section: "workspec"
type: "reference"
level: "advanced"
workspec_version: "2.2"
status: "canonical"
order: 420
---

# Work definitions

A work definition declares a reusable task template for matching collection members.

## Declaration

`simulation.process.work_definitions` is an array.

```json
{
  "id": "inspect_item",
  "instantiate": {
    "for_each": "items_to_inspect",
    "as": "item",
    "start": "on_appearance",
    "offset": "5m"
  },
  "task": {
    "actor_id": "inspector_1",
    "duration": "10m",
    "location": "inspection_room",
    "progress": "@item.inspected_percent"
  }
}
```

## Definition fields

| Field | Type | Required | Constraint |
|---|---|---:|---|
| `id` | string | Yes | Unique plain work-definition ID. |
| `instantiate` | object | Yes | Describes collection-triggered instantiation. |
| `task` | object | Yes | Reusable task template. |

## Instantiation fields

| Field | Type | Required | Constraint |
|---|---|---:|---|
| `for_each` | string | Yes | Existing collection ID. |
| `as` | string | Yes | Plain binding alias other than `current`. |
| `start` | string | No | If present, only `on_appearance`. |
| `offset` | offset | No | Delay from member appearance. |

## Task template

The template supports task duration, performer, guards, progress, timing, reservations, dependencies, and descriptive task fields.

Do not declare `id` or `start` in the template. The runtime supplies deterministic identity and appearance-based timing.

### Effects on work-definition instances

A work-definition template can carry task effects: `interactions`, `consumes`, `produces`, and `equipment_interactions`. The validator accepts them there, and the runtime applies them to every instance the definition creates. This is intended behaviour.

This is the one exception to the [declarative boundary](overview.md#declarative-boundary). Changes cannot target work-definition instances: `WorkSpec.task("<definition id>")` reports `changes.task.unknown`, because Changes registers handlers only for tasks in `process.tasks`. A template effect is therefore the only way to give dynamically created work an effect. Refer to the bound member with a compact reference such as `@item.id`.

```json
{
  "id": "inspect_item",
  "instantiate": { "for_each": "items_to_inspect", "as": "item" },
  "task": {
    "actor_id": "inspector_1",
    "duration": "10m",
    "interactions": [
      { "target_id": "@item.id", "property_changes": { "inspected": { "set": true } } }
    ]
  }
}
```

Tasks in `process.tasks` still cannot carry effects. Author their effects in `changes.workspec.js`.

## Runtime boundary

The runtime creates a task instance for each eligible member. It records the definition ID, correlation ID, collection, binding, and instantiation time.

This page owns authored declarations. Runtime documentation owns task-instance status, assignment history, cancellation, and generated IDs.

A Generator can change collection membership indirectly. It does not provide a direct task-instantiation API.

