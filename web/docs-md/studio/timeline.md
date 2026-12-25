---
title: "Timeline and playback"
description: "Inspect resolved WorkSpec execution with the Studio timeline, clock, scrubber, and live object state."
section: "studio"
type: "how-to"
level: "beginner"
workspec_version: "2.2"
status: "canonical"
order: 50
---

# Timeline and playback

**Simulate** > **Timeline** shows the resolved run: who does what, and how each value changes. One clock controls every view in Studio.

## Read the timeline

Each performer has a lane, and each task is a bar in that lane. The colour identifies the performer, and stays with them when you edit the project. A task fills with colour as the clock passes through it, so the page shows what is done, active, and still to come.

A task's name is inside its bar. When a bar is too short for the name, the name is after the bar, or before it, joined to it by a short line in the performer's colour. When bars follow each other too closely for their names, the lane takes another row. A name ends with an ellipsis only when none of these has room for it. Point to a bar to read a shortened name in full.

Select **Now** to open or close the panel that describes the current moment. In a window narrower than 1360 pixels, it starts closed so that the timeline has the room. The last change names each object once, with a line for each property: its old value, then its new one.

**Busy** shows the part of the run in which a performer works.

Below the lanes, **State over time** shows how object values change. Studio shows as many values as fit. Select **Choose** to choose your own. The value at the current time is dark up to the playhead and lighter to its end. Its name ends at the playhead, or follows it while the dark part is too short for the name. Where neither has room, the value is at the start of the row. A red mark shows the moment a Problem starts.

The timeline is a view of the resolved run. The [runtime execution model](/docs/workspec/runtime/execution-model/) owns the normative execution contract.

## Play the run

Press **Space**, or select **Play** in the transport at the bottom of the window. The transport is present in every workspace where time matters.

| Action | Control |
|---|---|
| Play or pause | **Space** |
| Next or previous change | **Shift** with the right or left arrow |
| One minute forward or back | Right or left arrow |
| Start or end of the run | **Home** or **End** |
| Playback speed | The speed menu: `0.5×`, `1×`, `2×`, `5×`, or `10×` |

At `1×`, five minutes of the project pass in one second. Projects that cover several days play faster, and pass quickly through nights and closed days.

## Move to a time

Drag along the ruler, or drag the playhead in the transport. You can also press **Cmd/Ctrl+K** and type a time, such as `10:15` or `day 3 09:00`.

Projects without a calendar date show clock times only. Studio does not invent a date for them.

## Zoom

Hold **Ctrl** and scroll, or use the zoom buttons. Press `0` to show the whole run. When you are zoomed in, a bracket in the transport shows which part of the run is visible. Drag it to move along the run.

## Add a task

1. Select **Add task**, or press **N**.
2. Enter what gets done.
3. Choose a performer. To add one, choose **New performer…** and enter a name. The first task in a project asks for the name directly. **Nobody yet** adds the task without a performer, which is a Problem until you choose one.
4. Enter the duration.
5. Choose when the task starts. **After another task** opens a list that you can search by name, performer, day, or time. **At a time** asks for the day and the time. You can write a time as `09:30`, `930`, `9.30`, or `9:30 am`, and a duration as `45`, `1h 15m`, `1h 15`, or `1:15`.
6. Select **Add task**.

Studio adds a new performer to **Objects** as an actor, in the same step as the task. You can change the performer of an existing task in the Inspector.

## Say what a task changes

A task can change the project's objects: use up flour, start a machine, or move a tray. You do not need to write code for this.

1. Select the task. The Inspector lists its **Changes** as sentences.
2. Select **Add change**.
3. Choose when it happens: **When it starts**, **Only while it runs**, or **When it finishes**. A change that lasts only while the task runs is put back when the task ends.
4. Choose the object, the property, and how it changes. A number can become a value, or go up or down by an amount. **Location** moves the object.
5. Read the sentence at the end of the form, then select **Add change**.

Select a sentence to edit it, or the cross beside it to delete it. Each step can be undone.

Studio writes these as ordinary code in `changes.workspec.js`, and leaves the rest of that file as it is. A change that the form cannot show, such as a loop or a calculated amount, appears as **Custom code**. Select **Edit code** to open it. The [Changes reference](/docs/workspec/changes/authoring/) covers everything the source can do.

## Edit tasks on the timeline

| Edit | Pointer | Keyboard |
|---|---|---|
| Move a task in time | Drag the bar | **Alt** with left or right |
| Change its duration | Drag the end of the bar | **Shift+Alt** with left or right |
| Give it to another performer | Drag it to another lane | **Alt** with up or down |

Every actor has a lane, even one without tasks. Equipment and services without tasks appear along the bottom of the timeline while you drag a task. Drop the task on one to give it the task.

Press **Escape** during a drag to cancel it. A task that starts after other tasks moves with them, so change its start in the Inspector.

## Change several tasks at once

You can select more than one task or object, and change them together. This works in **Process**, **Objects**, and **Timeline**.

| Selection | Pointer | Keyboard |
|---|---|---|
| Add one, or take it away | **Cmd** and select. On Windows or Linux, **Ctrl** and select | **Shift+Enter** |
| Take every row up to this one, in a table | **Shift** and select | **Shift** with up or down |
| Select everything in the list | None | **Cmd+A** or **Ctrl+A** |

The Inspector then shows the fields that the selected items share. **Different** means that their values differ. For tasks, you can change the performer, the location, and the duration. To move them in time, enter a length of time and select **Earlier** or **Later**. You can also drag one of them on the timeline, and the others move with it. For objects, you can change the location.

A task that waits for another selected task moves with it. A task cannot start before a task that it waits for has finished. If that stops a task, Studio says so.

**Duplicate** copies the selected tasks as one block of work. The copies wait for each other as the originals do, and the block starts when the last original ends. In a project of several days, the copies go to the same hours of a later day. **Delete** removes all of the selected items.

Each of these is one step to undo.

A copied task keeps its **Changes**. If you duplicate one task, the copy starts as soon as its performer is free. Some handlers depend on other code around them, such as a loop, and Studio cannot copy those. It then says so and offers **Open Changes**.

## Inspect state at a time

Select a task or object to open it in the Inspector. The Inspector shows an object's values at the current time, when each one last changed, and the task that changed it. **History** lists every change with its cause. Select the name of the task to open it. A change that no task makes names the Generator.

Studio reads these values from runtime snapshots, which include Changes and Generator effects. Objects that the run creates appear after they are created. Deleted objects disappear after their removal time.

The [snapshot reference](/docs/workspec/runtime/snapshots/) defines resolved-state behavior.

## Work with several days

**Process** lists the tasks of each day under a heading. Enter `day 8` in **Find a task** to see one day, or add a word, such as `day 8 bob`. The search box in the header finds tasks by day, time, and performer as well.

A new task goes on the day that you see in the form. Studio suggests the day of the selected task, or else the day on the clock. The Inspector shows the day of each task that this one waits for.

## Use day, week, and month views

A project that covers several days adds **Day**, **Week**, and **Month**. Use the arrows to turn to the next or previous day or week. **Month** lists the tasks of each day. Select a day to open it.

## Follow a Problem to the timeline

Select **Go to** and the time in a Problem. Studio opens the timeline at that moment and selects what is involved. See [Validation and Problems](/docs/studio/problems/).
