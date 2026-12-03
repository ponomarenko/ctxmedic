# Roadmap

Milestones only. Each item is a GitHub issue with the full brief; the
[milestones page](https://github.com/ponomarenko/ctxmedic/milestones) shows progress.

## v0.1 Release

The first public version (built and merged in #1).

- [x] Publish v0.1.0 to npm and create the GitHub release (#2)
- [x] Inject the CLI version at build time (#3)

## v0.2 Accuracy & Safety

More precise numbers, undo for fixes, tests for every entry point.

- [x] `ctxmedic restore` to undo fixes from backups (#4)
- [x] Measure real MCP schema sizes (#5)
- [x] Flag and extend pricing for unknown models (#6)
- [x] History: compare only visits with the same scan options (#7)
- [x] Tests for the CLI and the local API server (#8)
- [x] `consult --ai`: streaming, timeout and refusal fallback (#9)
- [x] GitHub Action: ctxmedic CI gate (#12)
- [x] Complete `docs/SPEC.md` and reconcile it with the build (#14)

## v0.3 Web UI

- [x] Graph tab: automatic layout and legend (#10)
- [x] Live UI updates when config files change (#11)

## v0.4 Rule ecosystem

ESLint-style rules, step by step (ADR-020). The first step is done: config
file, levels, options, `ignores`, inline disables, rule `meta` and
[rule docs](docs/rules/README.md).

- [x] `FIN_*` detectors as `Rule` objects with `meta` and options (thresholds from config) (#99)
- [x] JSON Schema for `ctxmedic.config.json` (`$schema`, editor autocomplete), generated from Zod (#100)
- [x] `ctxmedic rules`: list rules with meta and the effective config (#101)
- [x] Line-level disables and a report of unused disable comments (#102)
- [x] Shareable configs: `extends` with built-in presets (`recommended`, `strict`) (#103)
- [x] Rule ids with namespaces (`plugin/RULE`): open `RuleId`, catalog cards and score weights for external rules (#104)
- [x] Plugins: load rules from npm packages, opt-in, with a privacy ADR (plugin code can reach the network) (#105)

## v0.5 Content diagnostics

Check what instruction files say, not only how big they are. Only deterministic
checks become rules; semantic judgment stays in `consult --ai`.

- [x] Stale references: file paths and commands in instruction text that no longer exist (#61)
- [x] Toolchain overlap: instructions that restate settings already enforced by ESLint, Prettier, Biome or EditorConfig (#62)
- [x] Duplicate instructions inside one file and across files loaded by the same harness (#63)
- [x] Off-stack instructions: rules for languages or frameworks the project does not use (#64)
- [x] Path-specific instructions written as global (suggest scoped rule files) (#65)
- [x] No-effect instructions ("write clean code"), info level (#66)
- [x] Token budget by section type (rules, examples, tables, decoration), with trimmable parts flagged (#67)
- [x] Skills: per-skill token budget and overlapping skill triggers (#68)
- [x] `consult --ai`: ask for contradictions and verbose phrasing, with suggested rewrites (#69)

## v0.6 Session waste

New `FIN_*` detectors that find avoidable token spend in session logs. ctxmedic
stays a read-only diagnosis; prescriptions name the runtime fix.

- [x] Repeated reads of the same unchanged file in one session (#70)
- [x] The same shell command run three or more times (#71)
- [x] Oversized tool output in context (test runners, installs, builds, linters) (#72)
- [x] Full-resolution images and screenshots (#73)
- [x] The same URL fetched more than once (#74)
- [x] The same skill loaded more than once per session (#75)
- [x] Skills never used, and skills far costlier per use than the others
- [x] Large reads carried in the prompt cache: cost of the cache write plus every later cache read until compaction (#76)
- [x] Re-reads after compaction (context lost to the summary) (#77)
- [x] Measure detector accuracy and savings on a corpus of real sessions and publish the numbers (#78)

## v0.7 Adoption & trust

- [x] `ctxmedic install <agent>`: add a skill or rule so the agent runs a checkup on request (#79)
- [x] `ctxmedic init`: healthy starter instruction files per harness (#80)
- [x] `ctxmedic explain <RULE>`: the rule card in the terminal (#81)
- [x] `ctxmedic capabilities`: what the build can do (network, writes), with the setting and code that enforce each; a test fails the build if a module can open a network connection (#82)
- [x] Security settings (secret masking, write limits) cannot be weakened by a checked-in config; the report names environment overrides (#83)
- [x] Status line: Health Score and session cost in the agent's status line (#84)
- [x] Terminal trend view of history: score and cost sparklines (#85)
- [x] Pre-commit hook recipe (#86)
- [x] Documented programmatic API (`checkup`, `examine`) in the published package (#87)

## Team Edition (commercial)

Design: [docs/team-edition.md](docs/team-edition.md) (ADR-057 to ADR-060). The
Community Edition gets the seams first; each is useful without a license.

- [ ] Design the Team / Enterprise edition (#13)
- [ ] CE seam: package presets, `extends` an npm package of JSON config
- [ ] CE seam: locked rules from presets (org locks through ADR-035)
- [ ] CE seam: `TeamReport` schema and `checkup --team-report <file>`
- [ ] CE seam: add-ons register capabilities
- [ ] Phase 1 (Team MVP): policy packs, CI policy gate, report upload, self-hosted dashboard
- [ ] Phase 2: reference sync, spend views; Phase 3 (Enterprise): SSO, audit, hosted

## How to work on an item

1. Start a fresh agent session and ask it to implement the issue (`gh issue view <n>`).
2. The agent reads `CLAUDE.md`, the issue and `docs/ADR.md`.
3. It opens a PR with `Closes #<n>` and records new decisions in `docs/ADR.md`.
4. Tick the box here when the PR is merged.
