---
title: "Executing project JavaScript from the CLI"
description: "Understand WorkSpec CLI confirmations before executing project JavaScript."
section: "cli"
type: "how-to"
level: "intermediate"
workspec_version: "2.2"
status: "canonical"
order: 120
---

# Executing project JavaScript from the CLI

Review every executable project source before you pass it to the WorkSpec CLI.

The [trusted code and execution security contract](/docs/workspec/sources/security/) owns the system-wide isolation and timeout model.

## Project trust

A command that would run a project's JavaScript first checks that you trust the project. This applies to Changes, Generator, Constraints, and custom validators, whether they are discovered beside the Starting State or passed with a flag.

| Situation | What happens |
|---|---|
| The project has no executable source | The command runs. No trust is needed. |
| The project folder is already trusted | The command runs. |
| `--trust`, `-y`, or `--yes` is present | The command runs. Trust applies to this run only. |
| `WORKSPEC_TRUST=1` is set | The command runs. Trust applies to this run only. |
| The command runs in a terminal | It lists the sources and asks `Trust this project? [y/N]`. Answer `y` to run, and `workspec` remembers the folder. |
| The command runs without a terminal (a script or CI) | It exits with status `2` and explains the three ways to trust the project. Nothing runs. |

Remembered trust is stored per project folder in `~/.config/workspec/trusted-projects.json` (`%APPDATA%\workspec\trusted-projects.json` on Windows, or `$XDG_CONFIG_HOME/workspec/` when set). Set `WORKSPEC_TRUST_FILE` to use another file. Delete a folder's entry to be asked again.

Trust is an acknowledgement. It does not make source safe or add isolation.

## Use trusted source files

1. Review the source and its dependencies.
2. Confirm that the path names the reviewed file.
3. Trust the project only after the review: answer `y` once, or pass `--trust` in automation.
4. Use process or worker isolation for untrusted hosted input.

The custom-validation path uses a subprocess and a hard timeout. Project runtime callbacks use the runtime trust model described by the system security contract.

