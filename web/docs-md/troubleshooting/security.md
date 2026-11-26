---
title: "Executable source fails or the CLI requires confirmation"
description: "Diagnose CLI trust acknowledgements, synchronous-source failures, and isolation assumptions."
section: "troubleshooting"
type: "troubleshooting"
level: "intermediate"
workspec_version: "2.2"
status: "canonical"
order: 60
related:
  - /docs/cli/security/
  - /docs/workspec/sources/security/
---

# Executable source fails or the CLI requires confirmation

Treat a trust confirmation as acknowledgement of reviewed code, not as a security control.

## Symptom: a command asks "Trust this project?" or exits with "is not trusted yet"

The project has Changes, Generator, Constraints, or a custom validator, and its folder is not trusted yet. In a terminal, `workspec` asks once and remembers your answer for the folder. Without a terminal, it exits with status `2`.

Review the executable project sources. Then do one of these:

- Run the command once in a terminal and answer `y`.
- Add `--trust` (or `-y`, `--yes`) to the command.
- Set `WORKSPEC_TRUST=1` for the run.

Trust acknowledges reviewed code. It does not isolate project callbacks.

## Symptom: custom validation fails in automation

A custom validator is project JavaScript, so it needs project trust. Add `--trust` to non-interactive runs.

Custom validation runs in an isolated subprocess with a hard timeout. This isolation applies to the custom-validator path, not all project sources.

See [executing project JavaScript from the CLI](/docs/cli/security/) for the command matrix.

## Symptom: Changes or Generator source ran without a prompt

The project folder is trusted, or the command had `--trust`, `-y`, `--yes`, or `WORKSPEC_TRUST=1`. Remove the folder from the trust file to be asked again.

Changes and Generator flags do not trigger a confirmation prompt. Passing the source path starts trusted in-process execution.

Do not use the absence of a prompt as evidence that the source is data-only or isolated.

## Symptom: a callback returns an async value or never finishes

WorkSpec executable callbacks must be synchronous. Replace asynchronous work with data prepared outside the callback.

The work-unit budget counts callbacks that return. It is not a wall-clock timeout. A synchronous callback that never returns can prevent the in-process runtime from regaining control.

## Symptom: a hosted execution can receive untrusted source

Do not execute that source in the application process. Run each project in a separate worker or process with a wall-clock timeout and resource limits.

Restrict filesystem and network access. Destroy the isolated environment after execution.

The [trusted code and execution security contract](/docs/workspec/sources/security/) owns the full trust, isolation, and timeout model.
