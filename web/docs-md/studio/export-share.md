---
title: "Export and sharing"
description: "Export and import portable Studio projects with sources, assets, manifests, and optional custom validation rules."
section: "studio"
type: "how-to"
level: "intermediate"
workspec_version: "2.2"
status: "canonical"
order: 80
---

# Export and sharing

Studio exports a portable `.workspec.zip` archive for sharing or backup. The project itself stays where it is.

## Export a project

1. Select the project name in the header.
2. Select **Export**.
3. Choose a format.
4. Select **Export**.

| Format | Contents |
|---|---|
| **Whole project, as a zip file** | The four sources, the images, and the seed. |
| **Four separate files** | The four sources, for the CLI or a repository. |
| **Starting State only, as JSON** | `start.workspec.json`. |

The zip contains these entries:

```text
start.workspec.json
changes.workspec.js
generator.workspec.js
constraints.workspec.js
workspec.manifest.json
assets/ASSET_ID.EXTENSION
```

The source files are the same, byte for byte, as in the project. One exception applies to older documents that contain embedded `assets` objects: Studio removes these objects from the exported Starting State, because the images travel as files.

The manifest records the archive format, project name, WorkSpec version, source filenames, Generator seed, and asset metadata.

If the project has custom rules, the dialog offers to include them. They add these files:

```text
metrics-catalog-custom.json
simulation-validator-custom.js
```

## Import a project

1. Open **Projects**.
2. Select **Import**, or drop the file on the page.
3. Choose a `.workspec.zip`, `.zip`, or Starting State `.json` file.
4. Choose where to keep the project.
5. Select **Trust and import** only if you know who wrote the project.

Studio asks before it stores, shows, or runs any part of the file. A zip must contain `start.workspec.json`. Studio restores the four sources, the name, the seed, and the images.

A JSON file creates a project with empty JavaScript sources.

Studio also imports projects that have errors, and lists the errors in **Problems**. It rejects a file that is not valid JSON or is not a WorkSpec document.

## Import limits

Studio applies these archive limits:

| Limit | Value |
|---|---:|
| Compressed upload | 10 MB |
| Archive entries | 1,000 |
| One uncompressed entry | 25 MB |
| Total uncompressed content | 50 MB |

Studio rejects absolute paths and archive paths that contain `..`.

## Handle custom rule code

An archive can contain custom rules, which are JavaScript. Studio shows the code and asks a second time before it imports them. You can import the project without them.

> **Warning:** Review all project JavaScript before import. An archive can contain Changes, Generator, Constraints, and custom rules.

The [trusted-code security contract](/docs/workspec/sources/security/) owns the complete execution and isolation model.

## Choose a sharing method

| Goal | Method |
|---|---|
| Continue work on the same computer | Keep the project in a folder. |
| Move the working folder | Copy the sources, `assets/`, and `.uaw/`. |
| Send a portable copy | Export a `.workspec.zip` archive. |
| Use the CLI or a repository | Export four separate files, or use the project folder. |

Studio has no hosted sharing. Use exported files or a copied project folder.
