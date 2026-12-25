---
title: "Assets and State Libraries"
description: "Store project images, manage asset IDs, and map State Library states to appearance assets in Studio."
section: "studio"
type: "how-to"
level: "intermediate"
workspec_version: "2.2"
status: "canonical"
order: 70
---

# Assets and State Libraries

Studio stores image files with the project. WorkSpec stores asset IDs and State Library mappings in Starting State.

## Asset storage model

Do not treat these values as interchangeable:

| Value | Storage | Example purpose |
|---|---|---|
| Asset ID | Starting State mapping and `.uaw/assets.json` | Stable reference such as `operator_working`. |
| Asset metadata | `.uaw/assets.json` | Filename, media type, and update time. |
| Asset bytes | `assets/ASSET_ID.EXTENSION` | PNG, JPEG, SVG, WebP, or GIF file. |
| State Library | `simulation.state_libraries` | States and named appearances. |

WorkSpec does not embed the asset bytes in `start.workspec.json`. The [state visuals reference](/docs/workspec/rendering/state-visuals/) defines the canonical ID lookup.

## Upload images

1. Open **Assets**.
2. Select **Upload images**, or drop image files on the page.

Each image can be up to 25 MB. Studio makes the asset ID from the filename. It uses lowercase letters and underscores, and adds a number if the ID exists.

Select an image to see its ID, its size, and every place that uses it.

## Create a State Library

1. Open **Assets** > **State Libraries**.
2. Under **From the states in this project**, select an object. Studio creates a library with the states that the object has during the run.

To start without an object, select **New State Library** and enter its name.

Use **Add state** to add a state. The menu on a state renames or removes it. Use **Objects** to choose which objects use the library.

State Library meaning belongs to the [State Libraries reference](/docs/workspec/starting-state/state-libraries/). This page documents the Studio editor only.

## Choose pictures for states

An appearance is one set of pictures, such as *Red oven* or *Small oven*. The table has one row for each appearance and one column for each state.

1. Select a space in the table.
2. Select an uploaded image, or select **Upload another**.

You can also drop files on a row. Studio matches them to states by filename, so `oven_running.png` goes to the state `running`.

In a project with many images, enter part of a name to find one.

## Handle a missing image

Studio marks a picture as missing when a mapping names an asset that the project does not have. Upload a file with that name, or choose another image. Renderers use a fallback glyph until then.

## Delete an image

1. Open **Assets** > **Images**.
2. Select the image.
3. Select **Delete**, and confirm.

Studio states how many places use the image before you confirm.

> **Caution:** You cannot undo the deletion. Mappings that name the image stay in the project, and show it as missing.

## Keep assets portable

When you move a project folder, copy `assets/` and `.uaw/assets.json` with it. To share a project, export it as a zip file. See [Export and sharing](/docs/studio/export-share/).
