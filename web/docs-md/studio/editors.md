---
title: "Source editors"
description: "Use Studio text editors for Starting State, Changes, Generator, Constraints, and the Studio Constraint Library."
section: "studio"
type: "how-to"
level: "intermediate"
workspec_version: "2.2"
status: "canonical"
order: 30
---

# Source editors

Studio provides a text editor for every project source. It also provides an editor for the Studio **Constraint Library**.

## Sources

| Source | Stored value | Language | Role |
|---|---|---|---|
| **Starting State** | `start.workspec.json` | JSON | Declarative project state and structure. |
| **Changes** | `changes.workspec.js` | JavaScript | Task-linked effects. |
| **Generator** | `generator.workspec.js` | JavaScript | Optional causal generation. |
| **Constraints** | `constraints.workspec.js` | JavaScript | Domain checks over resolved history. |
| **Constraint Library** | `.uaw/project.json` setting | JSON | Studio-managed supporting catalog. |

The **Constraint Library** is not a fifth WorkSpec source file. Studio stores it with the project settings.

Use the [Starting State reference](/docs/workspec/starting-state/overview/) and [executable source reference](/docs/workspec/sources/authoring/) for language contracts.

## Edit two sources together

1. Open **Editor**.
2. Select a source above the left pane.
3. Select another source above the right pane.

A project opens with **Starting State** and **Changes**. Drag the divider to change the widths, or focus it and use the arrow keys. Select the button at the end of the toolbar to show one file.

Studio remembers the open sources and scroll positions for each project.

Select **Format** to format a file. **Undo** and **Redo** in the header apply to the whole project, including edits you make in other views. Point at one to see which edit it takes back or repeats, such as **Undo move Bake bread**. The keys are **Cmd+Z** and **Cmd+Shift+Z**, or **Ctrl** in place of **Cmd** on Windows and Linux.

## Open a source beside a view

Press **Cmd/Ctrl+E**, or select **Source** in the toolbar. The source opens in the side panel of **Model** or **Simulate**.

| Control | Result |
|---|---|
| Source menu | Selects the file to show. |
| **Whole file** or **This part** | Shows all of Starting State, or only the selected item. |
| Position menu | Places the source **On the right**, **On the left**, or **At the bottom**. |

Drag the panel's edge to resize it. Press **Cmd/Ctrl+J** to find the selected item in its source.

**This part** applies to Starting State. The other sources always show the whole file.

## Use source assistance

Studio configures JSON Schema assistance for WorkSpec 2.2 Starting State documents.

You do not need the editor for a plain change to a value or a location. The Inspector of a task has a form for it. See [Say what a task changes](/docs/studio/timeline/#say-what-a-task-changes).

The JavaScript editors load type declarations for Changes, Generator, and Constraints. These declarations provide completion and type information for each source API.

Changes also reports references to tasks that do not exist. Studio marks Problems on their lines, and offers a correction where the package supplies one.

Studio does not make the source APIs interchangeable. Use these references for their separate authoring contracts:

- [Changes authoring](/docs/workspec/changes/authoring/)
- [Constraint authoring](/docs/workspec/constraints/authoring/)
- [Generator authoring](/docs/workspec/generators/authoring/)

## Save and check edits

Studio saves each edit at once, and text that you type when you pause. If you close the tab in the middle of an edit, Studio keeps the edit and puts it into the project when you next open it. The browser asks you to confirm only when Studio cannot save.

Edits in **Model** and on the timeline change only the affected lines. Studio keeps the rest of the file as you wrote it, including fields it does not know.

Studio checks and runs the project after each edit. To stop this, turn off **Run while I type** in **Settings**. Then press **Cmd/Ctrl+Enter** or select **Check now**. Review the result in [Validation and Problems](/docs/studio/problems/).

If a source has a syntax error, Studio shows its line and keeps the last good run on screen. While the Starting State has one, forms that add to it do not open, and an Inspector field keeps what you typed. Correct the line, then press **Enter** in that field.

During the tutorial, Studio saves nothing. Your own project returns when you leave it.

> **Warning:** Review project JavaScript before you trust a project. Studio executes it on every run.

The [trusted-code security contract](/docs/workspec/sources/security/) explains the execution boundary and hosting requirements.

## If the code editor is slow or does not load

The code editor loads from the internet. Studio shows each file at once in a plain text editor, and you can type in it straight away. The code editor takes its place when it is ready, and keeps your text, cursor, and scroll position. Without a connection, the plain editor stays.
