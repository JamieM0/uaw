# WorkSpec Studio Agent bridge

WorkSpec Studio is a static site, so it cannot start a program on your computer. This small optional server does that for its Agent panel. It listens on `127.0.0.1` only, and it runs the Codex that you already have, with your own Codex account.

You need Node.js 18 or later, and [Codex](https://github.com/openai/codex#installing-and-running-codex-cli), installed and signed in. There is nothing to install from npm.

## Start

From the top folder of this repository:

```bash
node web/agent-bridge/server.mjs
```

Without the repository, `server.mjs` also runs as a single file:

```bash
curl -fsSL https://universalautomation.wiki/agent-bridge/server.mjs -o studio-agent.mjs && node studio-agent.mjs
```

In Windows PowerShell 5, run the two commands one after the other, and use `curl.exe` instead of `curl`.

A copy on its own gets the WorkSpec validator, the schema, and the language overview from universalautomation.wiki each time it starts. It deletes them when it stops.

Then open the Agent panel in Studio and select **Connect**.

## Settings

Set these as environment variables before you start the bridge.

| Variable | Default | Use |
|---|---|---|
| `UAW_AGENT_MODEL` | The newest Sol model that your Codex lists | The model. |
| `UAW_AGENT_EFFORT` | `medium` | The reasoning effort. |
| `UAW_AGENT_PORT` | `4317` | The port. Set the same address in Studio, under **Settings**, **Agent**, **Change the address**. |
| `UAW_AGENT_ALLOWED_ORIGINS` | None | More sites that may use the bridge, as exact origins with commas between them. |
| `UAW_AGENT_WORKDIR` | A folder in the system's temporary folder | Where the project copies are kept. |
| `UAW_AGENT_SITE` | `https://universalautomation.wiki` | The site that serves Studio. It may use the bridge, and a single-file copy gets the validator from it. |

The bridge reads the model list with `codex debug models`. If it cannot read the list, it uses the model named in `FALLBACK_MODEL` in `server.mjs`.

## Behaviour

- Receives a copy of the open project's Starting State from Studio.
- Runs `codex exec` once for each message, and `codex exec resume` to continue a conversation. If Codex no longer has the conversation, it starts a new one.
- Lets Codex write only to a project workspace and the system's temporary folders, with no approval prompts. All other Codex settings are your own.
- Gives Codex the WorkSpec schema, a reference, and a canonical `validate-workspec.cjs` tool in that workspace.
- Asks Codex to write proposed edits to a separate file, and never to the current WorkSpec.
- Validates proposals with `packages/workspec/workspec-validator.js`.
- Returns the proposal to Studio, which shows it as a diff. Nothing is applied automatically.
- Stops Codex when you select **Stop** in Studio.

By default, only Studio on universalautomation.wiki and pages on this computer can use the bridge.

## Test

`npm run test:studio` in `web/` includes the tests of the bridge. They use a stand-in for Codex, so they need no account.
