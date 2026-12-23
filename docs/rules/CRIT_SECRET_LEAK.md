---
description: "MCP configs and instruction files often carry API keys in plain text. How to find a leaked key in an AI config and keep it out of git."
---

# API keys leaked in CLAUDE.md, AGENTS.md and MCP configs (`CRIT_SECRET_LEAK`)

Do not store secrets in plain text in AI configs.

| Property | Value |
|---|---|
| Diagnosis | Credential Hemorrhage |
| Type | `problem` |
| Default severity | critical when the file is in a git repo and not git-ignored, info otherwise |
| Auto-fix | no (rotate the key first) |
| Data source | configs |

## Why

MCP configs and instruction files often carry API keys. A file that is not git-ignored is one `git add .` away from a public leak. Values are always masked in ctxmedic output.

## Examples

Bad:

```json
{ "mcpServers": { "x": { "env": { "ANTHROPIC_API_KEY": "sk-ant-api03-…" } } } }
```

Good:

```json
{ "mcpServers": { "x": { "env": { "ANTHROPIC_API_KEY": "${ANTHROPIC_API_KEY}" } } } }
```

## Options

None.

## How to disable

This rule is **locked** ([ADR-035](https://github.com/ponomarenko/ctxmedic/blob/main/docs/ADR.md)): `ctxmedic.config.json`, `ignores` and `ctxmedic-disable` comments in the project cannot turn it off, lower its severity or hide its findings. Such settings are ignored and reported as [`WARN_LOCKED_SETTING`](WARN_LOCKED_SETTING.md), so a cloned repository or a pull request cannot silence a leaked key.

The fix is to remove the key: rotate it, then reference it through an environment variable (`${VAR}`).

If you must silence it on your machine (a test fixture with a fake key), unlock it for that run; the report then says the rule was unlocked:

```bash
ctxmedic checkup --unlock CRIT_SECRET_LEAK
```

With the rule unlocked, project settings apply as usual, e.g. `<!-- ctxmedic-disable CRIT_SECRET_LEAK -- fake key for tests -->`.

See [Configuring rules](README.md#configuring-rules) for levels, options and `ignores`.
