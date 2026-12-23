---
description: "An agent that reads a 2,000-line file to check three lines pays for all of it on every later step. How to get narrow reads."
---

# Whole-file reads that waste tokens (`FIN_LARGE_READ`)

Read the lines you need, not whole large files.

| Property | Value |
|---|---|
| Diagnosis | Gluttony |
| Type | `suggestion` |
| Default severity | info; warning from $1/month |
| Auto-fix | no |
| Data source | session logs |

## Why

An agent reads a 2,000-line file to check three lines. The whole file goes into the prompt cache once and then is read back on every later step, until compaction or the end of the session. A narrow read would have cost a fraction of that.

## What it checks

ctxmedic reads your local session logs: Claude Code's `Read` tool, and Codex reads through the shell (`cat`, `sed -n`, `nl -ba`, `head`). For every first read of a file of `minTokens` or more (default 5,000), it counts the steps the result stays in context, until the next compaction or the session end.

The saving is what a narrow read would not have brought in: the tokens above `keepTokens` (default 1,000, about 100 lines). It is priced as:

- one cache write at the session's cache-write rate;
- plus one cache read for every step the result stays in context.

Claude Code writes to the cache at the 5-minute rate (1.25× input) or the 1-hour rate (2× input). ctxmedic takes the share of 1-hour writes from the session's own usage.

The finding sums all large reads. It lists up to 5 files, costliest first.

Other rules already cover some reads:

- a second read of the same unchanged range: [`FIN_REPEATED_READ`](FIN_REPEATED_READ.md);
- a read after compaction of a file read before it: [`FIN_COMPACTION_REREAD`](FIN_COMPACTION_REREAD.md);
- a large shell output that is not a file read: [`FIN_LARGE_OUTPUT`](FIN_LARGE_OUTPUT.md).

## Privacy

Only sizes are kept in the parse cache: per session, the path (secrets redacted), the token count and the steps in context of the 20 largest reads of 1,000 tokens or more. File content never is.

## Known limits

- Some large reads are needed: a file the agent goes on to rewrite. The savings are an upper bound.
- A read with a line range counts too if the range itself is large.
- Codex reads are recognized only for simple shell reads (same limits as `FIN_REPEATED_READ`).

## Example

```
FIN_LARGE_READ  4 file read(s) of 5,000+ tokens in 2 session(s) stayed in the prompt cache for 812,400 token-steps beyond a 1,000-token read (costliest: src/api/routes.ts)
```

How to fix it:
- search first (`grep -n`, a symbol search);
- then read a line range: `offset` and `limit`, or `sed -n '120,180p'`.

## Options

| Option | Type | Default | Meaning |
|---|---|---|---|
| `minTokens` | integer ≥ 1,000 | `5000` | Smallest read that is reported. |
| `keepTokens` | integer ≥ 0, below `minTokens` | `1000` | What a narrow read would keep; the saving is the part above it. |

```json
{ "rules": { "FIN_LARGE_READ": ["on", { "minTokens": 10000 }] } }
```

## How to disable

```json
{ "rules": { "FIN_LARGE_READ": "off" } }
```

See [Configuring rules](README.md#configuring-rules) for levels, options and `ignores`.
