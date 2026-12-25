---
title: "WorkSpec Studio overview"
description: "Understand Studio workspaces, the edit and run loop, and the boundary between Studio and WorkSpec."
section: "studio"
type: "explanation"
level: "beginner"
workspec_version: "2.2"
status: "canonical"
order: 10
---

# WorkSpec Studio overview

WorkSpec Studio is an application for building, running, and inspecting WorkSpec projects. It runs in a desktop browser.

Studio runs a project each time you change it. You then move through the run, see what is true at any moment, and find the moment a rule breaks. WorkSpec remains usable without Studio through the CLI or JavaScript package.

## Take the tutorial

The tutorial builds one small project in 16 short steps: a packer who makes first-aid kits from empty boxes. You say what exists, draw a place, add a task, say what it changes, run it, and add a rule. You then break the rule and find the cause. Last, you use the Generator to heat a machine.

To start it, select **Take the tutorial** on the first screen. It is also in the help menu, at the top right of the window. You do each step with the same controls as in your own project. A marker shows the control to use next. When a step is done, the next one starts by itself. **Do it for me** does a step for you. At the end, select **Start your own project**.

## Try a sample first

1. Open Studio. The first screen shows a sample project.
2. Select **Play**, or open the sample to see every part of it.
3. Change anything. Studio then keeps your own copy in this browser.

To start from nothing, select **New project**. Each empty view then offers starting points, such as a short process or a row of rooms. Everything they add is ordinary project content that you can change or undo.

A sample needs no account and no folder. See [Projects and source files](/docs/studio/projects/) to choose where a project is kept.

## Studio workspaces

| Workspace | Purpose |
|---|---|
| **Projects** | Open samples. Create, open, import, and manage projects. |
| **Model** | Edit the process, objects, physical locations, digital storage, and displays. |
| **Editor** | Edit the source files, one or two at a time. |
| **Simulate** | Play the run on the timeline. Read Problems and rules. |
| **Assets** | Store images, and give each state of an object its own picture. |

The header shows the project name, where the project is saved, and the number of Problems. These stay visible in every workspace.

Press **Alt** with `1` to `5` to open a workspace. Press **Cmd/Ctrl+K** to search commands, tasks, objects, locations, and times. Press `?` to see every shortcut.

## One project, four sources

A Studio project has four WorkSpec source files:

```text
start.workspec.json
changes.workspec.js
generator.workspec.js
constraints.workspec.js
```

The Generator source is optional in the WorkSpec model. Studio still creates its file, so every project has the same shape.

The [project files guide](/docs/studio/projects/) explains source files, `.uaw` files, browser storage, and image files.

## The main loop

1. Edit the project in **Model**, on the timeline, or in **Editor**.
2. Studio runs the project again. The header shows the result.
3. Select the Problems count to see what broke.
4. Select **Go to** and the time to move the clock to that moment.
5. Correct the project, and check that the Problem is gone.

## Use a desktop browser

Studio needs a desktop browser, a mouse, and a keyboard. Its window must be at least 1024 pixels wide. A narrower window shows a notice instead. Make the window wider, zoom out, or select **Continue anyway** to open Studio at that width and scroll sideways.

A larger window shows more, not larger. The timeline gains state rows, tables gain columns, and from 1800 pixels the current moment stays open beside the Inspector unless you close it.

## Side panel

Three panels share the space beside a view:

| Panel | Contents |
|---|---|
| **Inspector** | The selected item: its fields, and its values at the current time. |
| **Source** | One source file, open beside the view you work in. |
| **Agent** | An optional assistant that proposes edits. It uses your own Codex, through a small program that runs on your computer. The panel shows the command that starts it. |

When nothing is selected in the timeline, the panel describes the current moment. Select **Now** to open or close it. It lists what each performer does now, how busy they are, the last change and the task that made it, the next tasks, and facts about the whole run.

Select the heading of a section to fold it. Studio remembers which sections are folded.

When a field cannot use a value, it keeps what you typed and says why. Correct the value, or press **Escape** to put the old one back.

## Settings

Open **Settings** from the search box, or press **Cmd/Ctrl+,** (comma). Settings contains the theme, the look (Standard or Quiet), automatic runs, playback speed, and grid snapping. For the open project, it also contains the Generator seed and the Agent address.

## Product boundaries

Studio presents WorkSpec but does not define its language rules. Use the [WorkSpec language overview](/docs/workspec/overview/) for the canonical language model.

Studio's visual views are authoring and inspection tools. The [rendering overview](/docs/workspec/rendering/overview/) owns rendering semantics and standalone renderer contracts.

Studio executes project JavaScript when it runs a project. It asks you to trust a project from outside this browser before it loads any part of it. Review the [trusted-code security contract](/docs/workspec/sources/security/) before trusting a project you did not write.

## Related pages

- [Projects and source files](/docs/studio/projects/)
- [Source editors](/docs/studio/editors/)
- [Validation and Problems](/docs/studio/problems/)
- [Timeline and playback](/docs/studio/timeline/)
