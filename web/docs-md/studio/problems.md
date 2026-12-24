---
title: "Validation and Problems"
description: "Read Studio Problems, go to the moment and source of each one, and add rules."
section: "studio"
type: "how-to"
level: "intermediate"
workspec_version: "2.2"
status: "canonical"
order: 40
---

# Validation and Problems

Studio validates and runs all project sources together. The header shows the number of Problems in every workspace. Select it to open **Simulate** > **Problems**.

## Run the checks

Studio checks the project after each edit. If you turned off **Run while I type** in **Settings**, select **Check now** or press **Cmd/Ctrl+Enter**.

Studio shows every result from the WorkSpec package project validator and runtime. It does not add rules of its own, and does not hide any.

## Read a Problem

Select a Problem in the list. Studio shows:

- what is wrong, and the rule that found it;
- the time it starts, and every later time it happens;
- the task, or the Generator, that caused the value which broke a rule;
- what happened, and what the rule expects;
- the values that the rule read, drawn over the run;
- the objects and tasks involved.

If one broken task stops others, the list shows them folded under it: **4 tasks cannot start because of this**. Put the first Problem right, and the others go with it. The number in the header does not count them. A rule that was tested while tasks could not start says how many were missing.

The [Problems reference](/docs/workspec/problems/) defines Problem fields, scopes, provenance, and stable metric IDs. The [Constraint violations reference](/docs/workspec/constraints/violations/) defines domain violation results.

When a value breaks a rule, the Problem says what the value did: **Flour quantity fell to -1 kg at 08:30**. The rule is named below it.

Studio says what is wrong in plain words. When these differ from WorkSpec's own message, or one cause has several reports, **What WorkSpec reports** lists every message with its metric ID.

## Fix a file that cannot be read

A mistake such as a missing bracket or comma stops a whole file from loading. A message at the top of every view names the file, the line, and what is wrong. Select **Open line** to go there.

- **Starting State**: Studio keeps showing the last version that worked.
- **Changes** or **Generator**: the run goes on without that file.
- **Constraints**: the run is complete, but its rules cannot be tested.

While one of the last three cannot load, rules show **Not checked** instead of a result.

## Go to the moment or the source

Select **Go to** and the time to move the clock and open the timeline at that moment. Use the button beside it to open the source at the related line.

A Problem in the document has no time, so it offers only its source.

## Filter Problems

Two menus filter the list.

| Menu | Choices |
|---|---|
| Which results | **All problems**, **Errors**, **Warnings**, **Suggestions**, and what passed. |
| Where they come from | **Starting State**, **Changes**, **Generator**, **Constraints**, **The run**, and **Custom rules**. |

When one cause stops many tasks, Studio lists the first three and folds the others.

## Understand the layers

| Evidence | Source | What to inspect |
|---|---|---|
| Document | `start.workspec.json` | JSON shape, fields, references, and schedule. |
| Source | Changes, Generator, or Constraints | Compilation and source references. |
| Runtime | Resolved execution | Reservations, effects, and execution state. |
| Constraint | Constraint execution | Constraint source failures or domain violations. |

## Add a rule

1. Open **Simulate** > **Rules**.
2. Select **New rule**.
3. Choose a kind of rule, and complete its fields.
4. Select **Add rule**.

| Kind | Example |
|---|---|
| **A value stays within a limit** | Flour never drops below 5 kg. |
| **Something is true at the end** | The oven is clean when the run finishes. |
| **Something never happens** | The steriliser is never faulty. |
| **Write the check yourself** | Studio adds an empty Constraint and opens it. |
| **The Starting State is complete** | A ready-made check of the project before it runs. |

The first four kinds add a Constraint to `constraints.workspec.js`, which you can then edit as text. The last kind adds a custom rule.

Select a rule to edit it. A rule that you made in the form opens in the form again. If its code was changed by hand, or you wrote the check yourself, it opens in the editor. The menu at the end of each row has **Edit**, **Duplicate**, and **Delete**. You can undo each of these for a rule in Constraints.

Custom rules are an older form of check. Studio stores them with the project settings and runs them apart from the page, without network access. Use Constraints for new checks, because the CLI also runs them.

## Apply an available correction

Some scheduling Problems include a corrected start time. Select **Start it at** and the time to apply it. The Starting State editor offers the same correction as a code action.

## See what a rule expected

When a rule reads a number, the Problem shows that value over the run. A red line marks the limit that the rule reports, and a red label marks the time when the Problem was found.

## Put a clash right

Two tasks clash when they need the same performer, or the same reserved equipment, at the same time. The Problem names the tasks and the time they share. The Inspector of each task shows it too.

- Select **Start … after …** to make the later task wait for the other one.
- Select **Give it to someone else** to choose another performer. The menu says who is free at that time.

## Give a task a performer

A task without a performer is a Problem. Choose a performer beside **Who or what does it?**, or select **New performer** and enter a name. One undo removes a new performer and gives the task back.

## When playback stops

A `temporal.scheduling.dependency_violation` error blocks playback. The transport and the Inspector explain why, and link to the Problem. The clock stays inside the part of the run that WorkSpec could resolve. Playback returns when the schedule is correct.

Other Problems do not block playback.

## Security boundary

Checking a project can execute its JavaScript. Do not trust or open a project whose author you do not know.

Use the [trusted-code security contract](/docs/workspec/sources/security/) for the complete execution and isolation model.
