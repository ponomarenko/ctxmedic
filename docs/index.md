---
layout: home
title: Find out what your AI coding setup costs you
description: Free local checkup for CLAUDE.md, AGENTS.md, Cursor rules, skills and MCP servers. Finds wasted tokens, stale rules and leaked keys, and fixes them.
hero:
  text: Find out what your AI coding setup costs you, and fix it
  tagline: One command, 100% local. No account, no telemetry.
  actions:
    - text: See what it finds
      link: /rules/
    - text: View on GitHub
      link: https://github.com/ponomarenko/ctxmedic
      theme: alt
features:
  - title: CLAUDE.md is too long
    details: Everything your tool loads at startup is sent with every request.
    link: /rules/WARN_CONTEXT_BLOAT
  - title: MCP servers nobody calls
    details: Each one adds its tool definitions to every request, used or not.
    link: /rules/FIN_UNUSED_MCP
  - title: Sessions that never end
    details: Without /compact or /clear, each step pays for the whole history again.
    link: /rules/FIN_CONTEXT_SNOWBALL
  - title: Copies that drift apart
    details: CLAUDE.md, AGENTS.md and .cursorrules start the same and end up different.
    link: /rules/WARN_DUPLICATE_RULES
  - title: Paths that no longer exist
    details: Files move and scripts get renamed, but the instructions still name the old ones.
    link: /rules/WARN_STALE_REFERENCE
  - title: API keys in plain text
    details: A key in an MCP config is one git add away from a public leak.
    link: /rules/CRIT_SECRET_LEAK
---

## See a checkup

ctxmedic checks the instruction files, skills and MCP servers your AI coding tool
loads, reads your local session logs, and tells you what wastes tokens and how to
fix it. It needs Node 20 or later.

<video controls muted playsinline preload="none" width="1160" height="620" poster="/checkup.png" src="/checkup.mp4" aria-label="Screen recording without sound: a checkup finds problems, one treatment merges duplicated instruction files, and the Health Score goes from 36 to 44"></video>

[See all 31 rules](rules/README.md)

## Supported tools

Claude Code, Cursor, Windsurf, Codex CLI, OpenCode, GitHub Copilot and Cline.
Token costs come from Claude Code and Codex CLI logs.

## What happens to your files

A checkup does not change your configs. When you approve a fix, ctxmedic backs up
the originals first, and `ctxmedic restore` undoes it. Nothing is uploaded unless
you ask for an AI review with `consult --ai`.
[What ctxmedic reads and writes](https://github.com/ponomarenko/ctxmedic#what-ctxmedic-reads-and-writes)
