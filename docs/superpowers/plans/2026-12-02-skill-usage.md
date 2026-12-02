# Skill usage from session logs Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Three session-log rules that tell the user which skills to rewrite (`FIN_COSTLY_SKILL`), which installed skills are dead weight (`FIN_UNUSED_SKILL`) and which skills load twice (`FIN_REPEATED_SKILL`, closes #75).

**Architecture:** A new `SkillTracker` in `packages/finops`, fed by the Claude Code and Codex parsers like `ReadTracker`, keeps per-session aggregates (`SessionStats.skills`, `SessionStats.cwd`). Three detectors in `detectors.ts` read them; contracts live in core `finopsMeta.ts`, cards in clinical `i18n.ts`.

**Tech Stack:** TypeScript, Node 20+, Zod, vitest, pnpm workspaces.

**Spec:** `docs/superpowers/specs/2026-12-02-skill-usage-design.md`

## Global Constraints

- Start after #155 and #157 merge; branch `feat/skill-usage` from `main`. One issue per rule is not needed: one PR, `Closes #75` plus a new issue for the two other rules.
- Contracts first: rule ids in `BuiltinRuleId` (`packages/core/src/schema.ts`) and options in `FinOptions` (`packages/core/src/rules/finopsMeta.ts`) before detector code.
- Aggregates only (ADR-037): no skill body, prompt text or tool output in `SessionStats`; a test reads the cache file to prove it.
- Bump the parse-cache version in `packages/finops/src/cache.ts` from `v: 7` to `v: 8`.
- No network, no native dependencies, English only, user-facing text in `packages/clinical/src/i18n.ts` (`en`).
- Every new rule: card in `i18n.ts`, page in `docs/rules/<ID>.md`, row in `docs/rules/README.md`, fixture test; regenerate `packages/cli/schema.json` with `pnpm vitest run packages/core/test/config.test.ts -u`.
- Defaults: `FIN_COSTLY_SKILL` `ratio: 3`, `minCalls: 3`, `minSkills: 3`; `FIN_REPEATED_SKILL` `minLoads: 2`.
- Known limits get a `shortcut: <limit>, <when to upgrade>` comment.

## Review Focus

1. A Claude skill invoked as `plugin:name` must match a scanned skill whose frontmatter `name` (or folder) is `name`, or `FIN_UNUSED_SKILL` reports a used skill as unused. Test in Task 5.
2. A skill invoked in the last turn of a session (no later user prompt) gets a window that ends at the session's last step, not an empty one. Test in Task 2.
3. A Codex `cat skills/x/SKILL.md` with a relative path and `workdir` resolves to skill `x`. Test in Task 3.
4. A Skill call answered with "already loaded above" adds no load and no window. Test in Task 2.
5. A project skill in a project with no sessions of its own is not reported unused because of sessions from other projects. Test in Task 5.

---

### Task 1: SkillTracker

**Files:**
- Create: `packages/finops/src/skills.ts`
- Modify: `packages/finops/src/index.ts` (add `export * from "./skills.js";`)
- Test: `packages/finops/test/skills.test.ts`

**Interfaces:**
- Consumes: `ContextWindow`, `Copy` from `packages/finops/src/window.ts`; `countTokens` from `@ctxmedic/core`.
- Produces:
  ```ts
  export interface SkillUse {
    name: string;            // bare name, "plugin:" prefix removed
    loads: number;           // bodies injected
    repeats: number;         // loads beyond the first within one compaction epoch
    bodyTokens: number;      // largest body seen
    wastedTokens: number;    // bodyTokens × repeats
    carriedTokens: number;   // token-steps the repeated copies stay in context (ContextWindow.stays)
    windowsUsd: number[];    // one per invocation that injected a body
  }
  export const MAX_SKILLS_PER_SESSION = 30;
  export const skillName = (raw: string): string; // "superpowers:brainstorming" -> "brainstorming"; ".../x/SKILL.md" -> "x"
  export class SkillTracker {
    call(id: string, raw: string, step: number): void;      // an invocation made at step index `step`
    body(id: string, text: string, step: number): void;     // the body for invocation `id` arrived
    prompt(step: number): void;                             // a real user prompt: ends open windows before `step`
    compacted(step: number): void;
    finish(stepCostsUsd: number[]): SkillUse[];             // sorted by loads desc, capped
  }
  ```

- [ ] **Step 1: Write the failing tests** in `skills.test.ts`:
  - `skillName`: `"superpowers:brainstorming"` → `"brainstorming"`, `"/a/.claude/skills/deploy/SKILL.md"` → `"deploy"`, `"deploy"` → `"deploy"`.
  - one call at step 1, body at step 1, prompt at step 4, `finish([1, 2, 3, 4, 5])` → `[{ name: "deploy", loads: 1, repeats: 0, windowsUsd: [9] }]` (steps 1..3: 2+3+4).
  - call with no body (already loaded) → `loads: 0`, `windowsUsd: []`.
  - call at step 3, no prompt after, `finish([1,1,1,1,1])` → `windowsUsd: [2]` (steps 3..4).
  - two loads of the same skill in one epoch → `repeats: 1`, `wastedTokens` = body tokens, `carriedTokens` > 0; with `compacted(2)` between them → `repeats: 0`, `windowsUsd.length === 2`.
- [ ] **Step 2: Run** `pnpm vitest run packages/finops/test/skills.test.ts`. Expected: FAIL, module not found.
- [ ] **Step 3: Implement** `skills.ts`. Window of an invocation = sum of `stepCostsUsd[from .. to-1]`, `from` = the call's step, `to` = first `prompt` step greater than `from`, else `stepCostsUsd.length`. Count body tokens with `countTokens`, then drop the text.
- [ ] **Step 4: Run** the test. Expected: PASS.
- [ ] **Step 5: Commit** `feat(finops): SkillTracker for skill loads and cost windows`.

### Task 2: Claude Code parser

**Files:**
- Modify: `packages/finops/src/parsers.ts` (`SessionStats`, `blank`, `parseClaude`), `packages/finops/src/cache.ts` (`v: 8`)
- Test: `packages/finops/test/skills.test.ts`

**Interfaces:**
- Consumes: `SkillTracker`, `SkillUse`, `skillName` (Task 1).
- Produces: `SessionStats.skills: SkillUse[]` and `SessionStats.cwd?: string`, filled by `parseClaude` and (Task 3) `parseCodex`.

- [ ] **Step 1: Write failing tests** with recorded-log helpers in the style of `outputs.test.ts`:
  - Skill tool call (`tool_use` `name: "Skill"`, `input.skill: "superpowers:deploy"`), `tool_result` "Launching skill: superpowers:deploy", `user` line `isMeta: true` with `sourceToolUseID` and text "Base directory for this skill: /x/deploy\n…BODY-MARKER…", two more assistant steps, then a real user prompt → `skills[0]` has `name: "deploy"`, `loads: 1`, one window equal to the cost of the call step and the two after it.
  - Same call answered "Skill /superpowers:deploy is already loaded above; instructions unchanged." with no body → `loads: 0`, `windowsUsd: []`.
  - Call in the last turn, no later prompt → window runs to the last step.
  - Slash command: user line with `<command-name>/deploy</command-name>`, then an `isMeta` body line without `sourceToolUseID` → `loads: 1`.
  - `Read` of `/p/.claude/skills/deploy/SKILL.md` twice → counted in `skills` (`loads: 2`, `repeats: 1`) and absent from `reads`.
  - `cwd` taken from the log lines' `cwd` field.
  - The cache file written by `cachedParse` contains no `BODY-MARKER`.
- [ ] **Step 2: Run** the tests. Expected: FAIL.
- [ ] **Step 3: Implement** in `parseClaude`: a real prompt is a `user` line that is not `isMeta` and has no `tool_result`; `Read` of a path ending `/SKILL.md` goes to `SkillTracker` (call + body on result), not `ReadTracker`; per-step costs come from the `steps` map in insertion order via `costOf`. Bump cache `v` to 8.
- [ ] **Step 4: Run** `pnpm vitest run packages/finops`. Expected: PASS, including existing `reads.test.ts`.
- [ ] **Step 5: Commit** `feat(finops): Claude Code parser records skill loads and windows`.

### Task 3: Codex parser

**Files:**
- Modify: `packages/finops/src/parsers.ts` (`parseCodex`, `codexTools`)
- Test: `packages/finops/test/skills.test.ts`

**Interfaces:**
- Consumes: `SkillTracker`, `shellRead` (`reads.ts`).
- Produces: `SessionStats.skills`, `SessionStats.cwd` for Codex sessions.

- [ ] **Step 1: Write failing tests:** `exec_command` `cat skills/deploy/SKILL.md` with `workdir: "/p"` and its output → `skills[0].name === "deploy"`, `loads: 1`; the same read twice in one epoch → `repeats: 1` and nothing in `reads`; `cwd` from `session_meta.payload.cwd`; a later user message ends the window.
- [ ] **Step 2: Run** the tests. Expected: FAIL.
- [ ] **Step 3: Implement:** in `codexTools`, a `shellRead` whose path ends `/SKILL.md` goes to `SkillTracker`; a user-message event is `prompt(step)`; per-step costs are collected where `addStep` is called.
- [ ] **Step 4: Run** `pnpm vitest run packages/finops`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(finops): Codex parser records SKILL.md loads`.

### Task 4: FIN_REPEATED_SKILL

**Files:**
- Modify: `packages/core/src/schema.ts`, `packages/core/src/rules/finopsMeta.ts`, `packages/finops/src/detectors.ts` (add to `detectors`), `packages/clinical/src/i18n.ts`, `docs/rules/README.md`, `packages/cli/schema.json`
- Create: `docs/rules/FIN_REPEATED_SKILL.md`
- Test: `packages/finops/test/skills.test.ts`

**Interfaces:**
- Consumes: `SessionStats.skills` (Tasks 2-3).
- Produces: `export const repeatedSkill: Detector<"FIN_REPEATED_SKILL">`; options `{ minLoads: number }` (int, min 2, default 2); description "Do not load the same skill twice in one session".

- [ ] **Step 1: Write failing tests:** one session with a skill loaded 3 times in one epoch → one finding, `data.repeats === 2`, `data.worstSkill === "deploy"`, `monthlySavingsUsd > 0`; loads split by a compaction → no finding; `minLoads: 4` → no finding.
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement** like `repeatedRead`: one finding for the period; cost = `(wastedTokens × cacheWrite + carriedTokens × cacheRead) / 1e6` at the session's model price; `data: { repeats, skills, sessions, wastedTokens, carriedTokens, worstSkill, worstRepeats, days }`. Card: prognosis about the body paid again; action "put a short summary at the top of the skill, and avoid reloading it in loops". Docs page in the shape of `FIN_REPEATED_READ.md`.
- [ ] **Step 4: Run** `pnpm vitest run packages/finops packages/core/test/config.test.ts -u` then `pnpm typecheck`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(finops): FIN_REPEATED_SKILL flags skills loaded twice in one session`.

### Task 5: FIN_UNUSED_SKILL

**Files:** same set as Task 4, plus `docs/rules/FIN_UNUSED_SKILL.md`.

**Interfaces:**
- Consumes: `SessionStats.skills`, `SessionStats.cwd`, `DetectorInput.files` (`role: "skill"`), `parseFrontmatter` from `@ctxmedic/core`.
- Produces: `export const unusedSkill: Detector<"FIN_UNUSED_SKILL">`; options `{}`; description "Remove skills that are never used".

- [ ] **Step 1: Write failing tests** (scanned files built like `finops.test.ts` does for MCP):
  - project skill `deploy` with Claude sessions under the root that never load it → one finding, `data.skills === "deploy"`, `data.harness === "claude-code"`, `monthlySavingsUsd > 0`.
  - a session loads `superpowers:deploy` → no finding (Review Focus 1).
  - the only sessions have `cwd` outside the root → no finding for a project skill; a global skill is still judged on them (Review Focus 5).
  - no sessions of the harness → no finding.
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement** like `unusedMcp`: one finding per harness listing idle skills; savings = name + description tokens × steps of the counted sessions × cache-read price of the dominant model, scaled to 30 days. Project skills count sessions whose `cwd` is the root or inside it; global skills count all sessions of the harness.
- [ ] **Step 4: Run** tests, schema snapshot, typecheck. Expected: PASS.
- [ ] **Step 5: Commit** `feat(finops): FIN_UNUSED_SKILL flags installed skills never used`.

### Task 6: FIN_COSTLY_SKILL

**Files:** same set as Task 4, plus `docs/rules/FIN_COSTLY_SKILL.md`.

**Interfaces:**
- Consumes: `SessionStats.skills[].windowsUsd`.
- Produces: `export const costlySkill: Detector<"FIN_COSTLY_SKILL">`; options `{ ratio: number (>1, default 3), minCalls: int (min 2, default 3), minSkills: int (min 2, default 3) }`; description "Rewrite skills that cost far more per use than the others".

- [ ] **Step 1: Write failing tests:** four skills with 3 windows each, means $0.10, $0.12, $0.11, $0.50 → one finding for the $0.50 skill, `data.ratio ≥ 3`, `data.calls === 3`; same with only 2 qualifying skills → none; a skill with 2 windows does not qualify; `ratio: 6` → none.
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement:** pool windows per name over all sessions; median of qualifying means; report means ≥ `ratio` × median. `monthlySavingsUsd` = (mean − median) × calls scaled to 30 days. `files`: the scanned `SKILL.md` of that name if any, else `[]`. Card action names `INFO_SKILL_STRUCTURE` and `WARN_SKILL_BUDGET` for that file, and the fixes: deterministic steps into a script that returns only the result, heavy work to a cheaper subagent with a short summary, details in reference files. The card says the savings are an estimate.
- [ ] **Step 4: Run** tests, schema snapshot, typecheck. Expected: PASS.
- [ ] **Step 5: Commit** `feat(finops): FIN_COSTLY_SKILL flags skills far above the others in cost per use`.

### Task 7: Records and end-to-end check

**Files:**
- Modify: `docs/ADR.md` (ADR-043), `ROADMAP.md` (tick #75, add the two rules under v0.6), `docs/rules/FIN_REPEATED_READ.md` (SKILL.md reads now belong to `FIN_REPEATED_SKILL`)

- [ ] **Step 1: Write ADR-043:** cost window to the next user prompt, relative threshold and why, `SKILL.md` read ownership, compaction reloads not counted, project skills judged on their project's sessions, Claude-only `FIN_UNUSED_SKILL`.
- [ ] **Step 2: Run** `pnpm typecheck && pnpm test && pnpm build`. Expected: all pass.
- [ ] **Step 3: Run** `node packages/cli/dist/index.js checkup .` on a machine with real logs. Expected: the three rules run without errors; any findings name real skills.
- [ ] **Step 4: Commit** `docs: ADR-043 skill usage from session logs`, open the PR with `Closes #75` and the new issue.
