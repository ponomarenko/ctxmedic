# Team / Enterprise edition: design

Status: **proposed** (#13). Decisions are recorded as ADR-057 to ADR-060 in
[ADR.md](ADR.md), with the same status. They are accepted when this design review
closes. Code starts only after that.

## 1. Why a paid edition, and for whom

The Community Edition (CE) helps one developer keep their own AI setup healthy.
Teams have problems that one developer's checkup cannot solve:

| Team problem | What a team does today |
|---|---|
| Every repository has its own `CLAUDE.md`, rules and skills. They drift, contradict each other, and good ones are copied by hand. | Wiki pages, copy-paste |
| A security rule turned off in one repository (a secret, a risky MCP server) goes unnoticed. | Nothing, or code review luck |
| AI spend is visible per invoice, not per repository, habit or rule. | Provider dashboards that know nothing about configs |
| Compliance asks "what do the agents read, and what leaves the machine?" | Manual answers |

**Buyer:** a platform, DevEx or engineering lead with 10 to 500 developers who use
coding agents. **Users:** the same developers who already run the CE.

## 2. Principles

1. **CE is not crippled.** Nothing that exists in CE today moves behind a
   license: every rule, detector, fix, the UI, the API, the GitHub Action, plugins,
   presets and locked rules. The paid edition adds coordination across people
   and repositories. It does not add a better checkup of one repository.
2. **Local-first stays true.** The CE bundle stays network-free, and the
   `network.test.ts` check keeps proving it. Team features that need a network
   live in a separate package, and each one declares a capability.
3. **Nothing leaves a machine by default.** Sharing needs two things: an
   organization setting that the repository cannot provide, and the run's own
   opt-in. Prompts, session logs, file contents, commands and URLs never leave,
   in any edition.
4. **Seams first, in CE.** Each Team feature rests on a CE feature that is
   useful alone: package presets, an exportable report, an extensible
   capabilities list. The paid part stays thin and the open part keeps
   improving.
5. **Fail open to CE.** An expired or missing license never breaks a developer's
   checkup or a CI job. Team features turn off, with a warning, and CE keeps
   working.

## 3. What goes where

| Capability | Community (FSL→MIT) | Team | Enterprise |
|---|---|---|---|
| Checkup, all rules and FIN detectors, fixes, UI, API, history, status line | ✔ | ✔ | ✔ |
| GitHub Action, pre-commit, `--fail-on` | ✔ | ✔ | ✔ |
| Built-in presets (`ctxmedic:recommended`, `ctxmedic:strict`) | ✔ | ✔ | ✔ |
| **Package presets:** `extends` an npm package of JSON config (seam, §4.1) | ✔ | ✔ | ✔ |
| **Report export:** a redacted report file for CI artifacts (seam, §4.3) | ✔ | ✔ | ✔ |
| **Policy packs:** signed org config + rule packs + locked org rules (§4.1, §4.2) | | ✔ | ✔ |
| **Reference sync:** canonical instruction blocks and skills, drift findings and fixes (§4.4) | | ✔ | ✔ |
| **Team dashboard:** scores, findings and AI spend across repositories, from uploaded reports (§4.3, §4.5) | | ✔ (self-hosted) | ✔ (self-hosted or hosted) |
| **CI policy gate:** org policy enforced in CI, `--unlock` refused, PR summary | | ✔ | ✔ |
| SSO (OIDC/SAML), SCIM, audit log, retention settings | | | ✔ |
| Air-gapped license, support SLA, custom rule development | | | ✔ |

## 4. Architecture

```
developer machine / CI runner                      team server (self-hosted or hosted)
┌───────────────────────────────────────┐          ┌──────────────────────────────┐
│ ctxmedic (CE bundle, no network)      │          │ @ctxmedic/team-server (Hono) │
│  ├─ extends: "@acme/ctxmedic-policy"  │          │  ├─ POST /reports            │
│  │    (JSON pack, no code)            │          │  ├─ dashboard (UI reuse)     │
│  ├─ --plugins: pack rules (code)      │          │  └─ SQLite / Postgres        │
│  └─ report export → TeamReport JSON   │          └──────────────▲───────────────┘
│                                       │                         │ HTTPS, org token
│ @ctxmedic/team (licensed, opt-in)     │─────────────────────────┘
│  ├─ license check (offline, Ed25519)  │   only TeamReport, only when the org
│  ├─ ctxmedic sync (reference files)   │   configured an endpoint AND the run
│  └─ ctxmedic report --upload          │   passed --upload
└───────────────────────────────────────┘
```

### 4.1 Policy packs (ADR-058)

A policy pack is an npm package (private registry, git URL or tarball) with a
`ctxmedic-pack.json` manifest. It has two kinds of content, and each kind gets
its own trust rule:

- **Data:** config (levels, options, `ignores`), the rules the org locks, and
  reference files (instruction blocks, skills). JSON and Markdown, no code.
  Loaded through `extends` like the built-in presets. It runs nothing, so it
  needs no opt-in (the reasoning of ADR-020).
- **Code:** rules in JS. They load through the existing plugin loader
  (ADR-027): only from `<project>/node_modules`, only with `--plugins` or
  `CTXMEDIC_PLUGINS=1`, listed in the report.

CE gets **package presets**: `extends` accepts a package name besides
`ctxmedic:*`. It reads `ctxmedic-pack.json` from `<project>/node_modules/<name>`
and takes only its `config`. Teams without a license can share configs this way
too. A pack's other parts are Team.

### 4.2 Org-locked rules

ADR-035 locks the built-in security rules against the project config. A policy
pack can add rules to the locked set (`"locked": ["CRIT_SECRET_LEAK",
"acme/NO_PROD_KEYS"]`), and the same `lockedNow` / `weakens` path applies.
`--unlock` still works on a developer machine, because the user's own machine
is theirs. In CI the Team gate refuses it, and with `CTXMEDIC_POLICY=strict`
any run that is unlocked fails. The report already names unlocks
(`unlocked` in `ClinicalReport`), so the dashboard shows them.

### 4.3 Shared reports (ADR-059)

The contract is a new Zod schema, `TeamReport`. It is an **allowlist**, not a
redaction of `ClinicalReport`:

| Kept | Dropped |
|---|---|
| tool version, generatedAt, Health Score, counts by triage | `message`, `summary`, `prognosis`, card texts |
| per finding: rule id, severity, project-relative file paths (optionally hashed), line, `monthlySavingsUsd` | `data` except numeric fields on a per-rule allowlist (tokens, counts, USD) |
| FinOps: spend, run rate, cache hit ratio, per-model tokens and USD | commands, URLs, skill names, model prompts, session paths |
| repository id: configured name, or a hash of the remote URL | absolute paths, user names, host names |
| locked/unlocked rules, plugin names and versions | plugin rule messages |
| run id: random per machine; developer id only if the org turns it on | |

Free text is dropped because finding messages carry commands
(`FIN_REPEATED_COMMAND`), URLs (`FIN_REPEATED_FETCH`) and file contents in
examples. An allowlist fails closed when a new rule adds a new field. A
redaction list would fail open.

- **CE: `ctxmedic checkup --team-report <file>`** writes the `TeamReport` to a
  file without any network use. Use it for CI artifacts and for checking what
  would be shared.
- **Team: `ctxmedic report --upload`** sends it. The endpoint and token come from
  the environment (`CTXMEDIC_TEAM_URL`, `CTXMEDIC_TEAM_TOKEN`, normally CI
  secrets), never from the repository config, so a cloned repository cannot
  make a developer upload anywhere. `--dry-run` prints the exact payload.
- The capability list (ADR-051) gains a `network-report` entry, declared by
  the Team package. The CE bundle's network test is unchanged.

### 4.4 Reference sync

A pack's reference files are instruction blocks and skills that every
repository should carry. `ctxmedic sync`:

- puts blocks between markers (`<!-- ctxmedic:acme/testing:start -->`, the
  mechanism of ADR-054) and skills under the harness's skills folder;
- reports drift as findings of a pack rule (`acme/REFERENCE_DRIFT`): a block
  edited locally, out of date, or missing;
- fixes through `applyFix`, with backup, the git-dirty check and the root
  limit. A local edit inside a block is never overwritten silently: the
  finding shows the diff and the fix needs `--force`.

### 4.5 Team server

The server is a separate, commercially licensed package and Docker image,
`@ctxmedic/team-server`, on the CE stack (Hono, React UI components, Zod
contracts):

- it stores `TeamReport`s only (SQLite by default, Postgres for larger teams);
- views:
  - score and findings by repository;
  - the rules most often hit across the org;
  - spend and estimated savings by repository and month;
  - unlocked and turned-off security rules;
  - drift from reference files;
- authentication: per-org upload tokens; dashboard login by OIDC (SSO is
  Enterprise; Team gets one admin login plus invite links);
- hosted SaaS later, only after self-hosted works. Self-hosted first matches
  the local-first promise, and it is what security reviews prefer.

## 5. Licensing and distribution (ADR-060)

- **Separate packages.** `@ctxmedic/team` (CLI add-on) and
  `@ctxmedic/team-server` are under a commercial license and published to a
  private registry, not as FSL. The CE package does not contain Team code:
  - source-available code with a license check is one edit away from no check;
  - the CE bundle stays small and network-free.
- **The add-on uses public seams only:** the programmatic API (#87), plugins
  (ADR-027), package presets and `TeamReport`. When the add-on needs a seam, the
  seam goes into CE first, documented and tested like any CE feature.
- **License key:**
  - an offline token signed with Ed25519, carrying org, seats, features and
    expiry, verified locally by `@ctxmedic/team`;
  - no phone-home and no usage telemetry;
  - seats are counted from the developer ids in uploaded reports only if the
    org turns developer ids on, else per repository.
- **Expiry:** a warning for 30 days, then Team features turn off and CE keeps
  working (principle 5).
- **FSL:** each CE release becomes MIT after two years. That covers the CE
  seams, not the Team packages, which stay commercial.
- **Pricing (to validate, not decided):** Team per active repository or per
  developer per month, self-hosted. Enterprise as an annual contract.

## 6. CE seams to build first

Each one is useful without a license and gets its own issue:

1. **Package presets:** `extends` accepts an npm package with
   `ctxmedic-pack.json` (`config` only), from `<project>/node_modules`, with no
   code execution.
2. **Locked rules from presets:** a preset can add to the locked set, through
   the ADR-035 mechanism.
3. **`TeamReport` schema and `checkup --team-report <file>`:** the allowlisted
   export, with a test that every rule's `data` either passes the allowlist or
   is dropped.
4. **Extensible capabilities:** add-ons can register capabilities, so that
   `ctxmedic capabilities` lists what an installed add-on can do.
5. **Stable API (v1.0):** freeze `checkup`, `examine`, `TeamReport` and the
   pack manifest under semver, since paid code will depend on them.

## 7. Phases

| Phase | Scope | Exit check |
|---|---|---|
| 0 | CE seams 1–5 | Merged, documented, released |
| 1 | Team MVP: policy packs with org locks, CI policy gate, `report --upload`, self-hosted server with repository and rule views | Three design-partner teams run it in CI for a month |
| 2 | Reference sync; spend and savings views; drift view | Partners replace their manual copy step |
| 3 | Enterprise: SSO/SCIM, audit log, retention settings, hosted option | First annual contract |

Before phase 1, talk to at least five teams. The questions in §9 decide its
scope.

## 8. Risks

| Risk | Mitigation |
|---|---|
| The local-first brand erodes ("it uploads now") | Uploads live in a separate package; `TeamReport` is an allowlist; two-key opt-in; `--dry-run` payload; CE network test unchanged |
| Paid features drain CE work | Seams-first rule: CE gets the reusable part of every Team feature |
| Pack rules (code) are a supply-chain path into CI | Same plugin rules as ADR-027 (opt-in, project `node_modules` only, listed in the report); packs signed, signature checked by the Team add-on |
| A competitor hosts CE as a service | FSL "Competing Use" for two years per release; Team server is commercial |
| There is no demand | Phase 0 is useful on its own; phase 1 starts only with design partners |

## 9. Open questions for the review

1. Is the right unit for pricing the repository, the developer, or the org?
2. Should developer ids be possible at all, or should reports be per repository
   only? Per repository is simpler for GDPR and works councils.
3. Should hashed file paths be the default in `TeamReport`? It costs
   usefulness, and teams own their repositories.
4. Self-hosted server: one Docker image with SQLite, or Postgres from the start?
5. Should pack signing be required in Team, or optional with a warning?
