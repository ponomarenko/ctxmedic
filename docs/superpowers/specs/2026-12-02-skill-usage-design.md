# Skill usage from session logs: design

Date: 2026-12-02. Part B of the ideas taken from Uber's "How Uber Evals 1 Million Agent Skill
Invocations a Month" (2026-11-23). Parts C (#155) and A (#157) are the static skill checks.

## Intent

Tell the user **which skills to rewrite**, from what they actually cost in real sessions, and which
installed skills are dead weight. The user picked a rule with a prescription over a cost table: a
number without a verdict does not say what to do.

## Goals

- `FIN_COSTLY_SKILL`: a skill whose mean cost per invocation is far above the user's other skills.
- `FIN_UNUSED_SKILL`: an installed skill never invoked in the period; its name and description are paid
  in every session.
- `FIN_REPEATED_SKILL` (closes #75): the same skill body loaded more than once in one session.
- One parser change feeds all three: skill loads per session, with the cost window of each.

## Non-goals

- A cost table in the report or UI (possible later from the same aggregates).
- A/B comparison of skill versions, evals, LLM judging.
- Plugin and marketplace skills outside the scanned skill paths for `FIN_UNUSED_SKILL` (ctxmedic does not
  scan them; they can still be costly or repeated, since those come from logs only).
- Codex skill paths in the harness profile. Only the claude-code profile lists skill paths, so
  `FIN_UNUSED_SKILL` is Claude Code only for now; adding Codex skill paths changes every skill rule and is a
  separate issue. The Codex fixture covers `FIN_COSTLY_SKILL` and `FIN_REPEATED_SKILL`.
- Linking a costly-skill finding to the static findings of the same skill. Detectors and cards see only
  their own finding; passing findings across would change core/finops contracts. The card names
  `INFO_SKILL_STRUCTURE` and `WARN_SKILL_BUDGET` as the rules to check for that file.
- Fixing the same project-scope flaw in `FIN_UNUSED_MCP` (follow-up issue).

## Anti-goals

- Flagging a skill as costly on one or two noisy calls.
- Keeping prompt text, skill bodies or tool output in the parse cache (ADR-037: aggregates only).
- Double-reporting: a read of `SKILL.md` is a skill load, so `SkillTracker` owns it and `ReadTracker`
  skips it (see "Ownership of SKILL.md reads").
- Flagging what the user cannot avoid: a body the harness puts back after compaction is not a repeat.

## What the logs hold (checked on 264 Claude Code and 20 Codex sessions on the author's machine)

- **Claude Code.** A load through the tool is an assistant `tool_use` with `name: "Skill"` and
  `input.skill` (`"name"` or `"plugin:name"`). Its `tool_result` says "Launching skill: …"; the body follows
  as a `user` line with `isMeta: true`, a `sourceToolUseID`, and text starting "Base directory for this
  skill: <dir>". A slash command is a `user` line with `<command-name>/name</command-name>`, also followed by
  the body. Claude Code itself skips a reload within the context ("Skill /x is already loaded above;
  instructions unchanged"), but bodies injected 2-4 times in one session were found too (after compaction,
  or through slash commands).
- **Codex.** No skill tool: the agent reads the `SKILL.md` listed in its system prompt through the shell
  (`cat`, `sed -n`) or `skills.read`. A load = a read whose path ends in `/SKILL.md`; the skill name is the
  parent folder.
- Every step has `usage`, so per-step cost is known (`costOf` in `pricing.ts`).
- Sample size on this machine: 43 Skill tool calls. Thresholds must not depend on large samples.

## Approaches considered

1. Cost table only (report + UI). Simplest, no false positives, but no verdict and no Health Score
   effect.
2. **Rule with a relative threshold (picked).** Compare each skill with the median of the user's own
   skills; the card says how to rewrite it. Window noise is damped by the ratio and a minimum call count.
3. Rule and table together. Most complete; the table can follow once the rule computes the numbers.

## Design

### Parser (`packages/finops/src/parsers.ts`)

New tracker `SkillTracker` (`packages/finops/src/skills.ts`), fed by both parsers like `ReadTracker`,
`CommandTracker`, `OutputTracker` (ADR-037 pattern). New aggregate on `SessionStats`:

```ts
skills: { name: string; loads: number; bodyTokens: number; windowsUsd: number[] }[]
```

- `name`: the skill name without the `plugin:` prefix kept separately? Builder's call; matching to scanned
  skills uses the bare name (frontmatter `name`, else folder name).
- `cwd`: new `SessionStats.cwd` from the log (Claude: `cwd` on lines; Codex: `session_meta.payload.cwd`).
- `loads`: bodies actually injected (Claude: `isMeta` lines with "Base directory for this skill", tied to
  the call by `sourceToolUseID`, or a slash command's body; "already loaded above" does not count. Codex:
  successful `SKILL.md` reads).
- `bodyTokens`: tokens of the largest injected body (count, then drop the text).
- `windowsUsd`: one entry per invocation that injected a body ("already loaded above" adds none): the cost of the steps from the step that made the call through
  the last step before the next real user prompt (a `user` line that is neither a `tool_result` nor
  `isMeta`), or the session end. In Codex the turn boundary is the next `user_message` / turn start.
  This is a window, not a pure skill cost: it includes other work in that turn (Uber measures it the same
  way).
- The Claude parser prices steps at the end from a `Map`; the tracker needs the step index at call time
  and the per-step cost list at finish (`steps.size` is already passed to the other trackers).
- Compaction: loads are counted per compaction epoch (the `ContextWindow` pattern of ADR-039). A body
  injected again after compaction is not a repeat for `FIN_REPEATED_SKILL`; it still adds a window for
  `FIN_COSTLY_SKILL` if it was a new invocation.
- Cap 30 skills per session. Bump the parse-cache version.

### Ownership of SKILL.md reads

A `Read` (Claude Code) or shell read (Codex, via `shellRead`) of a path ending in `/SKILL.md` goes to
`SkillTracker` as a load of the parent folder's skill, and `ReadTracker` skips it, so
`FIN_REPEATED_READ` no longer reports it. A partial read (`sed -n 1,80p`) counts as a load
(`shortcut:` partial reads cost less than a full body; upgrade if fixtures show inflated costs). Existing
repeated-read fixtures that include a `SKILL.md` must be updated; say so in the ADR.

### Rules

Contracts in `packages/core/src/rules/finopsMeta.ts`, checks in `packages/finops/src/detectors.ts`, card
in `packages/clinical/src/i18n.ts`, page in `docs/rules/`, fixture logs for Claude Code and Codex.

**`FIN_COSTLY_SKILL`**: options `ratio` (default 3), `minCalls` (default 3), `minSkills` (default 3).
- Pool windows per skill name over all sessions of the period. Skills with at least `minCalls` windows
  qualify; with fewer than `minSkills` qualifying skills, report nothing (no fair median).
- Report a skill whose mean window cost is at least `ratio` × the median of qualifying skills' means.
- `monthlySavingsUsd`: (mean − median) × calls, scaled to 30 days. An estimate; the card says so.
- Card action: if the same skill has `INFO_SKILL_STRUCTURE` or `WARN_SKILL_BUDGET` findings in this
  checkup, point at them; otherwise the general fixes: move deterministic steps into a script that
  returns only the result, hand heavy work to a cheaper subagent that returns a short summary, load
  details from reference files on demand.

**`FIN_UNUSED_SKILL`**: no options beyond level.
- For each scanned skill (`role: "skill"`) and each harness that loads it, with at least one session of
  that harness in the period: zero loads and zero slash invocations of its name → finding.
- Sessions that count: for a project skill, sessions whose `cwd` is the scanned root or inside it; for
  a global skill, all sessions of the harness. Savings use the steps of those sessions only.
- One finding per harness listing the idle skills, like `FIN_UNUSED_MCP`.
- `monthlySavingsUsd`: name + description tokens × steps × cache-read price of the dominant model,
  scaled to 30 days (same formula as `FIN_UNUSED_MCP`).

**`FIN_REPEATED_SKILL`** (#75): option `minLoads` (default 2).
- Per session, a skill whose body was injected `minLoads` or more times; avoidable loads = loads − 1.
- Cost like `FIN_REPEATED_READ`: each extra load is a cache write of `bodyTokens` plus cache reads for
  the remaining steps.
- Prescription: a short summary at the top of the skill, so a reload costs little; fewer reloads.

### Records

ADR-043 for the window measure, relative threshold and the overlap rule with `FIN_REPEATED_READ`.
ROADMAP v0.6: tick #75, add the two new detectors.

## Decided by the user

- Purpose: find which skills to rewrite.
- A rule (approach 2), not a table.

## My calls (correct them if wrong)

- Window ends at the next real user prompt.
- `ratio` 3, `minCalls` 3, `minSkills` 3.
- Unused and repeated skills ship in the same PR as the costly-skill rule, since they share the parser.
- Build after #155 and #157 merge (base `main`), so the rule names they add exist.
- `SKILL.md` reads belong to `SkillTracker`, partial reads included; reloads after compaction do not count;
  "already loaded" calls add no window; project skills are judged on that project's sessions only;
  `FIN_UNUSED_SKILL` is Claude Code only.

## Left to the builder

- Tracker internals, how the skill name is normalized for matching, fixture contents.
- Whether `FIN_UNUSED_SKILL` also counts a slash invocation found only in `<command-name>`.
- How `cwd` paths compare (realpath, case) and the exact Codex turn boundary.
