---
description: "After compaction an agent reads the same files again, and you pay for them twice. How to keep what the summary loses."
---

# Files read again after compaction (`FIN_COMPACTION_REREAD`)

Keep what compaction loses: files read again after it.

| Property | Value |
|---|---|
| Diagnosis | Retrograde Amnesia |
| Type | `suggestion` |
| Default severity | info; warning from $1/month |
| Auto-fix | no |
| Data source | session logs |

## Why

When a session grows too long, the harness compacts it: the conversation is replaced with a summary. The summary rarely keeps file contents, and often not even the list of files the agent read or edited. So the agent reads the same files again, and pays for them a second time: a cache write of each file, then cache reads on every later step until the next compaction.

## What it checks

ctxmedic reads your local session logs and finds compactions:

- **Claude Code:** the `compact_boundary` system line and the summary line (`isCompactSummary`).
- **Codex:** the `compacted` line.

Reads are followed as in [`FIN_REPEATED_READ`](FIN_REPEATED_READ.md): Claude Code's `Read` tool, and Codex's reads through the shell (`cat`, `nl -ba`, `head`/`tail`, `sed -n`).

A read is a **re-read** when:

- it is the first read of a file after a compaction (any range);
- the file was read before that compaction, also several compactions back;
- the file did not change since. Changes are Claude Code's `Edit`, `MultiEdit`, `Write` and `NotebookEdit`, and Codex's `apply_patch`. A read after a change is new information.

Only the first read after a compaction counts. A second read of the same unchanged range is a repeat and belongs to `FIN_REPEATED_READ`, so nothing is counted twice.

For each re-read, the detector counts the tokens of its result and those tokens times the steps they stay in context, until the next compaction or the end of the session. It estimates the cost as one cache write plus cache reads for those steps, at the session's model price, scaled to a month. One finding sums all sessions in the period. It lists the five most re-read files, project-relative where possible.

The savings are an upper bound. Some re-reads are needed even with a good summary. The number shows what compaction costs in lost context, and how much a shorter session or a better summary can save.

## Privacy

Only aggregates per file are kept in the parse cache. That means the path (secrets redacted), the number of re-reads, and token counts. No tool input or output reaches the parse cache in `~/.ctxmedic`.

## Known limits

- A change made through the shell (`sed -i`, a formatter, `git checkout`) is not seen. The next read then counts as a re-read although the file changed.
- A file the summary did keep, read again only to check a detail, counts as a re-read.

## Example

```
FIN_COMPACTION_REREAD  9 file(s) read again after compaction in 2 session(s) put 27,400 tokens back into context
  Files: src/api/client.ts, src/db/schema.ts
```

How to fix it:
- keep sessions short enough that they do not compact: one task per session;
- start a new session from a hand-off note (the files touched and what was decided) instead of compacting;
- when you compact, tell the summary what to keep, for example `/compact keep the list of files read and edited and their key facts`.

## Options

| Option | Type | Default | Meaning |
|---|---|---|---|
| `minRereads` | integer | `1` | Report only when the period has at least this many re-reads. |

```json
{ "rules": { "FIN_COMPACTION_REREAD": ["on", { "minRereads": 10 }] } }
```

## How to disable

```json
{ "rules": { "FIN_COMPACTION_REREAD": "off" } }
```

See [Configuring rules](README.md#configuring-rules) for levels, options and `ignores`.
