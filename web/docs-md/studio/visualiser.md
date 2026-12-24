---
title: "World visualiser"
description: "Use Studio Model views to edit places, storage, and displays, and to watch the run on a plan."
section: "studio"
type: "how-to"
level: "intermediate"
workspec_version: "2.2"
status: "canonical"
order: 60
---

# World visualiser

Studio's **Model** workspace provides visual views of the process and the places where it happens. Each view shows the project at the current time.

## Model views

| View | Purpose | Main action |
|---|---|---|
| **Process** | Tasks, performers, start conditions, and linked Changes. | **Add task** |
| **Objects** | Every object, with its type and current state. | **Add object** |
| **Physical** | A plan of rooms, benches, and stations. | **Draw location** |
| **Digital** | Digital storage, items, and connections. | **Add storage** |
| **Displays** | Screens and the elements on them. | **Add display** |

These views update Starting State. Use [Starting State reference pages](/docs/workspec/starting-state/overview/) for the canonical field meanings.

Select any item to edit it in the Inspector. In **Process** and **Objects**, select anywhere on a row, or use the up and down arrows and **Enter**. An object has three tabs: its state at the current time, its **Starting State**, and its **History** during the run. You can edit only the Starting State, because the run calculates the rest.

**Process** also shows where each task sits in the run, its location, and what it reserves. **Objects** shows each object's state over the whole run. A narrow window leaves out some columns.

An empty view offers starting points. **Process** has short patterns of work, **Objects** has the common types, and **Physical** has simple floor plans. **Rules** in Simulate has examples of what a project can be tested for. In a project with no objects, an example adds the object that it tests.

## Edit the physical layout

1. Open **Model** > **Physical**.
2. Select **Draw location**.
3. Drag on the plan.
4. Enter the name and other fields in the Inspector.

| Edit | Pointer | Keyboard |
|---|---|---|
| Move a location | Drag it | Arrow keys |
| Resize a location | Drag a corner or edge | **Shift** with an arrow key |
| Move the plan | Drag an empty part, or scroll | Arrow keys, with nothing selected |
| Zoom | **Ctrl** and scroll | `+`, `-`, or `0` to fit |

Drag an object from one location to another to change where it starts. Turn off **Snap** to place locations freely.

Studio writes the physical layout to `simulation.world.layout`. The [layout rendering reference](/docs/workspec/rendering/layout/) owns coordinate and shape behavior.

## Watch the run on the plan

Press **Space** in **Physical**. Objects move between locations as the run moves them. A location fills with the colour of the performer who is working in it.

Studio reads positions and states from the runtime snapshot, so `move()` and `set()` effects show at the correct time. It does not provide a separate physical simulation engine.

If your system asks for reduced motion, objects change place without animation.

## Use pictures

An object can show a picture for each of its states. Studio uses the object's emoji or a type icon when there is no picture.

Configure pictures in **Assets**. See [Assets and State Libraries](/docs/studio/assets/).

The [state visuals reference](/docs/workspec/rendering/state-visuals/) owns lookup behavior. The [SVG renderer reference](/docs/workspec/rendering/svg/) owns standalone renderer output.

## Edit digital storage

**Digital** shows storage locations, the items inside them, and the connections between them. Select **Connect**, and then select two things to join them.

## Edit displays

**Displays** shows each screen at its own resolution. Add elements from the toolbar, drag them into place, and edit their content, layout, and colours in the Inspector.

You can select several elements to align, duplicate, or delete them together.
