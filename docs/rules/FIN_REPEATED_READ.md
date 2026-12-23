---
description: "Agents often read an unchanged file twice in one session. What the second copy costs and how to avoid it."
---

# Agent reads the same file again (`FIN_REPEATED_READ`)

Do not read the same unchanged file twice in one session.

| Property | Value |
|---|---|
| Diagnosis | Perseveration |
| Type | `suggestion` |
| Default severity | info; warning from $1/month |
| Auto-fix | no |
| Data source | session logs |

## Why

Agents often read a file, work for a while, and read it again although nothing changed. The second copy is new input: it is written to the prompt cache and then carried on every later step of the session, next to the first copy. On a long session, one repeated 3,000-token read can cost more than the request that caused it.

## What it checks

ctxmedic reads your local session logs (Claude Code and Codex) and follows every file read in a session:

- **Claude Code:** the `Read` tool, keyed by file and range (`offset`, `limit`).
- **Codex:** reads through the shell: `cat f`, `nl -ba f`, `head`/`tail`, `sed -n 'A,Bp' f`, and `nl -ba f | sed -n 'A,Bp'`. Each command is its own range.

A read is a **repeat** when the same file and range was read before in the session and nothing changed it since. These count as changes:

- **Claude Code:** `Edit`, `MultiEdit`, `Write` and `NotebookEdit`.
- **Codex:** `apply_patch`.

What is not a repeat:

- a read that failed;
- a different range of the same file;
- a read after compaction (the earlier copy left the context; that case is [`FIN_COMPACTION_REREAD`](FIN_COMPACTION_REREAD.md));
- a read of a `SKILL.md`: that is a skill load, reported by [`FIN_REPEATED_SKILL`](FIN_REPEATED_SKILL.md).

For each repeat, the detector counts the tokens of its result (wasted) and those tokens times the steps it stays in context, until the next compaction or the end of the session (carried). It estimates the cost as a cache write of the wasted tokens plus cache reads of the carried ones, at the session's model price, scaled to a month.

One finding sums all sessions in the period. It lists the five most repeated files, project-relative where possible.

## Privacy

Session logs contain whole file contents. The parser keeps only aggregates per file: the path (with secrets redacted), the number of reads and repeats, and token counts. No tool input or output reaches the parse cache in `~/.ctxmedic`.

## Known limits

- A change made through the shell (`sed -i`, a formatter, `git checkout`) is not seen. The next read then counts as a repeat although the file changed.
- Shell commands are split on whitespace, so paths with spaces are missed.

## Example

```
FIN_REPEATED_READ  14 repeated read(s) of unchanged files in 3 session(s) put 41,200 tokens into context again
  Files: src/api/client.ts, src/db/schema.ts
```

How to fix it:
- read a range (`offset`/`limit`) instead of the whole file;
- read the symbol you need;
- or enable a read cache in your harness, so an unchanged file comes back as a short "unchanged" note.

## Options

| Option | Type | Default | Meaning |
|---|---|---|---|
| `minRepeats` | integer | `1` | Report only when the period has at least this many repeats. |

```json
{ "rules": { "FIN_REPEATED_READ": ["on", { "minRepeats": 10 }] } }
```

## How to disable

```json
{ "rules": { "FIN_REPEATED_READ": "off" } }
```

See [Configuring rules](README.md#configuring-rules) for levels, options and `ignores`.
