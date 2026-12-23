---
title: Find out what your AI coding setup costs you
description: Free local checkup for CLAUDE.md, AGENTS.md, Cursor rules, skills and MCP servers. Finds wasted tokens, stale rules and leaked keys, and fixes them.
---

# Find out what your AI coding setup costs you, and fix it

```bash
npx ctxmedic checkup
```

ctxmedic checks the instruction files, skills and MCP servers your AI coding tool
loads, reads your local session logs, and tells you what wastes tokens and how to
fix it. It needs Node 20 or later. There is no account and no telemetry.

![A ctxmedic checkup finds problems, one treatment merges duplicated instruction files, and the Health Score goes up](assets/checkup.gif)

## What it finds

**Tokens you pay for on every request**

- [A CLAUDE.md that is too long](rules/WARN_CONTEXT_BLOAT.md)
- [MCP servers nobody calls](rules/FIN_UNUSED_MCP.md)
- [Skills nobody uses](rules/FIN_UNUSED_SKILL.md)
- [Rules your linter already enforces](rules/WARN_TOOLCHAIN_OVERLAP.md)

**Sessions that cost more than they should**

- [Long sessions without /compact or /clear](rules/FIN_CONTEXT_SNOWBALL.md)
- [A low prompt cache hit ratio](rules/FIN_CACHE_MISS.md)
- [Long command output](rules/FIN_LARGE_OUTPUT.md)
- [Expensive models on one-shot tasks](rules/FIN_MODEL_OVERKILL.md)

**Configs that do not work as you think**

- [API keys in plain text](rules/CRIT_SECRET_LEAK.md)
- [Paths and scripts that no longer exist](rules/WARN_STALE_REFERENCE.md)
- [Copies of one file for several tools](rules/WARN_DUPLICATE_RULES.md)
- [Skills that never load](rules/ERR_INVALID_SKILL.md)

[See all 31 rules](rules/README.md)

## Supported tools

Claude Code, Cursor, Windsurf, Codex CLI, OpenCode, GitHub Copilot and Cline.
Token costs come from Claude Code and Codex CLI logs.

## What happens to your files

A checkup does not change your configs. When you approve a fix, ctxmedic backs up
the originals first, and `ctxmedic restore` undoes it. Nothing is uploaded unless
you ask for an AI review with `consult --ai`.
[What ctxmedic reads and writes](https://github.com/ponomarenko/ctxmedic#what-ctxmedic-reads-and-writes)

ctxmedic is free to use at work and in CI under
[FSL-1.1-MIT](https://github.com/ponomarenko/ctxmedic/blob/main/LICENSE).
