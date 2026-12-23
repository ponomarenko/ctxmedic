---
description: "A page fetched twice in one session is paid for twice and stays in context. How to find repeated fetches and avoid them."
---

# Agent fetches the same URL twice (`FIN_REPEATED_FETCH`)

Do not fetch the same URL twice in one session.

| Property | Value |
|---|---|
| Diagnosis | Echolalia |
| Type | `suggestion` |
| Default severity | info; warning from $1/month |
| Auto-fix | no |
| Data source | session logs |

## Why

Agents fetch a documentation page, move on, then fetch it again to look up one more detail. The page is already in context, and the second copy is paid for again and stays there for the rest of the session.

## What it checks

ctxmedic reads your local session logs (Claude Code's `WebFetch` tool, pages opened by Codex web search) and counts the fetches of each URL per session. Two URLs are the same page when they match after normalizing:

- host case, the default port and the fragment (`#section`) are ignored;
- a trailing `/` is dropped;
- `http` and `https` are the same page.

The query stays: `?v=2` can be another page.

A fetch is a repeat when the same page was fetched earlier in the session and is still in context. These are not repeats:

- a retry after a failed fetch;
- a fetch after compaction: the summary dropped the earlier copy.

The finding counts the repeats, the URLs they hit and the tokens they put into context again. The cost is estimated like [`FIN_REPEATED_READ`](FIN_REPEATED_READ.md): a cache write of the repeated result, plus cache reads on every later step until compaction or the session ends.

## Privacy

Only aggregates per URL are kept in the parse cache: the URL with its query values replaced by `?…` (secrets redacted, cut at 200 characters), fetch and repeat counts, and token counts. Page content never is.

## Known limits

- Codex logs which page web search opened, not what it returned. Codex repeats are counted, but their tokens and cost are 0.
- Claude Code's `WebFetch` takes a prompt along with the URL. A second fetch with another question returns a different answer and is still reported: one fetch that asks everything is cheaper.
- `curl` and `wget` in the shell are commands, covered by [`FIN_REPEATED_COMMAND`](FIN_REPEATED_COMMAND.md).
- URLs that differ only in their query are grouped as one URL across sessions, because the query values are not stored.

## Example

```
FIN_REPEATED_FETCH  3 repeated fetch(es) of 2 URL(s) in 2 session(s) put 4,120 tokens into context again (most: https://docs.example.com/guide, 2 repeat(s))
```

How to fix it:
- ask everything you need from a page in one fetch;
- or save the page to a file the agent can read in parts.

## Options

| Option | Type | Default | Meaning |
|---|---|---|---|
| `minRepeats` | integer | `1` | Fewest repeats, over all sessions, that are reported. |

```json
{ "rules": { "FIN_REPEATED_FETCH": ["on", { "minRepeats": 3 }] } }
```

## How to disable

```json
{ "rules": { "FIN_REPEATED_FETCH": "off" } }
```

See [Configuring rules](README.md#configuring-rules) for levels, options and `ignores`.
