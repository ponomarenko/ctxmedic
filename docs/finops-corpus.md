# Session-waste detectors on a real corpus

How often each `FIN_*` rule fires on real session logs, and what it estimates the fixes would save. The numbers back the default thresholds (#78).

## Run it on your own logs

```bash
CTXMEDIC_HOME=/path/to/corpus pnpm corpus          # Markdown tables
CTXMEDIC_HOME=/path/to/corpus pnpm corpus --json   # the same as JSON
```

`CTXMEDIC_HOME` is a folder laid out like a home directory: `.claude/projects/**/*.jsonl`, `.codex/sessions/**/rollout-*.jsonl`. Leave it out to use your own home.

The script runs locally. It makes no network calls and uploads nothing. It prints only counts and dollar estimates: no paths, commands, URLs or session content. The parse cache goes to `$CTXMEDIC_HOME/.ctxmedic/`.

What it reports, per rule:

- **Sessions hit:** the sessions the rule fires on when it runs on each session alone.
- **Estimated savings:** what the rule estimates over the whole corpus, scaled to 30 days.
- **Threshold sweep:** the same numbers with each numeric option at half and double its default, the others at default.

Some rules have no per-session numbers:

- `FIN_UNUSED_MCP` and `FIN_UNUSED_SKILL` compare logs with the project's config files, so they cannot run on logs alone.
- `FIN_MODEL_OVERKILL` and `FIN_COSTLY_SKILL` compare sessions with each other, so one session alone never fires them. They show savings for the corpus only.

## Results

Corpus: 290 sessions of one developer (Claude Code 270, Codex 20), 2026-10-31 to 2026-12-02 (32 days), measured 2026-12-03 with ctxmedic at the commit that adds this page.

Savings are given as a share of the corpus's spend (its monthly run rate), not in dollars: absolute spend says more about the person than about the rules.

| Rule | Sessions hit | Est. savings, share of spend |
|---|---|---|
| `FIN_CONTEXT_SNOWBALL` | 79 (27.2%) | 29.53% |
| `FIN_LARGE_OUTPUT` | 59 (20.3%) | 0.63% |
| `FIN_LARGE_READ` | 32 (11.0%) | 0.57% |
| `FIN_LARGE_IMAGE` | 15 (5.2%) | 0.11% |
| `FIN_REPEATED_READ` | 2 (0.7%) | 0.02% |
| `FIN_MODEL_OVERKILL` | corpus only | 0.00% |
| `FIN_COSTLY_SKILL` | corpus only | 0.00% |
| `FIN_CACHE_MISS` | 0 | 0.00% |
| `FIN_REPEATED_COMMAND` | 0 | 0.00% |
| `FIN_REPEATED_FETCH` | 0 | 0.00% |
| `FIN_COMPACTION_REREAD` | 0 | 0.00% |
| `FIN_REPEATED_SKILL` | 0 | 0.00% |
| `FIN_UNUSED_MCP`, `FIN_UNUSED_SKILL` | n/a (needs config files) | n/a |

Threshold sweep, for the rules that fire:

| Rule | Option (default) | Half | Default | Double |
|---|---|---|---|---|
| `FIN_CONTEXT_SNOWBALL` | `steps` (35) | 45.9% hit, 31.79% | 27.2%, 29.53% | 17.2%, 26.32% |
| `FIN_CONTEXT_SNOWBALL` | `heavySteps` (10) | 27.6%, 29.54% | 27.2%, 29.53% | 26.9%, 29.51% |
| `FIN_LARGE_OUTPUT` | `minTokens` (5,000) | 46.9%, 1.68% | 20.3%, 0.63% | 0.3%, 0.01% |
| `FIN_LARGE_OUTPUT` | `keepTokens` (1,000) | 20.3%, 0.69% | 20.3%, 0.63% | 20.3%, 0.51% |
| `FIN_LARGE_READ` | `minTokens` (5,000) | 17.2%, 0.69% | 11.0%, 0.57% | 6.9%, 0.39% |
| `FIN_LARGE_READ` | `keepTokens` (1,000) | 11.0%, 0.60% | 11.0%, 0.57% | 11.0%, 0.51% |
| `FIN_LARGE_IMAGE` | `minTokens` (1,000) | 9.7%, 0.15% | 5.2%, 0.11% | 0.0%, 0.00% |
| `FIN_LARGE_IMAGE` | `keepTokens` (400) | 5.2%, 0.13% | 5.2%, 0.11% | 5.2%, 0.06% |
| `FIN_REPEATED_COMMAND` | `minRuns` (3) | 1.4%, 0.00% | 0.0%, 0.00% | 0.0%, 0.00% |
| `FIN_MODEL_OVERKILL` | `maxSteps` (2) | corpus only, 0.00% | 0.00% | 0.23% |
| `FIN_COSTLY_SKILL` | `minCalls` (3) | corpus only, 1.22% | 0.00% | 0.00% |
| `FIN_COSTLY_SKILL` | `ratio` (3) | corpus only, 0.52% | 0.00% | 0.00% |

## What the numbers say

- **Long sessions are the one big cost.** `FIN_CONTEXT_SNOWBALL` fires in a quarter of the sessions and accounts for about 30% of spend. Its estimate is an upper bound: it prices every token above a healthy context as avoidable. Its options barely move the savings, because the cost sits in a few very long sessions.
- **Large outputs, reads and images are frequent but small,** under 1% of spend each. `FIN_LARGE_OUTPUT` has a cliff: at 5,000 tokens it fires in 20% of sessions, at 10,000 in 0.3%. The default sits at the useful end, and halving it doubles the hit rate for little extra saving. `FIN_LARGE_IMAGE` is similar: Claude Code caps screenshots at about 1,534 tokens, so a threshold of 2,000 can never fire.
- **The repeat rules rarely fire on this corpus.** `FIN_REPEATED_COMMAND`, `FIN_REPEATED_FETCH`, `FIN_COMPACTION_REREAD` and `FIN_REPEATED_SKILL` fire on no session at their defaults; `FIN_REPEATED_COMMAND` at `minRuns: 2` fires on 4 sessions with no measurable saving. This harness version already deduplicates or caches much of what they look for. They stay on, at info level, for harnesses and habits that do not.
- **The cross-session rules only fire at looser settings.** `FIN_COSTLY_SKILL` at `minCalls: 2` would report 1.22% of spend. With few skill calls per skill, that is too little evidence to flag a skill, so the default stays.

## Threshold decisions

No default changes from this run. Each default sits where the sweep shows a clear step, and one developer's 290 sessions are not enough to move a default that every user gets. Run the script on more corpora (other people, other harnesses) and update this page before changing one.

## Limits

- One developer, one machine, one month. Habits, harness versions and model mix shape every number here.
- Savings are the detectors' own estimates, which are upper bounds (each rule page says why), not measured savings.
- Rules that need config files are not measured.
