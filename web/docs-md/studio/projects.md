---
title: "Projects and source files"
description: "Create, open, save, and manage Studio projects in a folder or in the browser."
section: "studio"
type: "how-to"
level: "beginner"
workspec_version: "2.2"
status: "canonical"
order: 20
---

# Projects and source files

Studio keeps a project in a folder on your computer, or in this browser. The files are the same in both places.

## Where a project is kept

The header always states whether the project is saved, beside its name:

| Text | Meaning |
|---|---|
| **Sample, not saved** | An unchanged sample. Nothing is saved until you change it. |
| **Saved in this browser only** | The project is in this browser's private storage. |
| **Saved** | The project is in a folder that you chose. |
| **In this tab only** | The browser gave Studio no storage. Closing the tab deletes the project. |
| **Not saved** | The last save failed, or the project changed somewhere else. The message under the header says which, and what you can do. |

Select **Saved** or **Saved in this browser only** to see where the project is, with the folder's name. The same menu saves to a folder, exports, and saves a checkpoint.

> **Warning:** Clearing this site's data deletes every project that is kept in the browser. Save important work to a folder, or export it.

Folders need a browser with the File System Access API, such as Chrome or Edge. In other browsers, keep projects in the browser and export them.

## Project folder structure

A complete working folder can contain these entries:

```text
PROJECT_FOLDER/
├── start.workspec.json
├── changes.workspec.js
├── generator.workspec.js
├── constraints.workspec.js
├── assets/
│   └── ASSET_ID.EXTENSION
└── .uaw/
    ├── project.json
    ├── assets.json
    ├── last-valid-start.workspec.json
    └── checkpoints/
```

| Entry | Owner | Purpose |
|---|---|---|
| `start.workspec.json` | WorkSpec | Declarative Starting State. |
| `changes.workspec.js` | WorkSpec | Task-linked Changes source. |
| `generator.workspec.js` | WorkSpec | Optional Generator source. |
| `constraints.workspec.js` | WorkSpec | Constraint source. |
| `assets/` | Studio host | Image files addressed by asset ID. |
| `.uaw/project.json` | Studio | Project ID, name, settings, seed, and checkpoint index. |
| `.uaw/assets.json` | Studio | Asset IDs, filenames, media types, and update times. |
| `.uaw/last-valid-start.workspec.json` | Studio | Last valid Starting State recovery copy. |
| `.uaw/checkpoints/` | Studio | Up to 20 local source checkpoints. |

The [executable source reference](/docs/workspec/sources/authoring/) defines the four source roles. Studio does not change their WorkSpec semantics.

## Work in two tabs, or in another editor

A project can be open in several tabs, and in your own editor, Git, or the `workspec` command line at the same time. Studio compares the stored files with its own when you return to its window, when another tab saves, and before each write.

- When you have no unsaved change, Studio loads the newer files and says so. Select **Undo** to return to what you had.
- When you have an unsaved change, Studio writes nothing. It shows both versions and asks you to choose.

| Choice | Result |
|---|---|
| **Load the newer version** | The stored version opens. Your version is kept as a checkpoint. |
| **Keep mine as a copy** | Your version becomes a new project in this browser, with its images. The stored version stays as it is. |

## Create a project

1. Open **Projects**.
2. Select **New project**.
3. Enter a **Name**.
4. Choose **An empty project** or a template.
5. Under **Keep it in**, choose **This browser** or **A folder on this computer**.
6. Select **Create project**.

For a folder, the browser asks for a parent folder. Studio creates a child folder with the project's name. If that name exists, Studio adds a number, such as `Project (2)`.

## Save a project to a folder

1. Select the project name in the header.
2. Select **Save to a folder**.
3. Choose a parent folder.

Studio moves the sources, images, checkpoints, seed, and settings into the folder. It then saves there as you work.

## Open an existing project folder

1. Open **Projects**.
2. Select **Open folder**.
3. Choose the folder that contains `start.workspec.json`.
4. Grant read and write access when the browser asks.
5. If Studio asks whether you trust the project, select **Trust and open** only if you know who wrote it.

Studio runs a project's Changes, Generator, and Constraints as JavaScript. It therefore asks once, before it runs or shows anything from a project that is new to this browser. Projects that you create, and duplicates of a trusted project, are trusted automatically.

If you select **Keep it closed**, Studio keeps the current project open and loads nothing from the folder. Removing a project from **Projects** also forgets its trust.

If you open a copy of a folder that Studio already knows, it has the same id in `.uaw/project.json`. Studio gives the copy its own id, so the two projects cannot overwrite each other.

Studio requires `start.workspec.json`. A missing JavaScript source opens as an empty template.

The browser can ask for access again after a restart. The project then shows **Needs access**. Select it, and then select **Allow access**.

## Return to your last project

Studio opens the last project you used, at the same view and time. Select **Projects** in the header to see the full list.

Each row shows the shape of the project's run, its size and length, its number of Problems, where it is kept, and when you last changed it. Select the play button on a row to open the project and run it.

## Duplicate a project

1. Open the project's menu, from its name in the header or its row in **Projects**.
2. Select **Duplicate**.

Studio saves the open project first. It then copies the sources, images, checkpoints, seed, and settings into a new project in this browser. The name ends with `copy`.

## Save a checkpoint

Press **Cmd/Ctrl+S**, or select **Save a checkpoint** in the project menu. Studio stores all four sources under `.uaw/checkpoints/`.

Studio keeps the newest 20 checkpoints. You do not need a checkpoint to save your work, because Studio saves each change at once.

## Restore a checkpoint

1. Select the project name in the header.
2. Select **Checkpoints**.
3. Select **Restore** beside the checkpoint.

Studio first saves the current sources as a new checkpoint, so you can return to them. It then replaces all four sources. Images and settings do not change.

## Remove a project

1. Open **Projects**.
2. Open the menu on the project's row.
3. Select **Remove from Projects** or **Delete**.
4. Confirm the action.

**Remove from Projects** applies to a project in a folder. The folder and its files stay on disk. Use **Open folder** to add it again.

**Delete** applies to a project that is kept in the browser. It deletes the project, its images, and its checkpoints.

## Move a project from an earlier version

Studio lists projects from older versions under **From an earlier version**. Select one to move it to the current format. Studio removes the older copy only after the new one is written.

## Update an older WorkSpec document

Studio offers **Update to WorkSpec 2.2** when a project uses an older language version. It shows the changes before it applies them.

The WorkSpec package migrates the document. Task interactions become Changes, because WorkSpec 2.2 has no interactions in the Starting State. Select **Undo** to return to the earlier sources.
